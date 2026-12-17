/**
 * Structural materials. Values are typical expected strengths in SI units, rounded:
 * good enough to make materials behave unlike one another, not for real design.
 */

export interface Material {
  icon: string
  name: string
  /** One line on how it behaves. */
  blurb: string
  E: number
  G: number
  rho: number
  /** Strength in compression, tension, bending and shear, Pa. */
  fc: number
  ft: number
  fb: number
  fv: number
  /** Metals are rolled into hollow columns and I-beams; everything else is solid. */
  metal: boolean
  /** Brittle materials crack as soon as bending beats the squeeze of the load above. */
  brittle: boolean
  /** How far past first yield a bent column or beam can go before it fails. */
  ductility: { column: number; beam: number }
  /** Energy soaked up while breaking, J per m³ of member. */
  toughness: number
  /** Share of strength and stiffness left at a temperature in °C. */
  hotStrength: [number, number][]
  hotStiffness: [number, number][]
  color: { column: number; beam: number }
}

const STEEL_HOT: [number, number][] = [[400, 1], [500, 0.78], [600, 0.47], [700, 0.23], [800, 0.11], [1000, 0.04]]
const STEEL_HOT_E: [number, number][] = [[100, 1], [500, 0.6], [600, 0.31], [700, 0.13], [800, 0.09], [1000, 0.045]]
const CONCRETE_HOT: [number, number][] = [[100, 1], [400, 0.75], [600, 0.45], [800, 0.15], [1000, 0.05]]
const CONCRETE_HOT_E: [number, number][] = [[100, 1], [400, 0.4], [600, 0.2], [1000, 0.05]]
const MASONRY_HOT: [number, number][] = [[400, 1], [800, 0.6], [1000, 0.35]]
/** Timber chars from the outside in, so this stands for the sound core that is left. */
const TIMBER_HOT: [number, number][] = [[100, 1], [300, 0.65], [600, 0.3], [1000, 0.08]]

export type MaterialId = 'steel' | 'wroughtIron' | 'castIron' | 'reinforced' | 'concrete' | 'cement' | 'brick' | 'stone' | 'timber'

