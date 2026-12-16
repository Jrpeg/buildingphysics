import type { HazardDef } from './types'

export const earthquake: HazardDef = {
  type: 'quake',
  label: 'Earthquake',
  blurb: 'Shakes the ground. Tall buildings suffer most when the shaking is slow enough to match their own sway.',
  placement: 'none',
  params: [
    { key: 'pga', label: 'Peak shaking', min: 0.05, max: 2, step: 0.05, value: 0.5, unit: 'g' },
    { key: 'freq', label: 'Frequency', min: 0.1, max: 5, step: 0.1, value: 0.6, unit: 'Hz' },
    { key: 'time', label: 'Duration', min: 5, max: 60, step: 5, value: 20, unit: 's' },
  ],
  step(sim, h, t) {
    const { pga, freq, time } = h.params
    if (t > time) return
    const env = Math.min(1, t / 2, (time - t) / 3)
    const w = 2 * Math.PI * freq
    const s = (k: number, p: number) => Math.sin(w * k * t + p)
    const x = 0.6 * s(1, 0) + 0.25 * s(1.73, 1.1) + 0.15 * s(3.1, 2.3)
    const z = 0.35 * s(0.87, 2) + 0.2 * s(2.2, 0.4)
    sim.shakeGround(x * pga * 9.81 * env, z * pga * 9.81 * env)
  },
}
