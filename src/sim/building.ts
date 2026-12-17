/** Generates a tower: the structural frame, sized for its materials, and the boxes that represent it. */
import { bucklingStress } from './capacity'
import { makeLayout, type Cap, type ShapeId } from './layouts'
import { FLOORS, MATERIALS, type FloorId, type Material, type MaterialId } from './materials'

export interface BuildingSpec {
  shape: ShapeId
  storeys: number
  /** Columns along each plan direction. */
  nx: number
  nz: number
  bay: number
  storeyH: number
  /** Multiplies member capacity: below 1 is under-designed. */
  strength: number
  bracing: boolean
  /** Built this far out of plumb, degrees. */
  lean: number
  columns: MaterialId
  beams: MaterialId
  floors: FloorId
  /** Real floors represented by each modelled storey. */
  floorsPer: number
  /** Thickness of outer masonry piers at the bottom and top, m. Zero for a plain frame. */
  wall: [number, number]
  /** Smallest column, m. */
  minColumn: number
}

export const DEFAULT_SPEC: BuildingSpec = {
  shape: 'box', storeys: 20, nx: 4, nz: 4, bay: 6, storeyH: 3.6, strength: 1, bracing: false, lean: 0,
  columns: 'steel', beams: 'steel', floors: 'concrete', floorsPer: 1, wall: [0, 0], minColumn: 0.24,
}

export const G0 = 9.81
export const SLAB_T = 0.16

export type MemberKind = 'column' | 'beam' | 'brace'
export type PartKind = MemberKind | 'slab' | 'glass' | 'roof'
export const KINDS: PartKind[] = ['column', 'beam', 'brace', 'slab', 'glass', 'roof']

type Vec3 = [number, number, number]
type Quat = [number, number, number, number]

/** Cross-section: local y is `depth`, local z is `width`. */
interface Section {
  A: number
  Iy: number
  Iz: number
  J: number
  /** Section moduli: plastic for metals, elastic for solid sections. */
  Zy: number
  Zz: number
  /** Smallest radius of gyration. */
  r: number
  depth: number
  width: number
}

export interface Member extends Section {
  kind: MemberKind
  mat: Material
  a: number
  b: number
  storey: number
  L: number
  /** Direction the local y axis points towards. */
  ref: Vec3
  /** Grid direction, for beams. */
  axis: 0 | 1
  /** Beam that only rests on its supports, as in masonry. */
  simple: boolean
  label: string
}

export interface Panel {
  nodes: [number, number, number, number]
  beams: number[]
  storey: number
  area: number
  label: string
}

/** One visible, collidable box. Members, slab quarters, glass panes and roof pieces each get one. */
export interface Part {
  kind: PartKind
  /** Member index, panel index, or for glass and roofs the beam that holds it. */
  owner: number
  /** Box dimensions along its own axes. */
  size: Vec3
  /** Dimensions of the upright box that encloses it. */
  extent: Vec3
  pos: Vec3
  quat: Quat
  mass: number
  storey: number
  nodes: number[]
  color: number
  label: string
}

