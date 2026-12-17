import '@fontsource/barlow-semi-condensed/latin-400.css'
import '@fontsource/barlow-semi-condensed/latin-600.css'
import './style.css'
import { hazardByType, HAZARDS, type HazardDef, type HazardInstance, type ParamDef } from './hazards'
import { PRESETS } from './presets'
import { TEMPLATES, type Template } from './templates'
import type { FrameMessage, ToWorker } from './protocol'
import { buildBuilding, DEFAULT_SPEC, type Building, type BuildingSpec } from './sim/building'
import { FLOORS, MATERIALS } from './sim/materials'
import { View, type Hit } from './ui/view'

interface Saved { name: string; building?: string; spec: BuildingSpec; hazards: HazardInstance[] }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}

const view = new View($('view'))
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
const send = (m: ToWorker) => worker.postMessage(m)

let template = TEMPLATES[0]
let spec: BuildingSpec = { ...template.spec }
let building: Building
let hazards: HazardInstance[] = []
let preset: string | null = null
let tool: HazardDef | null = null
const values: Record<string, Record<string, number>> = Object.fromEntries(HAZARDS.map((h) => [h.type, Object.fromEntries(h.params.map((p) => [p.key, p.value]))]))
let buildId = 0
/** 'ready' means nothing has moved yet; edits then change what the next run will do. */
let phase: 'ready' | 'running' | 'paused' = 'ready'
let last: FrameMessage | null = null
let shownTime = 0

// ---- Running ---------------------------------------------------------------

function rebuild(frameCamera = false, run = false): void {
  building = buildBuilding(spec)
  view.setBuilding(building, frameCamera)
  last = null
  shownTime = 0
  phase = run ? 'running' : 'ready'
  $('log').replaceChildren(el('li', { className: 'empty' }, '✅ All holding'))
  logCount = 0
  tabs()
  send({ type: 'build', id: ++buildId, spec, hazards, run })
  refresh()
}

function toggleRun(): void {
  if (phase === 'ready') return rebuild(false, true)
  phase = phase === 'running' ? 'paused' : 'running'
  send({ type: 'run', run: phase === 'running' })
  refresh()
}

function addHazard(h: HazardInstance): void {
  if (phase !== 'ready') {
    h.at = Math.round((last?.stats.time ?? 0) * 60 + 1) / 60
    send({ type: 'add', hazard: h })
  }
  hazards.push(h)
  preset = null
  refresh()
}

worker.onmessage = (e: MessageEvent<FrameMessage>) => {
  if (e.data.id !== buildId) return
  last = e.data
  view.setFrame(last)
  readout()
  if (phase === 'ready' && last.stats.maxUtil > 1)
    $('log').replaceChildren(el('li', { className: 'empty' }, `⚠️ Too weak to stand: ${Math.round(last.stats.maxUtil * 100)}% loaded by its own weight.`))
  appendLog(last)
}
worker.onerror = (e) => {
  $('log').replaceChildren(el('li', { className: 'empty' }, `⚠️ Stopped: ${e.message || 'unknown error'}. Press Reset.`))
}

function animate(): void {
  if (last) {
    const dt = last.stats.time - shownTime
    if (dt > 0) view.particles.update(Math.min(dt, 0.1))
    shownTime = last.stats.time
  }
  view.render()
  requestAnimationFrame(animate)
}

// ---- Panels ----------------------------------------------------------------

function slider(p: ParamDef, value: number, onInput: (v: number) => void): HTMLElement {
  const text = (v: number) => `${v}${p.unit === '°' || !p.unit ? p.unit : ` ${p.unit}`}`
  const out = el('output', {}, text(value))
  const input = el('input', { type: 'range', min: String(p.min), max: String(p.max), step: String(p.step) })
  input.value = String(value)
  input.oninput = () => {
    out.textContent = text(+input.value)
    onInput(+input.value)
  }
  const label = el('label', { className: 'field' }, el('span', {}, p.label), out, input)
  return label
}

function pressable(label: string, on: boolean, click: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', onclick: click }, label)
  b.setAttribute('aria-pressed', String(on))
  return b
}

