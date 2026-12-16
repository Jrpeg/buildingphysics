/**
 * Tower shapes. Every shape is a grid of columns that may be stretched, trimmed or
 * bent: a layout says which grid points exist on each floor, where they are, and
 * what joins them. Floor 0 is the ground.
 */
import type { BuildingSpec } from './building'

export type ShapeId = 'box' | 'setback' | 'wedge' | 'pagoda' | 'lattice' | 'ring'

/** Grid points at the foot and head of a brace: [ix, iz] on the floor below, then on this floor. */
export type BraceEnds = [number, number, number, number]

export interface Layout {
  has(f: number, ix: number, iz: number): boolean
  /** Position in plan before any lean. */
  pos(f: number, ix: number, iz: number): [number, number]
  /** Whether a beam leaves this point along x (axis 0) or z (axis 1). */
  beam(f: number, axis: 0 | 1, ix: number, iz: number): boolean
  slab(f: number, ix: number, iz: number): boolean
  braces(f: number): BraceEnds[]
  glass: boolean
  /** Share of the outline that catches the wind. */
  solidity: number
  roofs: boolean
  mast: boolean
}

function table(points: [number, number][], x: number): number {
  let i = 1
  while (i < points.length - 1 && x > points[i][0]) i++
  const [x0, y0] = points[i - 1]
  const [x1, y1] = points[i]
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}

export function makeLayout(s: BuildingSpec): Layout {
  const { nx, nz, bay, storeys } = s
  const W = (nx - 1) * bay
  const D = (nz - 1) * bay
  const box: Layout = {
    has: () => true,
    pos: (_f, ix, iz) => [ix * bay - W / 2, iz * bay - D / 2],
    beam: () => true,
    slab: () => true,
    braces: (f) => {
      if (!s.bracing) return []
      // One braced bay on each face, zig-zagging up the tower.
      const mx = Math.floor((nx - 2) / 2)
      const mz = Math.floor((nz - 2) / 2)
      const a = f % 2
      const out: BraceEnds[] = []
      for (const iz of [0, nz - 1]) out.push([mx + a, iz, mx + 1 - a, iz])
      for (const ix of [0, nx - 1]) out.push([ix, mz + a, ix, mz + 1 - a])
      return out
    },
    glass: true,
    solidity: 1,
    roofs: false,
    mast: false,
  }

  if (s.shape === 'setback') {
    // Steps in from the edges as it rises, like New York towers after 1916.
    const inset = (f: number): [number, number] => {
      const h = f / storeys
      const steps: [number, number, number][] = [[0.07, 0, 0], [0.22, 0, 1], [0.8, 1, 1], [0.91, 2, 1], [1, 2, 2]]
      const [, x, z] = steps.find(([top]) => h <= top)!
      return [Math.min(x, Math.floor((nx - 2) / 2)), Math.min(z, Math.floor((nz - 2) / 2))]
    }
    return {
      ...box,
      has(f, ix, iz) {
        // Ground-level points exist wherever the first floor needs them.
        const [x, z] = inset(Math.max(f, 1))
        return ix >= x && ix < nx - x && iz >= z && iz < nz - z
      },
      mast: true,
    }
  }

  if (s.shape === 'wedge') {
    // One straight side; the other closes in until the nose is only 4 m wide.
    return {
      ...box,
      pos(_f, ix, iz) {
        const width = 4 + (W - 4) * (1 - iz / (nz - 1))
        return [(ix / (nx - 1)) * width - W / 3, iz * bay - D / 2]
      },
    }
  }

  if (s.shape === 'pagoda') {
    return {
      ...box,
      pos(f, ix, iz) {
        const k = 1 - (0.5 * f) / storeys
        return [(ix * bay - W / 2) * k, (iz * bay - D / 2) * k]
      },
      glass: false,
      solidity: 0.8,
      roofs: true,
    }
  }

  if (s.shape === 'ring') {
    // The twelve outer points of a 4 × 4 grid, moved onto a circle.
    const edge = (ix: number, iz: number) => ix === 0 || iz === 0 || ix === nx - 1 || iz === nz - 1
    return {
      ...box,
      has: (_f, ix, iz) => edge(ix, iz),
      pos(_f, ix, iz) {
        const n = nx - 1
        const i = iz === 0 ? ix : ix === n ? n + iz : iz === n ? 3 * n - ix : 4 * n - iz
        const a = (i / (4 * n)) * 2 * Math.PI
        const r = (4 * n * bay) / (2 * Math.PI)
        return [r * Math.cos(a), r * Math.sin(a)]
      },
      slab: () => false,
      glass: false,
      beam: (_f, axis, ix, iz) => (axis === 0 ? iz === 0 || iz === nz - 1 : ix === 0 || ix === nx - 1),
    }
  }

  if (s.shape === 'lattice') {
    // Four splayed legs, each a cluster of four columns, merging into one shaft above the second platform.
    const merge = Math.round(storeys * 0.42)
    const decks = [Math.round(storeys * 0.208), merge, storeys]
    const k = W / 125
    const half = (f: number) => k * table([[0, 62.5], [0.208, 33], [0.42, 19], [0.65, 10.5], [0.85, 7], [1, 5]], f / storeys)
    const leg = (f: number) => (f > merge ? (2 * half(f)) / 3 : k * table([[0, 25], [0.208, 15], [0.42, 11]], f / storeys))
    const line = (f: number, i: number) => {
      const h = half(f)
      const t = leg(f)
      return [-h, -h + t, h - t, h][i]
    }
    return {
      ...box,
      pos: (f, ix, iz) => [line(f, ix), line(f, iz)],
      beam(f, axis, ix, iz) {
        const gap = (axis === 0 ? ix : iz) === 1
        return !gap || f > merge || decks.includes(f)
      },
      slab: (f, ix, iz) => decks.includes(f) && (f === storeys || !(ix === 1 && iz === 1)),
      braces(f) {
        const out: BraceEnds[] = []
        const a = f % 2
        for (const line of f > merge ? [0, 3] : [0, 1, 2, 3])
          for (const from of f > merge ? [0, 1, 2] : [0, 2]) {
            out.push([from + a, line, from + 1 - a, line])
            out.push([line, from + a, line, from + 1 - a])
          }
        return out
      },
      glass: false,
      solidity: 0.3,
    }
  }
  return box
}
