import { DEFAULT_SPEC, type BuildingSpec } from './sim/building'

export interface Template {
  name: string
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
    name: 'Office tower',
    facts: 'A plain steel frame, 72 m',
    blurb: 'The baseline. Change its materials below to compare them fairly.',
    spec: make({}),
  },
  {
    name: 'Monadnock Building',
    facts: 'Chicago, 1891. Brick, 66 m',
    blurb: 'Held up by its own brick walls, 1.8 m thick at the base, with iron columns inside. Shrugs off a gale, but a mild earthquake (0.1 g) brings it down.',
    spec: make({ storeys: 16, nx: 5, nz: 6, bay: 5, storeyH: 4.1, columns: 'brick', beams: 'wroughtIron', floors: 'timber', wall: [1.8, 0.46] }),
  },
  {
    name: 'Hōryū-ji pagoda',
    facts: 'Nara, around 700. Timber, 32 m',
    blurb: 'Among the oldest wooden buildings in the world. Light timber rides out shaking that fells brick and stone.',
    spec: make({ shape: 'pagoda', storeys: 5, nx: 4, nz: 4, bay: 3.2, storeyH: 4.3, columns: 'timber', beams: 'timber', floors: 'timber', minColumn: 0.45 }),
  },
  {
    name: 'Mjøstårnet',
    facts: 'Norway, 2019. Timber, 85 m',
    blurb: 'A modern timber tower, kept stiff by diagonal braces. It stands in a 25 m/s gale. Take the bracing out and the same gale wins.',
    spec: make({ storeys: 18, nx: 4, nz: 6, bay: 6, storeyH: 4.7, columns: 'timber', beams: 'timber', floors: 'timber', bracing: true, minColumn: 0.8 }),
  },
  {
    name: 'Empire State Building',
    facts: 'New York, 1931. Steel, 381 m to the roof',
    blurb: 'Steps inwards as it rises. Each storey here stands for two real ones. The largest model, so it can run slowly.',
    spec: make({ shape: 'setback', storeys: 48, nx: 7, nz: 6, bay: 10, storeyH: 7.94, floorsPer: 2 }),
  },
  {
    name: 'Flatiron Building',
    facts: 'New York, 1902. Steel, 87 m',
    blurb: 'A wedge with a nose only a few metres wide. Wind on its long side catches far more of it than wind on the nose.',
    spec: make({ shape: 'wedge', storeys: 22, nx: 4, nz: 8, bay: 8.2, storeyH: 3.95 }),
  },
  {
    name: 'Eiffel Tower',
    facts: 'Paris, 1889. Wrought iron, 276 m to the top platform',
    blurb: 'Four splayed iron legs and almost no floors. Wind blows straight through it, so it outlasts heavier towers in a storm. Try cutting the columns of one leg.',
    spec: make({ shape: 'lattice', storeys: 24, nx: 4, nz: 4, bay: 125 / 3, storeyH: 11.5, columns: 'wroughtIron', beams: 'wroughtIron', floors: 'timber', minColumn: 0.6 }),
  },
  {
    name: 'Ingalls Building',
    facts: 'Cincinnati, 1903. Reinforced concrete, 64 m',
    blurb: 'The first reinforced concrete skyscraper. Swap its columns and beams to plain concrete to see what the steel bars do.',
    spec: make({ storeys: 16, nx: 4, nz: 7, bay: 5, storeyH: 4, columns: 'reinforced', beams: 'reinforced', minColumn: 0.6 }),
  },
  {
    name: 'Leaning Tower of Pisa',
    facts: 'Pisa, 1372. Stone, 56 m, leaning 4°',
    blurb: 'A hollow stone ring. Raise the lean in the settings to find where it gives way: it is closer than you might think.',
    spec: make({ shape: 'ring', storeys: 8, nx: 4, nz: 4, bay: 3.5, storeyH: 7, lean: 4, columns: 'stone', beams: 'stone', wall: [2.4, 1.6] }),
  },
]
