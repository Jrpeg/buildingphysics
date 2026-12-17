import type { Craft, CraftSpec, Simulation } from '../sim/simulation'
import type { HazardDef, HazardInstance, HazardTarget, ParamDef, Vec3 } from './types'

/** What each hazard launched, so later steps can follow it. */
const launched = new WeakMap<HazardInstance, Craft>()
/** When each crash was dealt with. */
const crashed = new WeakMap<HazardInstance, number>()

/** Level direction from the target back towards the viewer. */
function outward({ point, from }: HazardTarget): Vec3 {
  const x = from[0] - point[0]
  const z = from[2] - point[2]
  const d = Math.hypot(x, z)
  return d < 0.1 ? [0, 0, 1] : [x / d, 0, z / d]
}

/** The same, squared up to the nearest face of the building. */
export function facing(target: HazardTarget): Vec3 {
  const o = outward(target)
  return Math.abs(o[0]) > Math.abs(o[2]) ? [Math.sign(o[0]), 0, 0] : [0, 0, Math.sign(o[2])]
}

/** A spot `gap` metres clear of the building, straight out from the target. */
export function standOff(sim: Simulation, target: HazardTarget, gap: number): Vec3 {
  const o = facing(target)
  const { point } = target
  return o[0] ? [o[0] * (sim.b.width / 2 + gap), 0, point[2]] : [point[0], 0, o[2] * (sim.b.depth / 2 + gap)]
}

const mass = (min: number, max: number, step: number, value: number): ParamDef => ({ key: 'mass', label: '⚖️ Mass', min, max, step, value, unit: 't' })
const speed = (min: number, max: number, value: number): ParamDef => ({ key: 'speed', label: '💨 Speed', min, max, step: 5, value, unit: 'm/s' })
const fireTemp = (value: number): ParamDef => ({ key: 'fire', label: '🔥 Fuel fire', min: 0, max: 1000, step: 50, value, unit: '°C' })
const scaled = (v: Vec3, s: number) => v.map((c) => c * s) as Vec3

type Shape = NonNullable<CraftSpec['boxes']>
const size = (shape: Shape, s: number): Shape => shape.map((b) => ({ half: scaled(b.half, s), at: scaled(b.at, s), share: b.share }))

/** Drive along the ground into whatever stands at the target. */
function drive(sim: Simulation, h: HazardInstance, kind: 'truck' | 'bike', s: number, shape: Shape, height: number, bite: number): void {
  if (!h.target) return
  const pos = standOff(sim, h.target, 45)
  pos[1] = height * s
  const vel = scaled(facing(h.target), -h.params.speed)
  launched.set(h, sim.launch({ kind, pos, vel, mass: h.params.mass * 1000, scale: s, boxes: size(shape, s), bite, range: 45 + Math.max(sim.b.width, sim.b.depth) + 30 }))
}

/** Fly level into the target. Thin airframes crumple, so little of the energy reaches the frame. */
function fly(sim: Simulation, h: HazardInstance, kind: 'plane' | 'helicopter', s: number, shape: Shape): void {
  if (!h.target) return
  const o = outward(h.target)
  const { point } = h.target
  const pos: Vec3 = [point[0] + o[0] * 110, Math.max(point[1], 2.2 * s), point[2] + o[2] * 110]
  launched.set(h, sim.launch({ kind, pos, vel: scaled(o, -h.params.speed), mass: h.params.mass * 1000, scale: s, boxes: size(shape, s), bite: 0.08, range: 200 }))
}

/** Fuel goes up in a fireball, then burns around the crash. */
function burn(sim: Simulation, h: HazardInstance): void {
  const craft = launched.get(h)
  if (!craft?.hit || !h.params.fire) return
  if (!crashed.has(h)) {
    crashed.set(h, sim.time)
    sim.effects.push({ type: 'blast', pos: craft.hit, size: 2.5 + craft.scale * 2 })
  }
  const t = sim.time - crashed.get(h)!
  const T = 20 + (h.params.fire - 20) * Math.min(1, t / 12)
  sim.heatNear(craft.hit, 7 * craft.scale, T)
  if (t < 25 && Math.round(t * 60) % 5 === 0) sim.effects.push({ type: 'smoke', pos: craft.hit, size: 2 + craft.scale })
}