export const MATERIALS: Record<MaterialId, Material> = {
  steel: {
    icon: '🔩', name: 'Steel', blurb: 'Strong both ways, and bends a long way before it breaks. Softens in fire.',
    E: 200e9, G: 77e9, rho: 7850, fc: 390e6, ft: 390e6, fb: 390e6, fv: 117e6,
    metal: true, brittle: false, ductility: { column: 1.5, beam: 3 }, toughness: 12e6,
    hotStrength: STEEL_HOT, hotStiffness: STEEL_HOT_E, color: { column: 0x59636b, beam: 0x8a4b36 },
  },
  wroughtIron: {
    icon: '⚒️', name: 'Wrought iron', blurb: 'Steel’s forerunner: tough and bendable, but a little over half as strong.',
    E: 190e9, G: 73e9, rho: 7700, fc: 220e6, ft: 220e6, fb: 220e6, fv: 66e6,
    metal: true, brittle: false, ductility: { column: 1.4, beam: 2.2 }, toughness: 7e6,
    hotStrength: STEEL_HOT, hotStiffness: STEEL_HOT_E, color: { column: 0x6b4f3c, beam: 0x7d5c45 },
  },
  castIron: {
    icon: '🍳', name: 'Cast iron', blurb: 'Superb under a squeeze, but snaps without warning when bent or pulled.',
    E: 100e9, G: 40e9, rho: 7200, fc: 500e6, ft: 120e6, fb: 190e6, fv: 90e6,
    metal: true, brittle: true, ductility: { column: 1, beam: 1 }, toughness: 8e5,
    hotStrength: STEEL_HOT, hotStiffness: STEEL_HOT_E, color: { column: 0x34383b, beam: 0x44494d },
  },
  reinforced: {
    icon: '🏗️', name: 'Reinforced concrete', blurb: 'Concrete takes the squeeze, steel bars take the pull. Heavy, stiff and fairly forgiving.',
    E: 30e9, G: 12.5e9, rho: 2450, fc: 42e6, ft: 8e6, fb: 24e6, fv: 4.5e6,
    metal: false, brittle: false, ductility: { column: 1.4, beam: 3 }, toughness: 2.5e5,
    hotStrength: CONCRETE_HOT, hotStiffness: CONCRETE_HOT_E, color: { column: 0x9a9b98, beam: 0x8b8c89 },
  },
  concrete: {
    icon: '🪨', name: 'Plain concrete', blurb: 'No steel bars inside. Fine in columns, but a beam cracks straight through.',
    E: 28e9, G: 11.5e9, rho: 2350, fc: 32e6, ft: 2.5e6, fb: 4e6, fv: 2.5e6,
    metal: false, brittle: true, ductility: { column: 1, beam: 1 }, toughness: 4e4,
    hotStrength: CONCRETE_HOT, hotStiffness: CONCRETE_HOT_E, color: { column: 0xb5b4ae, beam: 0xa9a8a2 },
  },
  cement: {
    icon: '🪣', name: 'Cement mortar', blurb: 'Concrete without the stones: weaker, more bendy and just as brittle.',
    E: 16e9, G: 6.7e9, rho: 2050, fc: 18e6, ft: 1.6e6, fb: 2.8e6, fv: 1.6e6,
    metal: false, brittle: true, ductility: { column: 1, beam: 1 }, toughness: 2e4,
    hotStrength: CONCRETE_HOT, hotStiffness: CONCRETE_HOT_E, color: { column: 0xc9c7bf, beam: 0xbdbbb3 },
  },
  brick: {
    icon: '🧱', name: 'Brick', blurb: 'Stands by its own weight. Good at holding up, poor at being pushed sideways.',
    E: 6e9, G: 2.4e9, rho: 1900, fc: 10e6, ft: 0.3e6, fb: 0.7e6, fv: 0.6e6,
    metal: false, brittle: true,
    // Bonded brickwork arches and interlocks after it first cracks.
    ductility: { column: 2, beam: 4 }, toughness: 1.5e4,
    hotStrength: MASONRY_HOT, hotStiffness: MASONRY_HOT, color: { column: 0x7b4636, beam: 0x733f30 },
  },
  stone: {
    icon: '🏛️', name: 'Stone', blurb: 'Heavy blocks, very strong when squeezed. The joints between them open easily.',
    E: 35e9, G: 14e9, rho: 2600, fc: 45e6, ft: 1.2e6, fb: 2.5e6, fv: 2e6,
    metal: false, brittle: true, ductility: { column: 1, beam: 1 }, toughness: 3e4,
    hotStrength: MASONRY_HOT, hotStiffness: MASONRY_HOT, color: { column: 0xd6d0c0, beam: 0xc6bfad },
  },
  timber: {
    icon: '🪵', name: 'Timber', blurb: 'Light for its strength, so quakes pull on it less. Snaps when overbent, and burns.',
    E: 12e9, G: 0.8e9, rho: 480, fc: 28e6, ft: 20e6, fb: 32e6, fv: 3.5e6,
    metal: false, brittle: false, ductility: { column: 1.1, beam: 1.2 }, toughness: 1.5e5,
    hotStrength: TIMBER_HOT, hotStiffness: TIMBER_HOT, color: { column: 0xa8743f, beam: 0xb9854d },
  },
}

export interface Floor {
  icon: string
  name: string
  blurb: string
  /** Weight including finishes and contents, Pa. */
  load: number
  /** In-plane stiffness as if the floor were as thick as the concrete slab, so thin metal plate counts for less. */
  E: number
  /** Energy and force to punch through one 3 m square of it. */
  energy: number
  force: number
  /** Share of its strength that everyday load uses. Once heat leaves less than this, it falls. */
  use: number
  /** Share of strength left at a temperature in °C. */
  hot: [number, number][]
  /** Keeps burning by itself once alight. */
  burns: boolean
  /** Breaks up into rubble when crushed. */
  crumbles: boolean
  color: number
}

