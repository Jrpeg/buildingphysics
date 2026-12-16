/** Generates a steel-framed tower: the structural frame and the boxes that represent it. */

export interface BuildingSpec {
  storeys: number
  /** Columns along each plan direction. */
  nx: number
  nz: number
  bay: number
  storeyH: number
  /** Multiplies member capacity: below 1 is under-designed. */
  strength: number
  bracing: boolean
}

export const DEFAULT_SPEC: BuildingSpec = {
  storeys: 20, nx: 4, nz: 4, bay: 6, storeyH: 3.6, strength: 1, bracing: false,
}

export const STEEL = { E: 200e9, G: 77e9, fy: 355e6, rho: 7850 }
const CONCRETE_E = 30e9
export const G0 = 9.81
export const SLAB_T = 0.16
/** Floor load in Pa: slab, finishes and contents. */
export const FLOOR_LOAD = 6000

export type MemberKind = 'column' | 'beam' | 'brace'
export type PartKind = MemberKind | 'slab' | 'glass'
export const KINDS: PartKind[] = ['column', 'beam', 'brace', 'slab', 'glass']

export interface Member {
  kind: MemberKind
  a: number
  b: number
  storey: number
  A: number
  Iy: number
  Iz: number
  J: number
  /** Plastic section moduli. */
  Zy: number
  Zz: number
  /** Smallest radius of gyration. */
  r: number
  L: number
  depth: number
  width: number
  label: string
}

export interface Panel {
  nodes: [number, number, number, number]
  beams: number[]
  storey: number
  label: string
}

/** One visible, collidable box. Members, slab quarters and glass panes each get one. */
export interface Part {
  kind: PartKind
  /** Member index, panel index, or for glass the beam it hangs from. */
  owner: number
  size: [number, number, number]
  pos: [number, number, number]
  quat: [number, number, number, number]
  mass: number
  storey: number
  nodes: number[]
  label: string
}

export interface Building {
  spec: BuildingSpec
  perFloor: number
  nodePos: Float64Array
  nodeFixed: boolean[]
  members: Member[]
  panels: Panel[]
  parts: Part[]
  /** Part index of each member. */
  memberPart: number[]
  /** Part indices of each panel's quarters. */
  panelParts: number[][]
  width: number
  depth: number
  height: number
}

/** Nodes are numbered from the roof down; see frame.ts for why. */
export function nodeId(s: BuildingSpec, floor: number, ix: number, iz: number): number {
  return (s.storeys - floor) * s.nx * s.nz + iz * s.nx + ix
}

