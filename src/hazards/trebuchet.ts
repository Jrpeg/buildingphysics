import type { PropView } from '../sim/simulation'
import type { HazardDef, HazardInstance, Vec3 } from './types'
import { facing, standOff } from './vehicles'

/** Seconds between shots, and when in each cycle the stone leaves the sling. */
const CYCLE = 5
const SWING = 0.9
const RELEASE = 0.845
const ARM_TOP = 17

const machines = new WeakMap<HazardInstance, PropView>()

export const trebuchet: HazardDef = {
  type: 'trebuchet',
  icon: '🏰',
  label: 'Trebuchet',
  blurb: 'Lobs stones until the wall gives up.',
  placement: 'part',
  outside: true,
  params: [
    { key: 'mass', label: '🪨 Stone', min: 50, max: 2000, step: 50, value: 300, unit: 'kg' },
    { key: 'shots', label: '🔁 Shots', min: 1, max: 20, step: 1, value: 6, unit: '' },
  ],
  start(sim, h) {
    if (!h.target) return
    const o = facing(h.target)
    const a = Math.atan2(-o[0], -o[2]) / 2
    const prop: PropView = { kind: 'trebuchet', pos: standOff(sim, h.target, 75), quat: [0, Math.sin(a), 0, Math.cos(a)], scale: 1, pivot: null, hit: false, swing: 0 }
    sim.scenery.push(prop)
    machines.set(h, prop)
  },
  step(sim, h, t, dt) {
    const machine = machines.get(h)
    if (!machine || !h.target) return
    const shot = Math.floor(t / CYCLE)
    if (shot >= h.params.shots) return
    const s = t - shot * CYCLE
    machine.swing = s < SWING ? (s / SWING) ** 2 : Math.max(0, 1 - Math.max(0, s - SWING - 0.5) / 3)
    if (s < RELEASE || s >= RELEASE + dt) return
    // The gentlest throw that still reaches the target. Real crews miss a little.
    const aim = h.target.point.map((c, i) => c + (i === 1 ? 0.8 : 1.2) * Math.sin(shot * 2.4 + i)) as Vec3
    const from: Vec3 = [machine.pos[0], ARM_TOP, machine.pos[2]]
    const dx = aim[0] - from[0]
    const dz = aim[2] - from[2]
    const x = Math.hypot(dx, dz)
    const y = Math.max(1, aim[1]) - ARM_TOP
    const rise = y + Math.hypot(x, y)
    const v = Math.sqrt(9.81 * rise)
    const c = x / Math.hypot(x, rise)
    const r = Math.cbrt((3 * h.params.mass) / (4 * Math.PI * 2500))
    sim.launch({ kind: 'stone', pos: from, vel: [(v * c * dx) / x, (v * rise) / Math.hypot(x, rise), (v * c * dz) / x], mass: h.params.mass, scale: r, ball: r })
  },
}