function refresh(): void {
  $('tools').replaceChildren(...HAZARDS.map((h) => {
    const b = pressable('', tool === h, () => {
      tool = tool === h ? null : h
      if (tool) setOpen($('tweaks'), true)
      refresh()
    })
    b.title = h.blurb
    b.append(el('i', { ariaHidden: 'true' }, h.icon), h.label)
    return b
  }))
  const box = $('tool')
  box.replaceChildren()
  if (tool) {
    const t = tool
    box.append(el('p', {}, t.blurb))
    for (const p of t.params) {
      const max = p.key === 'storey' ? spec.storeys : p.max
      values[t.type][p.key] = Math.min(values[t.type][p.key], max)
      box.append(slider({ ...p, max }, values[t.type][p.key], (v) => (values[t.type][p.key] = v)))
    }
    if (t.placement === 'part') box.append(el('p', { className: 'hint' }, phase === 'ready' ? '👆 Click the building to aim' : '👆 Click the building to launch'))
    else box.append(el('button', { className: 'wide', onclick: () => addHazard({ type: t.type, params: { ...values[t.type] } }) }, phase === 'ready' ? '➕ Add' : '▶ Start now'))
  }
  else box.append(el('p', {}, 'Pick a hazard to adjust it'))
  peek('tweaks', tool?.label ?? '')
  peek('hazards', tool?.label ?? '')
  peek('queue', hazards.length ? String(hazards.length) : '')
  peek('scenarios', preset ?? '')
  pinSoon()
  const aiming = tool?.placement === 'part'
  $('view').classList.toggle('aim', aiming)
  view.setGlassDim(aiming && !tool!.outside)
  view.setMarkers(phase === 'ready' ? hazards : [])

  scenarioList()
  presetList()
  $('run').textContent = phase === 'running' ? '❚❚ Pause' : '▶ Run'
}

function scenarioList(): void {
  const ul = $('scenario')
  $('clear').hidden = !hazards.length
  $('save').hidden = !hazards.length
  if (!hazards.length) return ul.replaceChildren(el('li', { className: 'empty' }, 'Pick a hazard above ☝️'))
  // Identical hazards, such as a row of charges, share a line.
  const rows = new Map<string, HazardInstance[]>()
  for (const h of hazards) {
    const { delay: _, ...rest } = h.params
    const key = h.type + JSON.stringify(rest) + (h.at === undefined ? '' : h.at)
    rows.set(key, [...(rows.get(key) ?? []), h])
  }
  ul.replaceChildren(...[...rows.values()].map((list) => {
    const h = list[0]
    const def = hazardByType.get(h.type)!
    const where = h.target && list.length === 1 ? building.parts[h.target.part]?.label : ''
    const facts = def.params.filter((p) => p.key !== 'delay' || h.params.delay > 0).map((p) => (p.unit ? `${h.params[p.key]}${p.unit === '°' ? '' : ' '}${p.unit}` : `${p.label} ${h.params[p.key]}`)).slice(0, 3)
    const detail = [where, h.at !== undefined ? `at ${h.at.toFixed(1)} s` : '', ...(list.length === 1 ? facts : [])].filter(Boolean).join(', ')
    return el('li', {}, el('span', {}, `${def.icon} ${def.label}` + (list.length > 1 ? ` × ${list.length}` : ''), el('small', {}, detail)), el('button', {
      className: 'link',
      ariaLabel: `Remove ${def.label}`,
      onclick: () => {
        hazards = hazards.filter((x) => !list.includes(x))
        preset = null
        if (phase === 'ready') refresh()
        else rebuild()
      },
    }, '✕'))
  }))
}