export interface Building {
  spec: BuildingSpec
  nodePos: Float64Array
  nodeFixed: boolean[]
  /** Node directly beneath each node, or -1. */
  nodeBelow: Int32Array
  /** Façade area each node catches wind on, facing x and facing z. */
  windArea: Float64Array
  members: Member[]
  panels: Panel[]
  parts: Part[]
  /** Part index of each member. */
  memberPart: number[]
  /** Part indices of each panel's quarters. */
  panelParts: number[][]
  /** Columns in plan, for choosing targets. */
  columnAt(storey: number, ix: number, iz: number): number
  width: number
  depth: number
  height: number
  /** Height including any spire or mast. */
  top: number
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Right-handed axes with x along `dir` and y as near to `ref` as it can be. */
export function axes(dir: Vec3, ref: Vec3): [Vec3, Vec3, Vec3] {
  const x = norm(dir)
  const z = norm(cross(x, ref))
  return [x, cross(z, x), z]
}

function toQuat([x, y, z]: [Vec3, Vec3, Vec3]): Quat {
  const t = x[0] + y[1] + z[2]
  let q: Quat
  if (t > 0) q = [y[2] - z[1], z[0] - x[2], x[1] - y[0], 1 + t]
  else if (x[0] > y[1] && x[0] > z[2]) q = [1 + x[0] - y[1] - z[2], x[1] + y[0], z[0] + x[2], y[2] - z[1]]
  else if (y[1] > z[2]) q = [x[1] + y[0], 1 + y[1] - x[0] - z[2], y[2] + z[1], z[0] - x[2]]
  else q = [z[0] + x[2], y[2] + z[1], 1 + z[2] - x[0] - y[1], x[1] - y[0]]
  const l = Math.hypot(...q)
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
}

const solid = (d: number, w: number): Section => ({
  A: d * w, Iz: (w * d ** 3) / 12, Iy: (d * w ** 3) / 12, J: 0.2 * Math.max(d, w) * Math.min(d, w) ** 3,
  Zz: (w * d * d) / 6, Zy: (d * w * w) / 6, r: 0.289 * Math.min(d, w), depth: d, width: w,
})
/** Square hollow section, walls a tenth of its width. */
const hollow = (b: number): Section => ({
  A: 0.36 * b * b, Iy: 0.0492 * b ** 4, Iz: 0.0492 * b ** 4, J: 0.073 * b ** 4, Zy: 0.122 * b ** 3, Zz: 0.122 * b ** 3, r: 0.37 * b, depth: b, width: b,
})
/** I-beam; k = 1 is 450 mm deep. */
const iBeam = (k: number): Section => ({
  A: 0.0095 * k * k, Iz: 3.2e-4 * k ** 4, Iy: 2e-5 * k ** 4, J: 6e-7 * k ** 4, Zz: 1.7e-3 * k ** 3, Zy: 3e-4 * k ** 3, r: 0.045 * k, depth: 0.45 * k, width: 0.2 * k,
})

/** Share of capacity the design uses under everyday load. */
const DESIGN = 0.45

/** Smallest beam that carries a line load comfortably, within what fits in the storey. */
function designBeam(mat: Material, L: number, w: number, maxDepth: number, simple: boolean): Section {
  let s: Section
  for (let d = L / 13.5; ; d *= 1.08) {
    s = mat.metal ? iBeam(d / 0.45) : solid(d, 0.55 * d)
    const total = w + s.A * mat.rho * G0
    const fits = (total * L * L) / (simple ? 8 : 10) <= DESIGN * mat.fb * s.Zz && (total * L) / 2 <= DESIGN * mat.fv * s.A
    if (fits || d * 1.08 > maxDepth) return s
  }
}

/** Smallest square column for an axial load, with some bending from the beams it holds. */
function designColumn(mat: Material, N: number, M: number, H: number, min: number): number {
  for (let b = min; ; b *= 1.04) {
    const s = mat.metal ? hollow(b) : solid(b, b)
    const squeeze = N / s.A / bucklingStress(H, s.r, mat.fc, mat.E)
    const bend = M / s.Zz / mat.fb
    // Metal joints shed bending as they yield; solid ones have to take it along with the load.
    const ok = mat.metal ? squeeze <= DESIGN : squeeze + bend <= DESIGN
    if (ok || b > 4) return b
  }
}

export function buildBuilding(spec: BuildingSpec): Building {
  const { storeys, nx, nz, storeyH } = spec
  const layout = makeLayout(spec)
  // A solid pile rests on itself: cracked blocks stay wedged, so it takes far more to bring one down than a frame.
  const inPile = (m: Material): Material =>
    layout.lintel && m.brittle ? { ...m, ft: m.ft * 5, fv: m.fv * 2, ductility: { column: 10, beam: 10 }, toughness: m.toughness * 20 } : m
  const colMat = inPile(MATERIALS[spec.columns])
  const beamMat = inPile(MATERIALS[spec.beams])
  const floor = FLOORS[spec.floors]
  const load = floor.load * spec.floorsPer
  const tilt = Math.tan((spec.lean * Math.PI) / 180)

  // Nodes are numbered from the roof down; see frame.ts for why.
  const ids = new Map<number, number>()
  const key = (f: number, ix: number, iz: number) => (f * 64 + iz) * 64 + ix
  const at = (f: number, ix: number, iz: number) => (f < 0 || ix < 0 || iz < 0 || ix >= nx || iz >= nz ? -1 : (ids.get(key(f, ix, iz)) ?? -1))
  const P: Vec3[] = []
  const grid: [number, number, number][] = []
  for (let f = storeys; f >= 0; f--)
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        if (!layout.has(f, ix, iz)) continue
        const [x, z] = layout.pos(f, ix, iz)
        ids.set(key(f, ix, iz), P.length)
        P.push([x + f * storeyH * tilt, f * storeyH, z])
        grid.push([f, ix, iz])
      }
  const N = P.length
  const nodeBelow = new Int32Array(N).map((_, n) => at(grid[n][0] - 1, grid[n][1], grid[n][2]))
  const round = spec.shape === 'ring' || !!layout.round
  /** The neighbouring grid point, if a beam joins the two. Separate spires can stand side by side. */
  const joinedTo = (f: number, ix: number, iz: number, dx: number, dz: number) => {
    const n = at(f, ix + dx, iz + dz)
    return n >= 0 && layout.beam(f, dx ? 0 : 1, Math.min(ix, ix + dx), Math.min(iz, iz + dz)) ? n : -1
  }
  const outward = (n: number): Vec3 => {
    const [f, ix, iz] = grid[n]
    if (round) return norm([P[n][0] - f * storeyH * tilt, 0, P[n][2]])
    if (at(f, ix - 1, iz) < 0) return [-1, 0, 0]
    if (at(f, ix + 1, iz) < 0) return [1, 0, 0]
    return at(f, ix, iz - 1) < 0 ? [0, 0, -1] : [0, 0, 1]
  }
  const perimeter = (n: number) => {
    const [f, ix, iz] = grid[n]
    return round || [at(f, ix - 1, iz), at(f, ix + 1, iz), at(f, ix, iz - 1), at(f, ix, iz + 1)].some((x) => x < 0)
  }
  const corner = (n: number) => {
    const [f, ix, iz] = grid[n]
    return !round && (at(f, ix - 1, iz) < 0 || at(f, ix + 1, iz) < 0) && (at(f, ix, iz - 1) < 0 || at(f, ix, iz + 1) < 0)
  }
  // Masonry walls leave the middle of the building to metal columns.
  const matAt = (n: number) => (spec.wall[0] > 0 && !perimeter(n) ? beamMat : colMat)
  const name = (n: number) => `${String.fromCharCode(65 + grid[n][1])}${grid[n][2] + 1}`

