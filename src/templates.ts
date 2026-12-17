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
    label: 'Empire',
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
  {
    icon: '🔺',
    name: 'Great Pyramid of Giza',
    label: 'Pyramid',
    facts: 'Giza ~2560 BC · Stone · 147 m',
    blurb: 'Shrugs off a siege. A meteor leaves a dent.',
    spec: make({ shape: 'pyramid', storeys: 6, nx: 11, nz: 11, bay: 21, storeyH: 24.4, columns: 'stone', beams: 'stone', floors: 'stone' }),
  },
  {
    icon: '🏟️',
    name: 'Colosseum',
    label: 'Colosseum',
    facts: 'Rome ~80 · Stone · 48 m',
    blurb: 'An old quake took one side. Finish the job?',
    spec: make({ shape: 'arena', storeys: 4, nx: 11, nz: 11, bay: 8, storeyH: 12, columns: 'stone', beams: 'timber', floors: 'timber', wall: [2.8, 2] }),
  },
  {
    icon: '🕌',
    name: 'Taj Mahal',
    label: 'Taj Mahal',
    facts: 'Agra 1653 · Marble · 73 m',
    blurb: 'The minarets stand on their own.',
    spec: make({ shape: 'dome', storeys: 8, nx: 10, nz: 10, bay: 11.4, storeyH: 7.5, columns: 'stone', beams: 'wroughtIron', floors: 'stone', wall: [2, 1.2] }),
  },
  {
    icon: '🌇',
    name: 'World Trade Center',
    label: 'WTC',
    facts: 'New York 1973 · Steel · 417 m',
    blurb: 'Two towers, 110 floors each. Stood until 2001.',
    spec: make({ shape: 'twins', storeys: 40, nx: 9, nz: 4, bay: 21, storeyH: 10.4, floorsPer: 2.75 }),
  },
  {
    icon: '⛪',
    name: 'Sagrada Família',
    label: 'Sagrada',
    facts: 'Barcelona 1882 · Concrete · 172 m',
    blurb: 'Twelve spires on one nave.',
    spec: make({ shape: 'spires', storeys: 19, nx: 6, nz: 8, bay: 10, storeyH: 8, columns: 'reinforced', beams: 'reinforced', minColumn: 0.7 }),
  },
  {
    icon: '🌉',
    name: 'Petronas Towers',
    label: 'Petronas',
    facts: 'Kuala Lumpur 1998 · Reinforced · 452 m',
    blurb: 'Topple one. Does the bridge take the other?',
    spec: make({ shape: 'bridged', storeys: 36, nx: 9, nz: 4, bay: 15, storeyH: 10.6, columns: 'reinforced', beams: 'reinforced', floorsPer: 2.4, minColumn: 0.8 }),
  },
  {
    icon: '🗄️',
    name: 'Willis Tower',
    label: 'Willis',
    facts: 'Chicago 1974 · Steel · 442 m',
    blurb: 'Nine tubes bundled into one.',
    spec: make({ shape: 'bundle', storeys: 40, nx: 4, nz: 4, bay: 22.9, storeyH: 11.05, floorsPer: 2.75 }),
  },
  {
    icon: '💉',
    name: 'Burj Khalifa',
    label: 'Burj',
    facts: 'Dubai 2010 · Reinforced · 828 m',
    blurb: 'The tallest. Three wings prop up one core.',
    spec: make({ shape: 'tripod', storeys: 60, nx: 8, nz: 5, bay: 17, storeyH: 12, columns: 'reinforced', beams: 'reinforced', floorsPer: 2.7, minColumn: 1 }),
  },
]