function saved(): Saved[] {
  try {
    const v = JSON.parse(localStorage.getItem('scenarios') ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function store(list: Saved[]): void {
  try {
    localStorage.setItem('scenarios', JSON.stringify(list))
  } catch {
    $('savename').setAttribute('placeholder', 'This browser blocked saving')
  }
}

function presetList(): void {
  const mine = saved()
  $('presets').replaceChildren(
    ...PRESETS.map((p) => el('li', {}, el('button', { className: 'load', title: p.blurb, onclick: () => loadPreset(p.name) }, `${p.icon} ${p.name}`))),
    ...mine.map((s, i) => el('li', {},
      el('button', {
        className: 'load',
        onclick: () => {
          spec = { ...DEFAULT_SPEC, ...s.spec }
          hazards = structuredClone(s.hazards)
          preset = null
          template = TEMPLATES.find((t) => t.name === s.building) ?? TEMPLATES[0]
          gallery()
          specPanel()
          rebuild(true)
        },
        title: s.building ?? 'Office tower',
      }, `💾 ${s.name}`),
      el('button', { className: 'link', ariaLabel: `Delete ${s.name}`, onclick: () => (store(mine.filter((_, k) => k !== i)), presetList()) }, '✕'),
    )),
  )
}

function loadPreset(name: string): void {
  hazards = PRESETS.find((p) => p.name === name)!.hazards(spec)
  preset = name
  tool = null
  rebuild()
}

function gallery(): void {
  $('templates').replaceChildren(...TEMPLATES.map((t) => {
    const b = pressable('', t === template, () => loadTemplate(t))
    b.title = t.name
    b.append(el('i', { ariaHidden: 'true' }, t.icon), t.label)
    return b
  }))
  peek('buildings', template.label)
  $('about').replaceChildren(el('b', {}, template.facts), template.blurb)
}

function loadTemplate(t: Template): void {
  template = t
  spec = { ...t.spec }
  hazards = preset ? PRESETS.find((p) => p.name === preset)!.hazards(spec) : hazards.filter((h) => !h.target)
  gallery()
  specPanel()
  rebuild(true)
}

/** Settings that only make sense when the shape can stretch. */
const FLEXIBLE = ['box', 'setback', 'wedge']
interface SpecField { key: 'storeys' | 'nx' | 'nz' | 'bay' | 'storeyH' | 'strength' | 'lean'; icon: string; label: string; name: string; min: number; max: number; step: number; tap: number; unit: string }
/** `tap` is how far the buttons move it; `step` is how finely it can be typed. */
const SPEC_FIELDS: SpecField[] = [
  { key: 'storeys', icon: '🏢', label: 'Storeys', name: 'Storeys', min: 2, max: 48, step: 1, tap: 1, unit: '' },
  { key: 'nx', icon: '↔️', label: 'Wide', name: 'Columns wide', min: 2, max: 8, step: 1, tap: 1, unit: '' },
  { key: 'nz', icon: '↗️', label: 'Deep', name: 'Columns deep', min: 2, max: 8, step: 1, tap: 1, unit: '' },
  { key: 'bay', icon: '📏', label: 'Spacing', name: 'Column spacing', min: 4, max: 10, step: 0.1, tap: 0.5, unit: ' m' },
  { key: 'storeyH', icon: '↕️', label: 'Height', name: 'Storey height', min: 3, max: 8, step: 0.01, tap: 0.1, unit: ' m' },
  { key: 'strength', icon: '💪', label: 'Strength', name: 'Strength', min: 0.5, max: 2, step: 0.05, tap: 0.1, unit: '×' },
  { key: 'lean', icon: '📐', label: 'Lean', name: 'Lean', min: 0, max: 25, step: 0.5, tap: 0.5, unit: '°' },
]

/** A tile with a number to type over, and buttons either side that repeat while held. */
function stepper(f: SpecField, start: number, onInput: (v: number) => void): HTMLElement {
  let value = start
  const input = el('input', { type: 'text', inputMode: 'decimal', ariaLabel: f.name, autocomplete: 'off' })
  const show = () => {
    input.value = `${+value.toFixed(2)}${f.unit}`
    less.disabled = value <= f.min
    more.disabled = value >= f.max
  }
  const set = (v: number) => {
    const next = +Math.min(f.max, Math.max(f.min, Math.round(v / f.step) * f.step)).toFixed(2)
    if (Number.isFinite(next) && next !== value) onInput((value = next))
    show()
  }
  const button = (sign: number) => {
    let timer = 0
    let held = false
    const stop = () => clearTimeout(timer)
    const repeat = () => {
      held = true
      set(value + sign * f.tap)
      timer = window.setTimeout(repeat, 90)
    }
    const b = el('button', { type: 'button', ariaLabel: `${sign > 0 ? 'More' : 'Less'}: ${f.name}` }, sign > 0 ? '+' : '−')
    b.onpointerdown = () => {
      held = false
      stop()
      timer = window.setTimeout(repeat, 400)
    }
    b.onpointerup = b.onpointerleave = b.onpointercancel = stop
    b.oncontextmenu = (e) => e.preventDefault()
    b.onclick = (e) => {
      // A click from the keyboard has no pointer press before it.
      if (!held || e.detail === 0) set(value + sign * f.tap)
      held = false
    }
    return b
  }
  const less = button(-1)
  const more = button(1)
  input.onfocus = () => input.select()
  input.onchange = () => set(parseFloat(input.value.replace(',', '.')))
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur()
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      set(value + (e.key === 'ArrowUp' ? f.tap : -f.tap))
    }
  }
  show()
  return el('div', { className: 'tile', title: f.name }, el('span', {}, `${f.icon} ${f.label}`), el('div', { className: 'step' }, less, input, more))
}

function specPanel(): void {
  let timer = 0
  const change = (next: Partial<BuildingSpec>) => {
    spec = { ...spec, ...next }
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      const strengthOnly = Object.keys(next).every((k) => k === 'strength')
      // Part numbers change with the geometry, so placed hazards cannot carry over.
      if (preset) hazards = PRESETS.find((p) => p.name === preset)!.hazards(spec)
      else if (!strengthOnly) hazards = hazards.filter((h) => !h.target)
      rebuild(!strengthOnly)
    }, 150)
  }
  const flexible = FLEXIBLE.includes(spec.shape)
  // One line for whichever material was touched last; three would take too much room.
  const note = el('p', { className: 'note' })
  const describe = (o: { name: string; blurb: string }) => note.replaceChildren(el('b', {}, `${o.name}: `), o.blurb)
  describe(MATERIALS[spec.columns])
  const choose = (label: string, key: 'columns' | 'beams' | 'floors', options: Record<string, { icon: string; name: string; blurb: string }>) => {
    const icon = el('i', { ariaHidden: 'true' })
    const name = el('small', {})
    const show = (o: { icon: string; name: string }) => {
      icon.textContent = o.icon
      name.textContent = o.name
    }
    show(options[spec[key]])
    // The real dropdown lies invisibly over the tile, so a click anywhere opens it.
    const select = el('select', {
      ariaLabel: label,
      onfocus: () => describe(options[select.value]),
      onchange: () => {
        show(options[select.value])
        describe(options[select.value])
        change({ [key]: select.value })
      },
    }, ...Object.entries(options).map(([id, o]) => el('option', { value: id, selected: id === spec[key] }, `${o.icon} ${o.name}`)))
    return el('label', { className: 'tile choice' }, icon, el('span', {}, label), name, select)
  }
  const bracing = pressable('', spec.bracing, () => {
    change({ bracing: !spec.bracing })
    bracing.setAttribute('aria-pressed', String(spec.bracing))
    state.textContent = spec.bracing ? 'On' : 'Off'
  })
  const state = el('b', {}, spec.bracing ? 'On' : 'Off')
  bracing.className = 'tile'
  bracing.title = 'Diagonal bracing'
  bracing.append(el('span', {}, '╳ Bracing'), state)
  $('spec').replaceChildren(
    el('div', { className: 'tiles three' }, choose(spec.wall[0] ? 'Walls' : 'Columns', 'columns', MATERIALS), choose('Beams', 'beams', MATERIALS), choose('Floors', 'floors', FLOORS)),
    note,
    el('div', { className: 'tiles' },
      ...SPEC_FIELDS.filter((f) => flexible || f.key === 'strength' || f.key === 'lean').map((f) => stepper(f, spec[f.key], (v) => change({ [f.key]: v }))),
      ...(flexible ? [bracing] : []),
    ),
  )
}

