import type { HazardDef, Vec3 } from './types'

export const wreckingBall: HazardDef = {
  type: 'ball',
  label: 'Wrecking ball',
  blurb: 'Swings a steel ball on a cable into the point you click. It keeps swinging until you reset.',
  placement: 'part',
  params: [
    { key: 'mass', label: 'Mass', min: 1, max: 100, step: 1, value: 20, unit: 't' },
    { key: 'cable', label: 'Cable', min: 10, max: 60, step: 1, value: 30, unit: 'm' },
    { key: 'angle', label: 'Pull back', min: 20, max: 90, step: 5, value: 75, unit: '°' },
  ],
  start(sim, h) {
    if (!h.target) return
    const { point, from } = h.target
    const { cable } = h.params
    const mass = h.params.mass * 1000
    // Swing square-on to whichever face the viewer is looking at.
    const dx = from[0] - point[0]
    const dz = from[2] - point[2]
    const out: Vec3 = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0, 0] : [0, 0, Math.sign(dz) || 1]
    const r = sim.ballRadius(mass)
    const y = Math.max(point[1], r + 0.5)
    const pivot: Vec3 = [point[0] + out[0] * (r + 0.2), y + cable, point[2] + out[2] * (r + 0.2)]
    const a = (h.params.angle * Math.PI) / 180
    const reach = cable * Math.sin(a)
    sim.spawnBall([pivot[0] + out[0] * reach, pivot[1] - cable * Math.cos(a), pivot[2] + out[2] * reach], mass, [0, 0, 0], pivot)
  },
}
