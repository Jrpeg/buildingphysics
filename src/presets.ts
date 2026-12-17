import { buildBuilding, type Building, type BuildingSpec } from './sim/building'
import type { HazardInstance, Vec3 } from './hazards'

export interface Preset {
  icon: string
  name: string
  blurb: string
  hazards(spec: BuildingSpec): HazardInstance[]
}

/** Every column on a storey, with its grid position. */
function columnsOn(b: Building, storey: number): { ix: number; iz: number; part: number }[] {
  const out = []
  for (let iz = 0; iz < b.spec.nz; iz++)
    for (let ix = 0; ix < b.spec.nx; ix++) {
      const m = b.columnAt(storey, ix, iz)
      if (m >= 0) out.push({ ix, iz, part: b.memberPart[m] })
    }
  return out
}

/** Returns a function that puts a hazard on the column nearest a grid position. */
function columnPicker(b: Building) {
  return (type: string, storey: number, ix: number, iz: number, params: Record<string, number>): HazardInstance => {
    const far = (c: { ix: number; iz: number }) => Math.hypot(c.ix - ix, c.iz - iz)
    const { part } = columnsOn(b, Math.min(storey, b.spec.storeys)).reduce((best, c) => (far(c) < far(best) ? c : best))
    const point = [...b.parts[part].pos] as Vec3
    return { type, params, target: { part, point, from: [point[0], point[1], b.depth / 2 + 80] } }
  }
}

export const PRESETS: Preset[] = [
  {
    icon: '🧨',
    name: 'Demolition',
    blurb: 'Charges on two storeys, fired row by row.',
    hazards(spec) {
      const b = buildBuilding(spec)
      const on = columnPicker(b)
      return [1, 2].flatMap((storey) => columnsOn(b, storey).map(({ ix, iz }) => on('charge', storey, ix, iz, { mass: 20, delay: 1 + ix * 0.3 + (storey - 1) * 0.15 })))
    },
  },
  {
    icon: '✂️',
    name: 'Lose a column',
    blurb: 'A tough frame bridges the gap. A brittle one cannot.',
    hazards: (spec) => [columnPicker(buildBuilding(spec))('cut', 1, 0, spec.nz - 1, { delay: 1 })],
  },
  {
    icon: '🪓',
    name: 'Lose one side',
    blurb: 'Removes one row of columns. Can the next row take the load?',
    hazards(spec) {
      const b = buildBuilding(spec)
      const on = columnPicker(b)
      return columnsOn(b, 1).filter((c) => c.ix === 0).map(({ ix, iz }) => on('cut', 1, ix, iz, { delay: 1 }))
    },
  },
  {
    icon: '🎳',
    name: 'Wrecking ball',
    blurb: '60 tonnes into the third storey.',
    hazards: (spec) => [columnPicker(buildBuilding(spec))('ball', 3, 1, spec.nz - 1, { mass: 60, cable: 40, angle: 85 })],
  },
  {
    icon: '🌍',
    name: 'Earthquake',
    blurb: 'Slow, heavy shaking near the tower’s own sway.',
    hazards: () => [{ type: 'quake', params: { pga: 1, freq: 0.5, time: 25 } }],
  },
  {
    icon: '🔥',
    name: 'Tower fire',
    blurb: 'Heat on three storeys weakens the frame until it gives way.',
    hazards: (spec) => [{ type: 'fire', params: { storey: Math.max(1, Math.round(spec.storeys * 0.65)), floors: 3, peak: 900, time: 10 } }],
  },
  {
    icon: '☄️',
    name: 'Meteor strike',
    blurb: 'Six metres of rock into the upper floors.',
    hazards: (spec) => [columnPicker(buildBuilding(spec))('meteor', Math.round(spec.storeys * 0.7), 1, spec.nz - 1, { size: 6, speed: 200 })],
  },
  {
    icon: '🏰',
    name: 'Siege',
    blurb: 'Two trebuchets, one wall.',
    hazards(spec) {
      const on = columnPicker(buildBuilding(spec))
      return [0, spec.nx - 1].map((ix) => on('trebuchet', 3, ix, spec.nz - 1, { mass: 1000, shots: 12 }))
    },
  },
]