/** `concrete` is the reinforced slab and `plain` has no bars; saved scenarios rely on these ids. */
export type FloorId = 'concrete' | 'timber' | 'steel' | 'wroughtIron' | 'castIron' | 'plain' | 'cement' | 'brick' | 'stone'

export const FLOORS: Record<FloorId, Floor> = {
  steel: { icon: '🔩', name: 'Steel deck', blurb: 'Light, and the hardest to punch through. Sags in a fire.', load: 3200, E: 12e9, energy: 2e5, force: 1.2e6, use: 0.45, hot: STEEL_HOT, burns: false, crumbles: false, color: 0x7b858c },
  wroughtIron: { icon: '⚒️', name: 'Wrought iron plate', blurb: 'Light and tough, a step below steel. Sags in a fire.', load: 3400, E: 11e9, energy: 1.2e5, force: 8e5, use: 0.5, hot: STEEL_HOT, burns: false, crumbles: false, color: 0x80665a },
  castIron: { icon: '🍳', name: 'Cast iron plate', blurb: 'Takes a fair load, then shatters. Fails in a fire.', load: 4000, E: 14e9, energy: 1.5e4, force: 5e5, use: 0.45, hot: STEEL_HOT, burns: false, crumbles: false, color: 0x54595d },
  concrete: { icon: '🏗️', name: 'Reinforced concrete', blurb: 'Heavy and stiff. Its steel bars resist punching, and it outlasts steel in a fire.', load: 6000, E: 30e9, energy: 6e4, force: 8e5, use: 0.25, hot: CONCRETE_HOT, burns: false, crumbles: true, color: 0xb4b1a9 },
  plain: { icon: '🪨', name: 'Plain concrete', blurb: 'As heavy as reinforced, but debris goes straight through.', load: 5900, E: 28e9, energy: 1.2e4, force: 2.5e5, use: 0.35, hot: CONCRETE_HOT, burns: false, crumbles: true, color: 0xc0beb6 },
  cement: { icon: '🪣', name: 'Cement mortar', blurb: 'The easiest floor to break.', load: 5400, E: 16e9, energy: 6e3, force: 1.6e5, use: 0.4, hot: CONCRETE_HOT, burns: false, crumbles: true, color: 0xcfccc3 },
  brick: { icon: '🧱', name: 'Brick vaults', blurb: 'Heavy and brittle, but shrugs off fire.', load: 6500, E: 6e9, energy: 1e4, force: 2e5, use: 0.2, hot: MASONRY_HOT, burns: false, crumbles: true, color: 0x935846 },
  stone: { icon: '🏛️', name: 'Stone slabs', blurb: 'The heaviest, and it cracks on impact. Shrugs off fire.', load: 7000, E: 20e9, energy: 1e4, force: 2.2e5, use: 0.3, hot: MASONRY_HOT, burns: false, crumbles: true, color: 0xd2cbb9 },
  timber: { icon: '🪵', name: 'Timber deck', blurb: 'The lightest, so quakes pull on it least. Catches fire and keeps burning.', load: 2800, E: 6e9, energy: 2.5e4, force: 2.5e5, use: 0.35, hot: TIMBER_HOT, burns: true, crumbles: false, color: 0xc09a68 },
}

export function lookup(table: [number, number][], T: number): number {
  if (T <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++)
    if (T <= table[i][0]) {
      const [t0, k0] = table[i - 1]
      const [t1, k1] = table[i]
      return k0 + ((k1 - k0) * (T - t0)) / (t1 - t0)
    }
  return table[table.length - 1][1]
}
