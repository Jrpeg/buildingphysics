/**
 * Tower shapes. Every shape is a grid of columns that may be stretched, trimmed or
 * bent: a layout says which grid points exist on each floor, where they are, and
 * what joins them. Floor 0 is the ground.
 */
import type { BuildingSpec } from './building'

export type ShapeId = 'box' | 'setback' | 'wedge' | 'pagoda' | 'lattice' | 'ring' | 'pyramid' | 'arena' | 'dome' | 'twins' | 'bridged' | 'bundle' | 'tripod' | 'spires'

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
  glassColor?: number
  /** Opaque wall panels instead of glass: colour and weight, kg/m². A shell covers the piers as well as the gaps. */
  clad?: { color: number; mass: number; shell?(f: number): boolean }
  /** Walls follow a curve around the middle rather than the grid. */
  round?: boolean
  /** Fixed column width, m, where the shape decides it rather than the load. */
  column?(f: number, ix: number, iz: number): number | undefined
  /** Columns are blocks that fill their bay, with lintels this deep between them. */
  lintel?: number
  /** Which separate tower a grid point belongs to, for giving each its own top. */
  group?(ix: number, iz: number): number
  /** Stack of [width, height] boxes on top of each tower. */
  top?(group: number): Cap | null
}

export interface Cap { tiers: [number, number][]; density: number; color: number; label: string }