  const members: Member[] = []
  const panels: Panel[] = []
  const parts: Part[] = []
  const memberPart: number[] = []
  const panelParts: number[][] = []
  const columns = new Map<number, number>()

  const addPart = (p: Omit<Part, 'extent' | 'quat'>, ax: [Vec3, Vec3, Vec3]): number => {
    const extent = [0, 1, 2].map((c) => ax.reduce((s, a, i) => s + Math.abs(a[c]) * p.size[i], 0)) as Vec3
    return parts.push({ ...p, extent, quat: toQuat(ax) }) - 1
  }

  // ---- Beams and floors, sized first because columns must carry them ----

  interface BeamPlan { a: number; b: number; axis: 0 | 1; f: number; L: number; w: number; simple: boolean; mat: Material; s: Section }
  const beamPlans: BeamPlan[] = []
  const beamBy = new Map<string, number>()
  const panelPlans: { f: number; nodes: Panel['nodes']; beams: number[]; area: number }[] = []
  for (let f = 1; f <= storeys; f++) {
    for (const axis of [0, 1] as const)
      for (let iz = 0; iz < nz; iz++)
        for (let ix = 0; ix < nx; ix++) {
          const a = at(f, ix, iz)
          const b = axis ? at(f, ix, iz + 1) : at(f, ix + 1, iz)
          if (a < 0 || b < 0 || !layout.beam(f, axis, ix, iz)) continue
          beamBy.set(`${axis},${f},${ix},${iz}`, beamPlans.push({ a, b, axis, f, L: Math.hypot(...sub(P[b], P[a])), w: 0, simple: matAt(a).brittle && !matAt(a).metal || matAt(b).brittle && !matAt(b).metal || (beamMat.brittle && !beamMat.metal), mat: beamMat, s: iBeam(1) }) - 1)
        }
    for (let iz = 0; iz < nz - 1; iz++)
      for (let ix = 0; ix < nx - 1; ix++) {
        const nodes: Panel['nodes'] = [at(f, ix, iz), at(f, ix + 1, iz), at(f, ix, iz + 1), at(f, ix + 1, iz + 1)]
        const beams = [`0,${f},${ix},${iz}`, `0,${f},${ix},${iz + 1}`, `1,${f},${ix},${iz}`, `1,${f},${ix + 1},${iz}`].map((k) => beamBy.get(k) ?? -1)
        if (nodes.some((n) => n < 0) || beams.some((b) => b < 0) || !layout.slab(f, ix, iz)) continue
        const d1 = sub(P[nodes[3]], P[nodes[0]])
        const d2 = sub(P[nodes[2]], P[nodes[1]])
        const area = Math.abs(d1[0] * d2[2] - d1[2] * d2[0]) / 2
        panelPlans.push({ f, nodes, beams, area })
        for (const b of beams) beamPlans[b].w += (load * area) / 4 / beamPlans[b].L
      }
  }
  const onEdge = (p: BeamPlan) => {
    const [f, ix, iz] = grid[p.a]
    const [dx, dz] = p.axis ? [1, 0] : [0, 1]
    return Math.min(joinedTo(f, ix, iz, -dx, -dz), joinedTo(f, ix, iz, dx, dz)) < 0
  }
  const roofPlan = (p: BeamPlan) => layout.roofs && onEdge(p)
  const spandrel = (p: BeamPlan) => spec.wall[0] > 0 && !colMat.metal && onEdge(p)
  // A cap on top, held by whichever roof beam is nearest the middle: tiers and finial, or a mast.
  const topOf = (g: number): Cap | null => {
    if (layout.top) return layout.top(g)
    if (layout.roofs) return { tiers: [[4.6, 0.6], [3.2, 0.6], [1.8, 0.6], [0.28, 8]], density: 250, color: 0x4a5054, label: 'Roof cap' }
    return layout.mast ? { tiers: [[6, 12], [3.2, 26], [1, 22]], density: 60, color: 0x8d979c, label: 'Mast' } : null
  }
  const groupOf = (p: BeamPlan) => layout.group?.(grid[p.a][1], grid[p.a][2]) ?? 0
  const findCap = (g: number) => {
    const cap = topOf(g)
    const all = beamPlans.map((p, i) => ({ p, i })).filter(({ p }) => groupOf(p) === g)
    const f = Math.max(...all.map(({ p }) => p.f))
    const top = all.filter(({ p }) => p.f === f)
    if (!cap || !top.length) return []
    const c: Vec3 = [0, 0, 0]
    for (const { p } of top) for (const n of [p.a, p.b]) for (const k of [0, 2]) c[k] += P[n][k] / (2 * top.length)
    const far = (q: BeamPlan) => Math.hypot((P[q.a][0] + P[q.b][0]) / 2 - c[0], (P[q.a][2] + P[q.b][2]) / 2 - c[2])
    return [{ c, f, ...cap, ...top.reduce((best, t) => (far(t.p) < far(best.p) ? t : best)) }]
  }
  const caps = [...new Set(beamPlans.map(groupOf))].flatMap(findCap)
  const EAVES = 3
  const ROOF_LOAD = 900
  const nodeLoad = new Float64Array(N)
  const endMoment = new Float64Array(N)
  const maxDepth = Math.min(0.42 * storeyH, 1.6)
  const beamDepthAt = new Float64Array(N)
  const beamWidthAt = new Float64Array(N)
  for (const p of beamPlans) {
    if (roofPlan(p)) p.w += ROOF_LOAD * EAVES
    for (const c of caps) if (p === c.p) p.w += c.tiers.reduce((s, [w, h]) => s + w * w * h * c.density * G0, 0) / p.L
    if (layout.clad && onEdge(p)) p.w += layout.clad.mass * storeyH * G0
    if (layout.lintel) {
      p.s = solid(layout.lintel, 0.93 * spec.bay)
    } else if (spandrel(p)) {
      // Here the beam is the wall itself, above and below the windows, tying the piers into one tube.
      p.mat = colMat
      const k = (p.f - 1) / Math.max(1, storeys - 1)
      p.s = solid((round ? 0.42 : 0.34) * storeyH, Math.max(0.3, spec.wall[0] + (spec.wall[1] - spec.wall[0]) * k))
      p.simple = false
    } else p.s = designBeam(beamMat, p.L, p.w, Math.max(maxDepth, p.L / 13), p.simple)
    const w = p.w + p.s.A * p.mat.rho * G0
    for (const n of [p.a, p.b]) {
      nodeLoad[n] += (w * p.L) / 2
      if (!p.simple && !round) endMoment[n] = Math.max(endMoment[n], (w * p.L * p.L) / 20)
      beamDepthAt[n] = Math.max(beamDepthAt[n], p.s.depth)
      beamWidthAt[n] = Math.max(beamWidthAt[n], p.s.width)
    }
  }