export const truck: HazardDef = {
  type: 'truck',
  icon: '🚚',
  label: 'Truck',
  blurb: 'Rams the ground floor.',
  placement: 'part',
  outside: true,
  params: [mass(3, 44, 1, 20), speed(5, 50, 25)],
  start: (sim, h) => drive(sim, h, 'truck', Math.min(1.25, Math.max(0.7, Math.cbrt(h.params.mass / 20))), [{ half: [1.25, 1.5, 4], at: [0, 0, 0], share: 1 }], 1.85, 0.5),
}

export const motorbike: HazardDef = {
  type: 'bike',
  icon: '🏍️',
  label: 'Motorbike',
  blurb: 'Mostly bad for the bike.',
  placement: 'part',
  outside: true,
  params: [mass(0.1, 0.5, 0.05, 0.25), speed(5, 100, 50)],
  start: (sim, h) => drive(sim, h, 'bike', 1, [{ half: [0.3, 0.5, 1], at: [0, 0, 0], share: 1 }], 0.85, 0.3),
}

export const plane: HazardDef = {
  type: 'plane',
  icon: '✈️',
  label: 'Plane',
  blurb: 'Crashes, then burns.',
  placement: 'part',
  outside: true,
  params: [mass(1, 150, 1, 10), speed(40, 250, 100), fireTemp(600)],
  start: (sim, h) => fly(sim, h, 'plane', Math.cbrt(h.params.mass / 10), [
    { half: [1, 1, 8], at: [0, 0, 0], share: 0.75 },
    { half: [10, 0.2, 1.3], at: [0, -0.2, 1], share: 0.25 },
  ]),
  step: (sim, h) => burn(sim, h),
}

export const helicopter: HazardDef = {
  type: 'helicopter',
  icon: '🚁',
  label: 'Helicopter',
  blurb: 'Crashes, then burns.',
  placement: 'part',
  outside: true,
  params: [mass(1, 20, 1, 5), speed(10, 90, 50), fireTemp(400)],
  start: (sim, h) => fly(sim, h, 'helicopter', Math.cbrt(h.params.mass / 5), [
    { half: [1.1, 1.2, 2.6], at: [0, 0, 0], share: 0.85 },
    { half: [0.25, 0.35, 3], at: [0, 0.4, -5], share: 0.1 },
    { half: [5, 0.08, 0.2], at: [0, 1.8, 0], share: 0.05 },
  ]),
  step: (sim, h) => burn(sim, h),
}

export const meteor: HazardDef = {
  type: 'meteor',
  icon: '☄️',
  label: 'Meteor',
  blurb: 'Solid rock, straight from the sky.',
  placement: 'part',
  outside: true,
  params: [{ key: 'size', label: '📏 Width', min: 0.5, max: 12, step: 0.5, value: 4, unit: 'm' }, speed(50, 400, 200)],
  start(sim, h) {
    if (!h.target) return
    const { point } = h.target
    const o = outward(h.target)
    const r = h.params.size / 2
    const up: Vec3 = [o[0] * 0.64, 0.77, o[2] * 0.64]
    const pos = point.map((c, i) => c + up[i] * 180) as Vec3
    launched.set(h, sim.launch({ kind: 'meteor', pos, vel: scaled(up, -h.params.speed), mass: 3300 * (4 / 3) * Math.PI * r ** 3, scale: r, ball: r, range: 400 }))
  },
  step(sim, h) {
    const craft = launched.get(h)
    if (!craft?.hit || crashed.has(h)) return
    crashed.set(h, sim.time)
    // A tenth of the impact energy goes into the shock, as its weight in TNT.
    const tnt = (0.1 * 0.5 * 3300 * (4 / 3) * Math.PI * craft.scale ** 3 * h.params.speed ** 2) / 4.184e6
    sim.blast(craft.hit, Math.min(2000, Math.max(1, tnt)))
  },
}
