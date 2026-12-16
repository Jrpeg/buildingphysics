import type { HazardDef } from './types'

export const fire: HazardDef = {
  type: 'fire',
  label: 'Fire',
  blurb: 'Heats the steel on one storey and the ones above it. Time is compressed: minutes of heating take seconds.',
  placement: 'none',
  params: [
    { key: 'storey', label: 'Storey', min: 1, max: 40, step: 1, value: 10, unit: '' },
    { key: 'floors', label: 'Storeys alight', min: 1, max: 6, step: 1, value: 2, unit: '' },
    { key: 'peak', label: 'Steel reaches', min: 300, max: 1000, step: 50, value: 800, unit: '°C' },
    { key: 'time', label: 'Time to peak', min: 3, max: 60, step: 1, value: 12, unit: 's' },
  ],
  step(sim, h, t) {
    const { storey, floors, peak, time } = h.params
    const T = 20 + (peak - 20) * Math.min(1, t / time)
    for (let i = 0; i < floors; i++) sim.heatStorey(storey + i, T)
  },
}