  // ---- Columns, sized from the top down, changing every three storeys ----

  const colSection: (Section | null)[] = new Array(N).fill(null)
  const colWeight = new Float64Array(N)
  const want = new Float64Array(N)
  const isWall = (n: number) => spec.wall[0] > 0 && !colMat.metal && perimeter(n)
  for (let n = 0; n < N; n++) {
    if (nodeBelow[n] < 0) continue
    const f = grid[n][0]
    const above = at(f + 1, grid[n][1], grid[n][2])
    colWeight[n] = nodeLoad[n] + (above >= 0 ? colWeight[above] + (colSection[above]?.A ?? 0) * storeyH * matAt(above).rho * G0 : 0)
    want[n] = designColumn(matAt(n), colWeight[n] * 1.05, endMoment[n], storeyH, spec.minColumn)
    const fixed = layout.column?.(f, grid[n][1], grid[n][2])
    if (fixed) colSection[n] = matAt(n).metal ? hollow(fixed) : solid(fixed, fixed)
    else if (isWall(n)) {
      const [t0, t1] = spec.wall
      const t = Math.max(0.3, t1 + (t0 - t1) * (1 - (f - 1) / Math.max(1, storeys - 1)))
      const along = corner(n) ? Math.max(t, 0.3 * spec.bay) : (round ? 0.85 : 0.6) * spec.bay
      colSection[n] = solid(t, along)
    } else colSection[n] = matAt(n).metal ? hollow(want[n]) : solid(want[n], want[n])
  }
  for (let n = 0; n < N; n++) {
    const s = colSection[n]
    if (!s || isWall(n) || layout.column?.(grid[n][0], grid[n][1], grid[n][2])) continue
    let foot = n
    while ((grid[foot][0] - 1) % 3 && nodeBelow[foot] >= 0 && colSection[nodeBelow[foot]]) foot = nodeBelow[foot]
    const b = Math.max(want[n], want[foot])
    colSection[n] = matAt(n).metal ? hollow(b) : solid(b, b)
  }