export function buildBuilding(spec: BuildingSpec): Building {
  const { storeys, nx, nz, bay, storeyH } = spec
  const perFloor = nx * nz
  const nNodes = perFloor * (storeys + 1)
  const nodePos = new Float64Array(3 * nNodes)
  const nodeFixed: boolean[] = new Array(nNodes).fill(false)
  const width = (nx - 1) * bay
  const depth = (nz - 1) * bay
  for (let f = 0; f <= storeys; f++)
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const n = nodeId(spec, f, ix, iz)
        nodePos[3 * n] = ix * bay - width / 2
        nodePos[3 * n + 1] = f * storeyH
        nodePos[3 * n + 2] = iz * bay - depth / 2
        nodeFixed[n] = f === 0
      }

  const members: Member[] = []
  const panels: Panel[] = []
  const parts: Part[] = []
  const memberPart: number[] = []
  const panelParts: number[][] = []
  const grid = (ix: number, iz: number) => `${String.fromCharCode(65 + ix)}${iz + 1}`
  const mid = (a: number, b: number): [number, number, number] => [
    (nodePos[3 * a] + nodePos[3 * b]) / 2,
    (nodePos[3 * a + 1] + nodePos[3 * b + 1]) / 2,
    (nodePos[3 * a + 2] + nodePos[3 * b + 2]) / 2,
  ]

  const k = bay / 6
  const beamD = 0.45 * k
  const beamW = 0.2 * k
  const beamSec = { A: 0.0095 * k * k, Iz: 3.2e-4 * k ** 4, Iy: 2e-5 * k ** 4, J: 6e-7 * k ** 4, Zz: 1.7e-3 * k ** 3, Zy: 3e-4 * k ** 3, r: 0.045 * k }

  /**
   * Square box columns sized so gravity uses about half their yield strength,
   * stepping every three storeys as real towers do.
   */
  const columnWidth = (storey: number, ix: number, iz: number): number => {
    const tier = storey - ((storey - 1) % 3)
    const trib = (ix % (nx - 1) ? 1 : 0.5) * (iz % (nz - 1) ? 1 : 0.5) * bay * bay
    const N = trib * FLOOR_LOAD * 1.1 * (storeys - tier + 1)
    return Math.max(0.24, Math.sqrt(N / (0.5 * STEEL.fy) / 0.36))
  }

  const addMember = (m: Member, size: [number, number, number], quat: [number, number, number, number], shift = 0) => {
    const i = members.push(m) - 1
    const pos = mid(m.a, m.b)
    pos[1] += shift
    memberPart[i] = parts.push({
      kind: m.kind, owner: i, size, pos, quat, mass: m.A * m.L * STEEL.rho, storey: m.storey, nodes: [m.a, m.b], label: m.label,
    }) - 1
    return i
  }

  for (let f = 1; f <= storeys; f++) {
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const b = columnWidth(f, ix, iz)
        addMember(
          {
            kind: 'column', a: nodeId(spec, f - 1, ix, iz), b: nodeId(spec, f, ix, iz), storey: f,
            A: 0.36 * b * b, Iy: 0.0492 * b ** 4, Iz: 0.0492 * b ** 4, J: 0.073 * b ** 4, Zy: 0.122 * b ** 3, Zz: 0.122 * b ** 3,
            r: 0.37 * b, L: storeyH, depth: b, width: b, label: `Column ${grid(ix, iz)}, storey ${f}`,
          },
          // Stands on the slab below and stops under the beams above.
          [b, storeyH - beamD - SLAB_T - 0.05, b], [0, 0, 0, 1], (SLAB_T + 0.01 - beamD) / 2,
        )
      }
    const bx: number[][] = []
    const bz: number[][] = []
    const beam = (a: number, b: number, label: string, alongX: boolean) =>
      addMember(
        { kind: 'beam', a, b, storey: f, ...beamSec, L: bay, depth: beamD, width: beamW, label },
        alongX ? [bay - 0.4 * k, beamD, beamW] : [beamW, beamD, bay - 0.4 * k], [0, 0, 0, 1], -beamD / 2,
      )
    for (let iz = 0; iz < nz; iz++) {
      bx[iz] = []
      for (let ix = 0; ix < nx - 1; ix++)
        bx[iz][ix] = beam(nodeId(spec, f, ix, iz), nodeId(spec, f, ix + 1, iz), `Beam ${grid(ix, iz)}–${grid(ix + 1, iz)}, floor ${f}`, true)
    }
    for (let iz = 0; iz < nz - 1; iz++) {
      bz[iz] = []
      for (let ix = 0; ix < nx; ix++)
        bz[iz][ix] = beam(nodeId(spec, f, ix, iz), nodeId(spec, f, ix, iz + 1), `Beam ${grid(ix, iz)}–${grid(ix, iz + 1)}, floor ${f}`, false)
    }

    for (let iz = 0; iz < nz - 1; iz++)
      for (let ix = 0; ix < nx - 1; ix++) {
        const nodes: Panel['nodes'] = [nodeId(spec, f, ix, iz), nodeId(spec, f, ix + 1, iz), nodeId(spec, f, ix, iz + 1), nodeId(spec, f, ix + 1, iz + 1)]
        const label = `Slab ${grid(ix, iz)}–${grid(ix + 1, iz + 1)}, floor ${f}`
        const p = panels.push({ nodes, beams: [bx[iz][ix], bx[iz + 1][ix], bz[iz][ix], bz[iz][ix + 1]], storey: f, label }) - 1
        panelParts[p] = []
        for (let q = 0; q < 4; q++)
          panelParts[p].push(parts.push({
            kind: 'slab', owner: p, size: [bay / 2 - 0.02, SLAB_T, bay / 2 - 0.02],
            pos: [nodePos[3 * nodes[0]] + bay * (q & 1 ? 0.75 : 0.25), f * storeyH + SLAB_T / 2 + 0.01, nodePos[3 * nodes[0] + 2] + bay * (q & 2 ? 0.75 : 0.25)],
            quat: [0, 0, 0, 1], mass: (FLOOR_LOAD / G0) * (bay / 2) ** 2, storey: f, nodes: [...nodes], label,
          }) - 1)
      }

    // Glass hangs from the perimeter beam above it.
    const pane = (beamIdx: number, alongX: boolean, out: number) => {
      const m = members[beamIdx]
      const pos = mid(m.a, m.b)
      pos[1] -= storeyH / 2 - SLAB_T
      pos[alongX ? 2 : 0] += out * 0.34
      const h = storeyH - 0.12
      const w = bay - 0.1
      parts.push({
        kind: 'glass', owner: beamIdx, size: alongX ? [w, h, 0.05] : [0.05, h, w], pos, quat: [0, 0, 0, 1],
        mass: w * h * 30, storey: f, nodes: [m.a, m.b], label: `Glazing, storey ${f}`,
      })
    }
    for (let ix = 0; ix < nx - 1; ix++) pane(bx[0][ix], true, -1), pane(bx[nz - 1][ix], true, 1)
    for (let iz = 0; iz < nz - 1; iz++) pane(bz[iz][0], false, -1), pane(bz[iz][nx - 1], false, 1)

    if (spec.bracing) {
      // One braced bay on each face, zig-zagging up the tower.
      const A = 0.008 * k * k
      const brace = (a: number, b: number, label: string) => {
        const d = [0, 1, 2].map((c) => nodePos[3 * b + c] - nodePos[3 * a + c])
        const L = Math.hypot(...d)
        // Quaternion turning local X onto the brace direction.
        const q = [0, -d[2] / L, d[1] / L, 1 + d[0] / L]
        const ql = Math.hypot(...q)
        const quat = (ql < 1e-6 ? [0, 1, 0, 0] : q.map((c) => c / ql)) as [number, number, number, number]
        addMember({ kind: 'brace', a, b, storey: f, A, Iy: 1e-5, Iz: 1e-5, J: 1e-5, Zy: 1e-4, Zz: 1e-4, r: 0.07 * k, L, depth: 0.18, width: 0.18, label }, [L - 1, 0.18, 0.18], quat)
      }
      const mx = Math.floor((nx - 2) / 2)
      const mz = Math.floor((nz - 2) / 2)
      const flip = f % 2
      for (const iz of [0, nz - 1])
        brace(nodeId(spec, f - 1, mx + flip, iz), nodeId(spec, f, mx + 1 - flip, iz), `Brace ${grid(mx, iz)}–${grid(mx + 1, iz)}, storey ${f}`)
      for (const ix of [0, nx - 1])
        brace(nodeId(spec, f - 1, ix, mz + flip), nodeId(spec, f, ix, mz + 1 - flip), `Brace ${grid(ix, mz)}–${grid(ix, mz + 1)}, storey ${f}`)
    }
  }
  return { spec, perFloor, nodePos, nodeFixed, members, panels, parts, memberPart, panelParts, width, depth, height: storeys * storeyH }
}

/** In-plane stiffness of a floor panel, represented by two crossed struts. */
export const DIAPHRAGM = { E: CONCRETE_E, A: 0.25 }
