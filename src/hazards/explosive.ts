import type { HazardDef } from './types'

export const explosive: HazardDef = {
  type: 'charge',
  label: 'Explosive charge',
  blurb: 'Cuts the member it is fixed to and sends a blast through everything nearby. Use delays to stage a demolition.',
  placement: 'part',
  params: [
    { key: 'mass', label: 'Charge', min: 5, max: 2000, step: 5, value: 50, unit: 'kg' },
    { key: 'delay', label: 'Delay', min: 0, max: 20, step: 0.1, value: 1, unit: 's' },
  ],
  step(sim, h, t, dt) {
    if (!h.target || t < h.params.delay || t >= h.params.delay + dt) return
    sim.cutPart(h.target.part, 'Cut by charge')
    sim.blast(h.target.point, h.params.mass)
  },
}