  // ---- Turn the plans into members and boxes ----

  for (let f = 1; f <= storeys; f++) {
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const b = at(f, ix, iz)
        if (b < 0 || nodeBelow[b] < 0) continue
        const a = nodeBelow[b]
        const s = colSection[b]!
        const ref = spec.wall[0] > 0 || round ? outward(b) : ([1, 0, 0] as Vec3)
        const dir = sub(P[b], P[a])
        const L = Math.hypot(...dir)
        const ax = axes(dir, ref)
        const label = `Column ${name(b)}, storey ${f}`
        const m = members.push({ ...s, kind: 'column', mat: matAt(b), a, b, storey: f, L, ref, axis: 0, simple: false, label }) - 1
        columns.set(key(f, ix, iz), m)
        // Stands on the slab below and stops under the beams above.
        const lo = (SLAB_T + 0.03) / storeyH
        const hi = 1 - ((layout.lintel ? 0 : beamDepthAt[b]) + 0.02) / storeyH
        memberPart[m] = addPart({
          kind: 'column', owner: m, size: [L * (hi - lo), s.depth, s.width], pos: lerp(P[a], P[b], (lo + hi) / 2),
          mass: s.A * L * matAt(b).rho, storey: f, nodes: [a, b], color: matAt(b).color.column, label,
        }, ax)
      }

