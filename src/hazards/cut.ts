import type { HazardDef } from './types'

export const cut: HazardDef = {
  type: 'cut',
  icon: '✂️',
  label: 'Cut',
  blurb: 'Removes one piece. No blast.',
  placement: 'part',
  params: [{ key: 'delay', label: '⏱️ Delay', min: 0, max: 20, step: 0.5, value: 0, unit: 's' }],
  step(sim, h, t, dt) {
    if (h.target && t >= h.params.delay && t < h.params.delay + dt) sim.cutPart(h.target.part, 'Removed')
  },
}