function readout(): void {
  if (!last) return
  const s = last.stats
  const cells: [string, string, boolean?][] = [
    ['⏱️ Time', `${s.time.toFixed(1)} s`],
    ['⏩ Speed', phase === 'running' ? `${last.rate.toFixed(last.rate < 0.95 ? 2 : 1)}×` : '–'],
    ['🏋️ Peak load', s.standing ? `${Math.round(Math.min(s.maxUtil, 9.99) * 100)}%` : '–', s.maxUtil > 0.85],
    ['〰️ Sway', s.standing ? (s.sway < 0.995 ? `${Math.round(s.sway * 100)} cm` : `${s.sway.toFixed(1)} m`) : '–'],
    ['💥 Broken', String(s.failed), s.failed > 0],
    ['🏢 Standing', `${Math.round((100 * s.standing) / s.members)}%`, s.standing < s.members * 0.9],
  ]
  peek('readings', `${s.time.toFixed(1)} s, ${s.standing ? `${Math.round(Math.min(s.maxUtil, 9.99) * 100)}%` : 'down'}`)
  $('readout').replaceChildren(...cells.map(([k, v, hot]) => el('div', {}, el('span', {}, k), el('b', { className: hot ? 'hot' : '' }, v))))
}

let logCount = 0
function appendLog(f: FrameMessage): void {
  if (!f.log.length) return
  const ol = $('log')
  if (!logCount) ol.replaceChildren()
  // The first failures explain the collapse; hundreds more would bury them.
  const room = 200 - logCount
  ol.append(...f.log.slice(0, Math.max(0, room)).map((l) => el('li', {}, el('time', {}, `${l.t.toFixed(2)}`), el('span', {}, l.label, el('small', {}, l.cause)))))
  logCount += f.log.length
  tabs()
  if (room > 0 && logCount >= 200) ol.append(el('li', { className: 'empty' }, 'First 200 shown'))
}