    const memberOf = new Map<number, number>()
    beamPlans.forEach((p, i) => {
      if (p.f !== f) return
      const dir = sub(P[p.b], P[p.a])
      const ax = axes(dir, [0, 1, 0])
      const label = `Beam ${name(p.a)}–${name(p.b)}, floor ${f}`
      const m = members.push({ ...p.s, kind: 'beam', mat: p.mat, a: p.a, b: p.b, storey: f, L: p.L, ref: [0, 1, 0], axis: p.axis, simple: p.simple, label }) - 1
      memberOf.set(i, m)
      // Stop short of the columns, and of beams crossing at the joint.
      const end = (n: number) => Math.min((layout.lintel ? 0.47 : 0.3) * p.L, Math.max((colSection[n]?.width ?? 0) / 2, (colSection[n]?.depth ?? 0) / 2, beamWidthAt[n] / 2, p.L / 30) + 0.02)
      // Wall panels run over the tops of the piers and meet at the corners.
      const meet = (n: number) => (round ? 0.14 * p.s.width : !corner(n) ? 0.01 : p.axis ? p.s.width / 2 + 0.02 : -p.s.width / 2)
      const trim = spandrel(p) ? meet : end
      const ea = trim(p.a) / p.L
      const eb = 1 - trim(p.b) / p.L
      const pos = lerp(P[p.a], P[p.b], (ea + eb) / 2)
      pos[1] -= p.s.depth / 2
      memberPart[m] = addPart({
        kind: 'beam', owner: m, size: [p.L * (eb - ea), p.s.depth, p.s.width], pos,
        mass: p.s.A * p.L * p.mat.rho, storey: f, nodes: [p.a, p.b], color: p.mat.color.beam, label,
      }, ax)
    })

    for (const p of panelPlans) {
      if (p.f !== f) continue
      const label = `Floor ${name(p.nodes[0])}–${name(p.nodes[3])}, floor ${f}`
      const i = panels.push({ nodes: p.nodes, beams: p.beams.map((b) => memberOf.get(b)!), storey: f, area: p.area, label }) - 1
      const [n0, n1, n2, n3] = p.nodes.map((n) => P[n])
      const on = (u: number, v: number) => lerp(lerp(n0, n1, u), lerp(n2, n3, u), v)
      panelParts[i] = []
      for (let q = 0; q < 4; q++) {
        const u = q & 1 ? 0.75 : 0.25
        const v = q & 2 ? 0.75 : 0.25
        const ex = sub(on(u + 0.25, v), on(u - 0.25, v))
        const pos = on(u, v)
        pos[1] += SLAB_T / 2 + 0.01
        panelParts[i].push(addPart({
          kind: 'slab', owner: i, size: [Math.hypot(...ex) - 0.02, SLAB_T, Math.max(0.1, p.area / 4 / Math.hypot(...ex) - 0.02)], pos,
          mass: (load / G0) * (p.area / 4), storey: f, nodes: [...p.nodes], color: floor.color, label,
        }, axes(ex, [0, 1, 0])))
      }
    }