/** Squashes a square, -1 to 1 each way, into a circle of radius 1. */
const disc = (u: number, v: number): [number, number] => [u * Math.sqrt(1 - (v * v) / 2), v * Math.sqrt(1 - (u * u) / 2)]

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

  if (s.shape === 'pyramid') {
    // Each level is a square of blocks, one block narrower on every side than the level below.
    const c = (nx - 1) / 2
    return {
      ...box,
      has: (f, ix, iz) => Math.max(Math.abs(ix - c), Math.abs(iz - c)) <= c - Math.max(0, f - 1),
      glass: false,
      column: (f) => (f === storeys ? 0.6 : 0.93) * bay,
      lintel: 8,
    }
  }

  if (s.shape === 'arena') {
    // Three square rings of the grid pulled into ovals. The outer wall survives at full height on one side only.
    const n = nx - 1
    const ring = (ix: number, iz: number) => Math.min(ix, iz, n - ix, n - iz)
    const angle = (ix: number, iz: number) => {
      const j = ring(ix, iz)
      const m = n - 2 * j
      const a = ix - j
      const b = iz - j
      const i = b === 0 ? a : a === m ? m + b : b === m ? 3 * m - a : 4 * m - b
      return (i / (4 * m)) * 2 * Math.PI - 0.75 * Math.PI
    }
    return {
      ...box,
      has(f, ix, iz) {
        const j = ring(ix, iz)
        const whole = Math.sin(angle(ix, iz)) < 0.3
        return j === 0 ? f <= (whole ? 4 : 2) : j === 1 ? f <= (whole ? 3 : 2) : j === 2 && f <= 1
      },
      pos(_f, ix, iz) {
        const j = ring(ix, iz)
        const a = angle(ix, iz)
        return [(93 - 17 * j) * Math.cos(a), (77 - 17 * j) * Math.sin(a)]
      },
      glass: false,
      round: true,
      solidity: 0.6,
    }
  }

  if (s.shape === 'dome') {
    // A square hall on points 2 to 7, a dome on the middle 4 × 4 of those, and a minaret in each corner of the grid.
    const hall = 3
    const inside = (i: number, lo: number, hi: number) => i >= lo && i <= hi
    const minaret = (ix: number, iz: number) => (ix === 0 || ix === nx - 1) && (iz === 0 || iz === nz - 1)
    const inHall = (ix: number, iz: number) => inside(ix, 2, 7) && inside(iz, 2, 7)
    const radius = (f: number) => table([[0, 15.5], [4, 15.5], [5, 16], [6, 15], [7, 12], [8, 7]], f)
    return {
      ...box,
      has: (f, ix, iz) => (minaret(ix, iz) ? f <= 5 : f <= hall ? inHall(ix, iz) : inside(ix, 3, 6) && inside(iz, 3, 6)),
      pos(f, ix, iz) {
        if (minaret(ix, iz)) return [Math.sign(ix - 1) * 46, Math.sign(iz - 1) * 46]
        // The dome's drum runs straight down through the hall.
        if (!inside(ix, 3, 6) || !inside(iz, 3, 6)) return [(ix - 4.5) * bay, (iz - 4.5) * bay]
        const [x, z] = disc((ix - 4.5) / 1.5, (iz - 4.5) / 1.5)
        return [x * radius(f), z * radius(f)]
      },
      column: (_f, ix, iz) => (minaret(ix, iz) ? 3.2 : undefined),
      clad: { color: 0xece8dc, mass: 250, shell: (f) => f > hall },
      top: () => ({ tiers: [[7, 2.5], [4, 2.5], [1.6, 3], [0.6, 5]], density: 300, color: 0xd8c383, label: 'Finial' }),
    }
  }

  if (s.shape === 'twins') {
    // The empty grid line between the towers keeps them apart.
    return {
      ...box,
      has: (_f, ix) => ix !== 4,
      pos: (_f, ix, iz) => (ix < 4 ? [(ix - 1.5) * bay - 46, (iz - 1.5) * bay + 34] : [(ix - 6.5) * bay + 46, (iz - 1.5) * bay - 34]),
      glassColor: 0x9fb0b6,
      group: (ix) => (ix < 4 ? 0 : 1),
      top: (g) => (g ? null : { tiers: [[5, 8], [2, 40], [0.9, 40]], density: 60, color: 0x8d979c, label: 'Mast' }),
    }
  }

  if (s.shape === 'bridged') {
    const deck = Math.round(storeys * 0.45)
    const radius = (f: number) => 23 * table([[0, 1], [0.68, 1], [0.8, 0.86], [0.9, 0.66], [1, 0.4]], f / storeys)
    const bridge = (ix: number, iz: number) => ix === 4 && (iz === 1 || iz === 2)
    return {
      ...box,
      has: (f, ix, iz) => ix !== 4 || (f === deck && bridge(ix, iz)),
      pos(f, ix, iz) {
        if (ix === 4) return [0, (iz - 1.5) * 2 * 5.4]
        const [x, z] = disc(((ix < 4 ? ix : ix - 5) - 1.5) / 1.5, (iz - 1.5) / 1.5)
        return [x * radius(f) + (ix < 4 ? -48 : 48), z * radius(f)]
      },
      // Splayed legs prop the middle of the bridge.
      braces: (f) => (f === deck ? [[3, 1, 4, 1], [3, 2, 4, 2], [5, 1, 4, 1], [5, 2, 4, 2]] : []),
      glassColor: 0xa9bcc3,
      group: (ix) => (ix < 4 ? 0 : 1),
      top: () => ({ tiers: [[11, 10], [7, 12], [3.5, 14], [1.2, 34]], density: 60, color: 0xb9c3c8, label: 'Spire' }),
    }
  }

  if (s.shape === 'bundle') {
    // Nine square tubes, one bay each, that stop at different heights.
    const heights = [[0.45, 0.82, 0.6], [1, 1, 0.82], [0.6, 0.82, 0.45]]
    const alive = (f: number, cx: number, cz: number) => cx >= 0 && cz >= 0 && cx < nx - 1 && cz < nz - 1 && Math.max(f, 1) / storeys <= heights[cz][cx] + 1e-6
    return {
      ...box,
      has: (f, ix, iz) => alive(f, ix, iz) || alive(f, ix - 1, iz) || alive(f, ix, iz - 1) || alive(f, ix - 1, iz - 1),
      beam: (f, axis, ix, iz) => alive(f, ix, iz) || (axis ? alive(f, ix - 1, iz) : alive(f, ix, iz - 1)),
      slab: alive,
      glassColor: 0x39454b,
      group: (ix) => (ix < 1 ? 0 : 1),
      top: () => ({ tiers: [[4, 10], [2, 34], [0.9, 36]], density: 60, color: 0xe2e5e6, label: 'Antenna' }),
    }
  }

  if (s.shape === 'tripod') {
    // Three wings off a three-sided core. Turn by turn each loses a bay, so the tower spirals as it thins.
    const reach = (nx - 2) / 2
    const bays = (wing: number, f: number) => {
      let left = reach
      for (let k = 0; k < 3 * reach; k++) if (k % 3 === wing && f / storeys > 0.14 + k * (0.66 / (3 * reach))) left--
      return left
    }
    const R = 13
    const side = Math.cos(Math.PI / 6)
    return {
      ...box,
      has(f, ix, iz) {
        if (iz > 1) return (ix === reach || ix === reach + 1) && iz - 1 <= bays(2, f)
        return ix <= reach ? reach - ix <= bays(0, f) : ix - reach - 1 <= bays(1, f)
      },
      pos(f, ix, iz) {
        const k = table([[0, 1], [0.8, 1], [1, 0.5]], f / storeys)
        const east = ix > reach ? 1 : -1
        if (iz > 1) return [east * R * side * k, R / 2 + (iz - 1) * bay]
        const out = (east > 0 ? ix - reach - 1 : reach - ix) * bay
        return iz ? [east * (R * side * k + out * side), (R / 2) * k - out / 2] : [east * (2.5 * k + out * side), -R * k - out / 2]
      },
      glassColor: 0x8fb0bf,
      top: () => ({ tiers: [[9, 14], [6, 22], [3.5, 28], [1.5, 44]], density: 50, color: 0xb9c3c8, label: 'Spire' }),
    }
  }

  if (s.shape === 'spires') {
    // Every pair of grid lines makes one spire. They share a nave, then rise alone and taper.
    const nave = 4
    const tall = [[12, 13, 12], [13, 19, 13], [13, 16, 13], [12, 14, 12]]
    const height = (ix: number, iz: number) => tall[iz >> 1][ix >> 1]
    const line = (i: number, n: number, k: number) => (bay + 12) * ((i >> 1) - (n / 2 - 1) / 2) + (i % 2 ? 0.5 : -0.5) * bay * k
    return {
      ...box,
      has: (f, ix, iz) => f <= height(ix, iz),
      pos(f, ix, iz) {
        const k = f <= nave ? 1 : 1 - 0.62 * ((f - nave) / (height(ix, iz) - nave)) ** 1.4
        return [line(ix, nx, k), line(iz, nz, k)]
      },
      beam: (f, axis, ix, iz) => f <= nave || (axis ? iz : ix) % 2 === 0,
      slab: (f, ix, iz) => f <= nave || (ix % 2 === 0 && iz % 2 === 0),
      clad: { color: 0xc9b48d, mass: 200 },
      group: (ix, iz) => (iz >> 1) * 8 + (ix >> 1),
      top: (g) => ({ tiers: g === 9 ? [[4, 7], [2.4, 7], [1, 7]] : [[3.4, 5], [2, 5], [0.9, 5]], density: 250, color: 0xd9c9a4, label: 'Pinnacle' }),
    }
  }
  return box
}