// ---- Pointer ---------------------------------------------------------------

let down: [number, number] | null = null
let hover: [number, number] | null = null

function act(hit: Hit): void {
  if (tool?.placement !== 'part') return
  addHazard({ type: tool.type, params: { ...values[tool.type] }, target: { part: hit.part, point: hit.point, from: view.camera.position.toArray() } })
}
const pickAt = (x: number, y: number) => view.pick(x, y, !tool || !!tool.outside)

view.canvas.addEventListener('pointerdown', (e) => (down = e.button === 0 ? [e.clientX, e.clientY] : null))
view.canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
  const hit = pickAt(e.clientX, e.clientY)
  if (hit) act(hit)
})
view.canvas.addEventListener('pointermove', (e) => (hover = e.buttons ? null : [e.clientX, e.clientY]))
view.canvas.addEventListener('pointerleave', () => (hover = null))

setInterval(() => {
  const hit = hover && pickAt(...hover)
  const tip = $('tip')
  tip.hidden = !hit
  view.highlight(hit ? hit.part : -1)
  if (!hit || !hover) return
  const p = building.parts[hit.part]
  const member = p.kind === 'column' || p.kind === 'beam' || p.kind === 'brace'
  const heat = p.kind === 'slab' && last ? last.util[hit.part] : 0
  const note = last?.state[hit.part] ? '💥 Broken loose' : heat ? `🔥 ${Math.round(heat * 100) * 10} °C` : member && last ? `🏋️ ${Math.round(last.util[hit.part] * 100)}% loaded` : ''
  tip.replaceChildren(p.label, el('small', {}, note))
  tip.style.left = `${Math.min(hover[0] + 16, innerWidth - 240)}px`
  tip.style.top = `${hover[1] + 16}px`
}, 60)

// ---- Controls --------------------------------------------------------------

$('run').onclick = toggleRun
$('reset').onclick = () => rebuild()
$('clear').onclick = () => {
  hazards = []
  preset = null
  rebuild()
}
$('save').onclick = () => {
  $('saveform').hidden = false
  $('savename').focus()
}
$('saveform').onsubmit = (e) => {
  e.preventDefault()
  const name = $<HTMLInputElement>('savename')
  store([...saved(), { name: name.value.trim() || 'Untitled', building: template.name, spec, hazards }])
  name.value = ''
  $('saveform').hidden = true
  presetList()
}
$('exaggerate').onchange = () => send({ type: 'exaggerate', value: +$<HTMLSelectElement>('exaggerate').value })

let speed = 1
function segments(): void {
  $('speeds').replaceChildren(...[0.1, 0.25, 0.5, 1].map((v) => pressable(`${v}×`, speed === v, () => {
    speed = v
    send({ type: 'speed', speed })
    segments()
  })))
  $('modes').replaceChildren(...(['Building', 'Loads'] as const).map((m) => {
    const b = pressable(m === 'Loads' ? '🌡️ ' : '🏢 ', view.stress === (m === 'Loads'), () => {
      view.setStress(m === 'Loads')
      $('legend').hidden = !view.stress
      segments()
    })
    b.ariaLabel = m
    b.append(el('span', { className: 'word' }, m))
    return b
  }))
}

// ---- Sections ---------------------------------------------------------------

// Below these widths the left side has less room, so some of its sections become tabs on the right.
const narrow = matchMedia('(max-width: 1000px)')
const phone = matchMedia('(max-width: 640px)')
const cards = [...document.querySelectorAll<HTMLElement>('.card')]
let tab = 'Hazards'

/** Short text in a section's bar: what it holds while it is closed. */
function peek(id: string, text: string): void {
  $(id).querySelector('.peek')!.textContent = text
}

