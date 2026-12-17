import { DEFAULT_SPEC, type BuildingSpec } from './sim/building'

export interface Template {
  icon: string
  name: string
  /** Short name for the building grid. */
  label: string
  /** Where, when and what it is made of. */
  facts: string
  /** What sets it apart, and something worth trying. */
  blurb: string
  spec: BuildingSpec
}

const make = (s: Partial<BuildingSpec>): BuildingSpec => ({ ...DEFAULT_SPEC, ...s })

/** Simplified likenesses: overall size, shape and main material follow the real building; the framing does not. */
export const TEMPLATES: Template[] = [
  {
    icon: '🏢',
    name: 'Office tower',
    label: 'Office',
    facts: 'Steel · 72 m',
    blurb: 'The baseline for comparing materials.',
    spec: make({}),
  },
  {
    icon: '🧱',
    name: 'Monadnock Building',
    label: 'Monadnock',
    facts: 'Chicago 1891 · Brick · 66 m',
    blurb: 'Fine in a gale. Hates a 0.1 g quake.',
    spec: make({ storeys: 16, nx: 5, nz: 6, bay: 5, storeyH: 4.1, columns: 'brick', beams: 'wroughtIron', floors: 'timber', wall: [1.8, 0.46] }),
  },
  {
    icon: '🏯',
    name: 'Hōryū-ji pagoda',
    label: 'Hōryū-ji',
    facts: 'Nara ~700 · Timber · 32 m',
    blurb: 'Rides out quakes that fell brick.',
    spec: make({ shape: 'pagoda', storeys: 5, nx: 4, nz: 4, bay: 3.2, storeyH: 4.3, columns: 'timber', beams: 'timber', floors: 'timber', minColumn: 0.45 }),
  },
  {
    icon: '🌲',
    name: 'Mjøstårnet',
    label: 'Mjøstårnet',
    facts: 'Norway 2019 · Timber · 85 m',
    blurb: 'Remove the bracing, then try 25 m/s wind.',
    spec: make({ storeys: 18, nx: 4, nz: 6, bay: 6, storeyH: 4.7, columns: 'timber', beams: 'timber', floors: 'timber', bracing: true, minColumn: 0.8 }),
  },
  {
    icon: '🏙️',
    name: 'Empire State Building',
    label: 'Empire State',
    facts: 'New York 1931 · Steel · 381 m',
    blurb: 'The biggest. Can run slowly.',
    spec: make({ shape: 'setback', storeys: 48, nx: 7, nz: 6, bay: 10, storeyH: 7.94, floorsPer: 2 }),
  },
  {
    icon: '📐',
    name: 'Flatiron Building',
    label: 'Flatiron',
    facts: 'New York 1902 · Steel · 87 m',
    blurb: 'Wind on the long side hits hardest.',
    spec: make({ shape: 'wedge', storeys: 22, nx: 4, nz: 8, bay: 8.2, storeyH: 3.95 }),
  },
  {
    icon: '🗼',
    name: 'Eiffel Tower',
    label: 'Eiffel',
    facts: 'Paris 1889 · Iron · 276 m',
    blurb: 'Wind blows through it. Cut one leg.',
    spec: make({ shape: 'lattice', storeys: 24, nx: 4, nz: 4, bay: 125 / 3, storeyH: 11.5, columns: 'wroughtIron', beams: 'wroughtIron', floors: 'timber', minColumn: 0.6 }),
  },
  {
    icon: '🏗️',
    name: 'Ingalls Building',
    label: 'Ingalls',
    facts: 'Cincinnati 1903 · Reinforced · 64 m',
    blurb: 'Try it in plain concrete.',
    spec: make({ storeys: 16, nx: 4, nz: 7, bay: 5, storeyH: 4, columns: 'reinforced', beams: 'reinforced', minColumn: 0.6 }),
  },
  {
    icon: '🏛️',
    name: 'Leaning Tower of Pisa',
    label: 'Pisa',
    facts: 'Pisa 1372 · Stone · 56 m',
    blurb: 'How far can it lean?',
    spec: make({ shape: 'ring', storeys: 8, nx: 4, nz: 4, bay: 3.5, storeyH: 7, lean: 4, columns: 'stone', beams: 'stone', wall: [2.4, 1.6] }),
  },
]
