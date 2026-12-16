import type { HazardDef, Vec3 } from './types'

export const projectile: HazardDef = {
  type: 'projectile',
  label: 'Projectile',
  blurb: 'Fires a solid ball from where you are looking. Energy it spends breaking a member slows it down.',
  placement: 'part',
  params: [
    { key: 'mass', label: 'Mass', min: 0.5, max: 50, step: 0.5, value: 5, unit: 't' },
    { key: 'speed', label: 'Speed', min: 10, max: 200, step: 5, value: 80, unit: 'm/s' },
  ],
  start(sim, h) {
    if (!h.target) return
    const { point, from } = h.target
    const d = point.map((c, i) => c - from[i])
    const dist = Math.hypot(...d)
    const dir = d.map((c) => c / dist) as Vec3
    // Start close enough that gravity does not spoil the aim.
    const start = point.map((c, i) => c - dir[i] * Math.min(dist, 40)) as Vec3
    start[1] = Math.max(start[1], 2)
    sim.spawnBall(start, h.params.mass * 1000, dir.map((c) => c * h.params.speed) as Vec3)
  },
}