function tabs(): void {
  peek('failures', logCount ? String(logCount) : '')
  for (const c of cards) c.hidden = narrow.matches && c.parentElement === $('right') && c.dataset.tab !== tab
  pinSoon()
  // Updated in place: a tap would be lost if the button were replaced halfway through.
  for (const [t, b] of tabButtons) {
    const text = t === 'Failures' && logCount ? `${t} ${logCount}` : t
    if (b.textContent !== text) b.textContent = text
    b.setAttribute('aria-pressed', String(t === tab))
  }
}
const tabButtons = new Map(['Hazards', 'Building', 'Failures'].map((t) => [t, pressable(t, false, () => {
  tab = t
  $('right').scrollTop = 0
  tabs()
})]))
$('tabs').append(...tabButtons.values())

/** Which sections the user has opened or closed, kept apart for wide and narrow screens. */
function choices(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem('sections') ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const choiceKey = (c: HTMLElement) => `${narrow.matches ? 'narrow' : 'wide'}:${c.id}`
const barOf = (c: HTMLElement) => c.querySelector<HTMLElement>('.bar')!
const bodyOf = (c: HTMLElement) => c.querySelector<HTMLElement>('.body')!
const isOpen = (c: HTMLElement) => !bodyOf(c).hidden
function setOpen(c: HTMLElement, open: boolean): void {
  bodyOf(c).hidden = !open
  barOf(c).setAttribute('aria-expanded', String(open))
}

/** Bars stick in a stack at the top or bottom of their column. Number them, and mark those whose contents are out of sight. */
function pin(): void {
  for (const column of [$('left'), $('right')]) {
    const shown = cards.filter((c) => c.parentElement === column && !c.hidden).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const edge = column.getBoundingClientRect()
    shown.forEach((c, i) => {
      const bar = barOf(c)
      bar.style.setProperty('--above', String(i))
      bar.style.setProperty('--below', String(shown.length - 1 - i))
      const body = bodyOf(c).getBoundingClientRect()
      const top = Math.max(body.top, bar.getBoundingClientRect().bottom)
      const bottom = Math.min(body.bottom, edge.bottom - (shown.length - 1 - i) * bar.offsetHeight)
      c.classList.toggle('away', isOpen(c) && bottom - top < 24)
    })
  }
}
let pinning = 0
function pinSoon(): void {
  cancelAnimationFrame(pinning)
  pinning = requestAnimationFrame(pin)
}
for (const id of ['left', 'right']) $(id).addEventListener('scroll', pinSoon, { passive: true })
addEventListener('resize', pinSoon)

/** Scroll a section's contents to just under its own bar. */
function goTo(c: HTMLElement): void {
  const column = c.parentElement!
  const body = bodyOf(c).getBoundingClientRect()
  const bar = barOf(c)
  const first = column.id === 'right' && narrow.matches ? $('tabs').offsetHeight : 0
  const under = column.getBoundingClientRect().top + first + (+bar.style.getPropertyValue('--above') + 1) * bar.offsetHeight
  column.scrollBy({ top: body.top - under, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

for (const c of cards)
  barOf(c).onclick = () => {
    // An open section that is scrolled out of sight comes back rather than closing.
    if (c.classList.contains('away')) return goTo(c)
    const open = !isOpen(c)
    setOpen(c, open)
    try {
      localStorage.setItem('sections', JSON.stringify({ ...choices(), [choiceKey(c)]: open }))
    } catch { /* Not remembered, but it still opens and closes. */ }
    pin()
    if (c.classList.contains('away')) goTo(c)
  }

function arrange(): void {
  const [left, right] = [$('left'), $('right')]
  const [buildings, settings, readings, failures] = ['buildings', 'building', 'readings', 'failures'].map($)
  if (narrow.matches) {
    left.append(buildings, readings)
    right.append(...(phone.matches ? [buildings] : []), settings, failures)
  } else left.append(buildings, settings, readings, failures)
  const chosen = choices()
  for (const c of cards) setOpen(c, chosen[choiceKey(c)] ?? (c !== settings || narrow.matches))
  tabs()
}
narrow.onchange = phone.onchange = arrange

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return
  if (e.code === 'Space' && !(e.target as Element).closest?.('button, select')) {
    e.preventDefault()
    toggleRun()
  } else if (e.key === 'r' && !e.ctrlKey && !e.metaKey) rebuild()
  else if (e.key === 'Escape' && tool) {
    tool = null
    refresh()
  }
})

arrange()
segments()
gallery()
specPanel()
// Wait for the typeface so the column-grid labels are drawn with it.
document.fonts.load('600 50px "Barlow Semi Condensed"').finally(() => {
  rebuild(true)
  animate()
})
