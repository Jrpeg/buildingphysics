import { buildBuilding, type BuildingSpec } from './sim/building'
import type { HazardInstance, Vec3 } from './hazards'

export interface Preset {
  name: string
  blurb: string
  hazards(spec: BuildingSpec): HazardInstance[]
}

/** Returns a function that puts a hazard on the column at a grid position. */
function columnPicker(spec: BuildingSpec) {
  const b = buildBuilding(spec)
  return (type: string, storey: number, ix: number, iz: number, params: Record<string, number>): HazardInstance => {
    const name = `Column ${String.fromCharCode(65 + ix)}${iz + 1}, storey ${storey}`
    const part = b.parts.findIndex((p) => p.label === name)
    const point = [...b.parts[part].pos] as Vec3
    return { type, params, target: { part, point, from: [point[0], point[1], b.depth / 2 + 80] } }
  }
}

export const PRESETS: Preset[] = [
  {
    name: 'Controlled demolition',
    blurb: 'Charges on two storeys, fired row by row.',
    hazards(spec) {
      const on = columnPicker(spec)
      const out: HazardInstance[] = []
      for (const storey of [1, 2])
        for (let iz = 0; iz < spec.nz; iz++)
          for (let ix = 0; ix < spec.nx; ix++)
            out.push(on('charge', storey, ix, iz, { mass: 20, delay: 1 + ix * 0.3 + (storey - 1) * 0.15 }))
      return out
    },
  },
  {
    name: 'Lose one column',
    blurb: 'A well-built frame should bridge the gap.',
    hazards: (spec) => [columnPicker(spec)('cut', 1, 0, spec.nz - 1, { delay: 1 })],
  },
  {
    name: 'Knock out one side',
    blurb: 'Removes one row of columns. Can the next row take the load?',
    hazards(spec) {
      const on = columnPicker(spec)
      return Array.from({ length: spec.nz }, (_, iz) => on('cut', 1, 0, iz, { delay: 1 }))
    },
  },
  {
    name: 'Wrecking ball',
    blurb: '60 tonnes into the third storey.',
    hazards: (spec) => [columnPicker(spec)('ball', 3, 1, spec.nz - 1, { mass: 60, cable: 40, angle: 85 })],
  },
  {
    name: 'Earthquake',
    blurb: 'Slow, heavy shaking near the tower’s own sway.',
    hazards: () => [{ type: 'quake', params: { pga: 1, freq: 0.5, time: 25 } }],
  },
  {
    name: 'Tower fire',
    blurb: 'Steel on three storeys softens until it gives way.',
    hazards: (spec) => [{ type: 'fire', params: { storey: Math.max(1, Math.round(spec.storeys * 0.65)), floors: 3, peak: 900, time: 10 } }],
  },
]