    // Glass fills the outer bays between one floor and the next, between masonry piers if there are any.
    beamPlans.forEach((p, i) => {
      if (p.f !== f || !layout.glass) return
      const [, ix, iz] = grid[p.a]
      const sides = p.axis ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]]
      const side = sides.map(([dx, dz]) => joinedTo(f, ix, iz, dx, dz))
      const far = sides.map(([dx, dz]) => (p.axis ? joinedTo(f, ix, iz + 1, dx, dz) : joinedTo(f, ix + 1, iz, dx, dz)))
      const open = side.findIndex((s, k) => s < 0 || far[k] < 0)
      const la = nodeBelow[p.a]
      const lb = nodeBelow[p.b]
      if (open < 0 || la < 0 || lb < 0) return
      const top = lerp(P[p.a], P[p.b], 0.5)
      const bot = lerp(P[la], P[lb], 0.5)
      const ax = axes(sub(P[p.b], P[p.a]), norm(sub(top, bot)))
      const sign = (open === 0 ? -1 : 1) * (Math.sign(p.axis ? ax[2][0] : ax[2][2]) || 1)
      const piers = isWall(p.a) || isWall(p.b)
      const shell = layout.clad?.shell?.(f)
      const out = shell ? colSection[p.a]!.depth / 2 + 0.3 : piers ? 0 : Math.max(colSection[p.a]?.width ?? 0, colSection[p.b]?.width ?? 0) / 2 + 0.1
      const mid = lerp(bot, top, 0.5)
      const pos = mid.map((c, k) => c + ax[2][k] * sign * out + (k === 1 ? SLAB_T : 0)) as Vec3
      const w = piers ? p.L - (colSection[p.a]!.width + colSection[p.b]!.width) / 2 - 0.1 : p.L - 0.1
      if (w < 0.3) return
      const h = storeyH - 0.12
      if (layout.clad) {
        // Between the two floors' widths, since a tapering wall narrows on the way up.
        const foot = Math.hypot(...sub(P[lb], P[la]))
        const wide = shell ? (p.L + foot) / 2 + out * 0.5 : w + (foot - p.L) / 2
        const tall = Math.hypot(...sub(top, bot)) - 0.12
        addPart({ kind: 'roof', owner: memberOf.get(i)!, size: [wide, tall, 0.3], pos, mass: wide * tall * layout.clad.mass, storey: f, nodes: [p.a, p.b], color: layout.clad.color, label: `Wall, storey ${f}` }, ax)
        return
      }
      addPart({ kind: 'glass', owner: memberOf.get(i)!, size: [w, h, 0.05], pos, mass: w * h * 30, storey: f, nodes: [p.a, p.b], color: layout.glassColor ?? 0x6fa3b0, label: `Glazing, storey ${f}` }, ax)
    })

    for (const [ax0, az0, ax1, az1] of layout.braces(f)) {
      const a = at(f - 1, ax0, az0)
      const b = at(f, ax1, az1)
      if (a < 0 || b < 0) continue
      const dir = sub(P[b], P[a])
      const L = Math.hypot(...dir)
      const k = L / 7
      const w = beamMat.metal ? 0.18 * k : Math.sqrt(0.016 * k * k * (355e6 / Math.min(beamMat.fc, 60e6)))
      const s: Section = { ...solid(w, w), A: beamMat.metal ? 0.008 * k * k : w * w, r: beamMat.metal ? 0.07 * k : 0.289 * w }
      const label = `Brace ${name(a)}–${name(b)}, storey ${f}`
      const m = members.push({ ...s, kind: 'brace', mat: beamMat, a, b, storey: f, L, ref: [0, 1, 0], axis: 0, simple: false, label }) - 1
      memberPart[m] = addPart({
        kind: 'brace', owner: m, size: [L * 0.86, w, w], pos: lerp(P[a], P[b], 0.5), mass: s.A * L * beamMat.rho, storey: f, nodes: [a, b],
        color: spec.beams === 'steel' ? 0xc7852f : beamMat.color.beam, label,
      }, axes(dir, [0, 1, 0]))
    }

    // Smaller courses soften the big steps of a pyramid.
    if (layout.lintel)
      beamPlans.forEach((p, i) => {
        if (p.f !== f || f === storeys || !onEdge(p)) return
        const out = outwardOf(p)
        const third = spec.bay / 3
        const n = p.axis ? nz : nx
        const [j, ring] = [grid[p.a][p.axis ? 2 : 1], f - 1]
        for (const k of [0, 1]) {
          // Two opposite sides run through to the corners; the others stop against them.
          const extra = p.axis ? -1.5 * third : (0.5 - k) * third
          const lo = j === ring ? extra : 0
          const hi = j === n - 2 - ring ? extra : 0
          const size: Vec3 = [p.L + lo + hi - 0.1, storeyH / 3 - 0.1, (2 - k) * third - 0.1]
          const pos = lerp(P[p.a], P[p.b], 0.5).map((c, q) => c + (q === (p.axis ? 2 : 0) ? (hi - lo) / 2 : 0) - out[q] * (k + 1) * 0.5 * third + (q === 1 ? SLAB_T + 0.02 + ((k + 0.5) * storeyH) / 3 : 0)) as Vec3
          addPart({ kind: 'roof', owner: memberOf.get(i)!, size, pos, mass: size[0] * size[1] * size[2] * 150, storey: f, nodes: [p.a, p.b], color: MATERIALS[spec.columns].color.column, label: `Casing, level ${f}` }, axes(p.axis ? [0, 0, 1] : [1, 0, 0], [0, 1, 0]))
        }
      })

    // Tiled eaves slope down and out from the beams around each floor.
    beamPlans.forEach((p, i) => {
      if (p.f !== f || !roofPlan(p)) return
      const out = outwardOf(p)
      const down = norm([out[0], -0.45, out[2]])
      const n = p.axis ? nz : nx
      const j = grid[p.a][p.axis ? 2 : 1]
      // Two opposite sides run through to the corners.
      const extra = p.axis === 0 ? EAVES * 0.9 : 0
      const along = norm(sub(P[p.b], P[p.a]))
      const lo = j === 0 ? extra : 0
      const hi = j === n - 2 ? extra : 0
      const L = p.L + lo + hi - 0.03
      const pos = lerp(P[p.a], P[p.b], 0.5).map((c, k) => c + (along[k] * (hi - lo)) / 2 + down[k] * (EAVES / 2 + 0.25) + (k === 1 ? 0.35 : 0)) as Vec3
      addPart({ kind: 'roof', owner: memberOf.get(i)!, size: [L, 0.2, EAVES], pos, mass: (ROOF_LOAD * L * EAVES) / G0, storey: f, nodes: [p.a, p.b], color: 0x4a5054, label: `Eaves, floor ${f}` }, axes(along, norm(cross(down, along)).map((c, _, v) => c * Math.sign(v[1])) as Vec3))
    })

    // A stepped cap: roof tiers and finial on a pagoda, mast on a skyscraper.
    for (const cap of caps) {
      if (f !== cap.f) continue
      const { c } = cap
      let y = f * storeyH + SLAB_T + 0.05
      for (const [w, h] of cap.tiers) {
        addPart({
          kind: 'roof', owner: memberOf.get(cap.i)!, size: [w, h, w], pos: [c[0], y + h / 2, c[2]], mass: w * w * h * cap.density,
          storey: f, nodes: [cap.p.a, cap.p.b], color: layout.roofs && w < 1 ? 0x7a6a3a : cap.color, label: cap.label,
        }, [[1, 0, 0], [0, 1, 0], [0, 0, 1]])
        y += h + 0.02
      }
    }
  }

  function outwardOf(p: BeamPlan): Vec3 {
    const [f, ix, iz] = grid[p.a]
    if (p.axis) return at(f, ix - 1, iz) < 0 ? [-1, 0, 0] : [1, 0, 0]
    return at(f, ix, iz - 1) < 0 ? [0, 0, -1] : [0, 0, 1]
  }

  // ---- Wind: each outer node catches half the gap to its neighbours ----

  const windArea = new Float64Array(2 * N)
  const joined = new Set(beamPlans.map((p) => Math.min(p.a, p.b) * N + Math.max(p.a, p.b)))
  for (let n = 0; n < N; n++) {
    const [f, ix, iz] = grid[n]
    if (f === 0) continue
    const faces = (a: number, b: number) => (a < 0 ? 1 : 0) + (b < 0 ? 1 : 0)
    // Open gaps, such as those between the Eiffel Tower's legs, catch no wind.
    const half = (m: number, c: number) => (m < 0 || !joined.has(Math.min(n, m) * N + Math.max(n, m)) ? 0 : Math.abs(P[m][c] - P[n][c]) / 2)
    const west = at(f, ix - 1, iz), east = at(f, ix + 1, iz), north = at(f, ix, iz - 1), south = at(f, ix, iz + 1)
    windArea[2 * n] = faces(west, east) * (half(north, 2) + half(south, 2)) * storeyH * layout.solidity
    windArea[2 * n + 1] = faces(north, south) * (half(west, 0) + half(east, 0)) * storeyH * layout.solidity
  }

  const base = P.filter((_, n) => grid[n][0] === 0)
  const span = (c: number) => 2 * Math.max(...base.map((p) => Math.abs(p[c])))
  return {
    spec, nodePos: new Float64Array(P.flat()), nodeFixed: grid.map(([f]) => f === 0), nodeBelow, windArea, members, panels, parts, memberPart, panelParts,
    columnAt: (storey, ix, iz) => columns.get(key(storey, ix, iz)) ?? -1,
    width: span(0), depth: span(2), height: storeys * storeyH, top: Math.max(...parts.map((p) => p.pos[1] + p.extent[1] / 2)),
  }
}

/** In-plane stiffness of a floor panel, represented by two crossed struts. */
export const DIAPHRAGM_AREA = 0.25
