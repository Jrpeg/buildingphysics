import type { HazardDef } from './types'

export const wind: HazardDef = {
  type: 'wind',
  label: 'Wind',
  blurb: 'Pushes on the whole façade, harder with height, with gusts. A severe hurricane is about 70 m/s.',
  placement: 'none',
  params: [
    { key: 'speed', label: 'Speed at 10 m', min: 10, max: 200, step: 5, value: 60, unit: 'm/s' },
    { key: 'dir', label: 'Direction', min: 0, max: 345, step: 15, value: 0, unit: '°' },
  ],
  step(sim, h, t) {
    const gust = 1 + 0.18 * Math.sin(t * 1.7) + 0.1 * Math.sin(t * 4.1 + 1)
    const ramp = Math.min(1, t / 3)
    const a = (h.params.dir * Math.PI) / 180
    sim.applyWind(h.params.speed * gust * ramp, Math.cos(a), Math.sin(a))
  },
}
