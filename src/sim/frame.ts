/**
 * 3D frame solver: direct stiffness method with Newmark time stepping.
 *
 * Six degrees of freedom per node (3 translations, 3 rotations), Y up, SI units.
 * The matrix is stored by rows inside a fixed envelope and factorised as L·Lᵀ.
 * Row i of L depends only on rows before it, so after a member breaks we only
 * redo rows from the first one that changed. Number nodes top-down and damage
 * near the base, the usual case, becomes cheap to re-solve.
 */

export interface Section {
  A: number
  /** Second moment for bending in the local x-z plane (about local y). */
  Iy: number
  /** Second moment for bending in the local x-y plane (about local z). */
  Iz: number
  J: number
}

export interface FrameElement {
  a: number
  b: number
  L: number
  alive: boolean
  /** Rests on its ends without being fixed to them, so it carries load but passes on no bending. */
  simple: boolean
  /** Stiffness multiplier, below 1 when heated. */
  scale: number
  /** Uniform load per metre, acting straight down. */
  w: number
  /** Local uniform load direction: local components of (0,-1,0). */
  down: [number, number, number]
  /** Global stiffness, 12x12. */
  kG: Float64Array
  /** Local stiffness times rotation: maps global displacements to local end forces. */
  kT: Float64Array
  R: number[]
}

export interface MemberForces {
  /** Axial force, tension positive. */
  N: number
  My: number
  Mz: number
  V: number
}

// Newmark parameters, with slight numerical damping of the highest frequencies.
const GAMMA = 0.6
const BETA = 0.3025

export class FrameSolver {
  readonly n: number
  readonly elements: FrameElement[] = []
  readonly u: Float64Array
  readonly v: Float64Array
  readonly acc: Float64Array
  readonly mass: Float64Array
  private readonly row: Int32Array
  private first!: Int32Array
  private ptr!: Int32Array
  private K!: Float64Array
  private L!: Float64Array
  private eff!: Int32Array
  private dirty = 0
  private kS = 1
  private mS = 0
  private readonly rhs: Float64Array
  private readonly tmp: Float64Array
  private readonly ue = new Float64Array(12)
  private readonly fe = new Float64Array(12)

  /** Fixed nodes hold all six freedoms at zero. */
  constructor(readonly pos: Float64Array, readonly fixed: boolean[]) {
    const nodes = fixed.length
    this.row = new Int32Array(nodes)
    let free = 0
    for (let i = 0; i < nodes; i++) this.row[i] = fixed[i] ? -1 : 6 * free++
    this.n = 6 * free
    this.u = new Float64Array(6 * nodes)
    this.v = new Float64Array(6 * nodes)
    this.acc = new Float64Array(6 * nodes)
    this.mass = new Float64Array(6 * nodes)
    this.rhs = new Float64Array(this.n)
    this.tmp = new Float64Array(6 * nodes)
  }

  addElement(a: number, b: number, E: number, G: number, s: Section, axialOnly = false, towards?: [number, number, number], simple = false): number {
    const p = this.pos
    const d = [p[3 * b] - p[3 * a], p[3 * b + 1] - p[3 * a + 1], p[3 * b + 2] - p[3 * a + 2]]
    const L = Math.hypot(d[0], d[1], d[2])
    const x = d.map((c) => c / L)
    // Unless told otherwise, local y is as close to vertical as possible, so beams bend about their strong axis.
    const ref = towards ?? (Math.abs(x[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0])
    let z = [x[1] * ref[2] - x[2] * ref[1], x[2] * ref[0] - x[0] * ref[2], x[0] * ref[1] - x[1] * ref[0]]
    const zl = Math.hypot(z[0], z[1], z[2])
    z = z.map((c) => c / zl)
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
    const R = [...x, ...y, ...z]

    const k = new Float64Array(144)
    const set = (i: number, j: number, val: number) => {
      k[12 * i + j] = val
      k[12 * j + i] = val
    }
    const ea = (E * s.A) / L
    set(0, 0, ea), set(6, 6, ea), set(0, 6, -ea)
    if (!axialOnly) {
      const gj = (G * s.J) / L
      set(3, 3, gj), set(9, 9, gj), set(3, 9, -gj)
      const bend = (EI: number, t: number, r: number, sign: number) => {
        const a12 = (12 * EI) / L ** 3
        const a6 = (sign * 6 * EI) / L ** 2
        set(t, t, a12), set(t + 6, t + 6, a12), set(t, t + 6, -a12)
        set(t, r, a6), set(t, r + 6, a6), set(t + 6, r, -a6), set(t + 6, r + 6, -a6)
        set(r, r, (4 * EI) / L), set(r + 6, r + 6, (4 * EI) / L), set(r, r + 6, (2 * EI) / L)
      }
      bend(E * s.Iz, 1, 5, 1)
      bend(E * s.Iy, 2, 4, -1)
    }
    // kT = k·T and kG = Tᵀ·k·T, where T repeats R on its diagonal.
    const kT = new Float64Array(144)
    const kG = new Float64Array(144)
    for (let i = 0; i < 12; i++)
      for (let bj = 0; bj < 4; bj++)
        for (let j = 0; j < 3; j++) {
          let sum = 0
          for (let m = 0; m < 3; m++) sum += k[12 * i + 3 * bj + m] * R[3 * m + j]
          kT[12 * i + 3 * bj + j] = sum
        }
    for (let bi = 0; bi < 4; bi++)
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 12; j++) {
          let sum = 0
          for (let m = 0; m < 3; m++) sum += R[3 * m + i] * kT[12 * (3 * bi + m) + j]
          kG[12 * (3 * bi + i) + j] = sum
        }
    const down: [number, number, number] = axialOnly && !simple ? [0, 0, 0] : [-x[1], -y[1], -z[1]]
    return this.elements.push({ a, b, L, simple, alive: true, scale: 1, w: 0, down, kG, kT, R }) - 1
  }

  /** Lay out the matrix envelope. Call once, after adding every element. */
  finalize(): void {
    const first = (this.first = new Int32Array(this.n))
    for (let i = 0; i < this.n; i++) first[i] = i - (i % 6)
    for (const e of this.elements) {
      const ra = this.row[e.a]
      const rb = this.row[e.b]
      if (ra < 0 || rb < 0) continue
      const lo = Math.min(ra, rb)
      const hi = Math.max(ra, rb)
      for (let i = 0; i < 6; i++) first[hi + i] = Math.min(first[hi + i], lo)
    }
    this.ptr = new Int32Array(this.n)
    let size = 0
    for (let i = 0; i < this.n; i++) {
      this.ptr[i] = size - first[i]
      size += i - first[i] + 1
    }
    this.K = new Float64Array(size)
    this.L = new Float64Array(size)
    this.eff = new Int32Array(this.n)
    for (const e of this.elements) if (e.alive) this.stamp(e, e.scale)
    this.dirty = 0
  }

  private stamp(e: FrameElement, s: number): void {
    const rows = [this.row[e.a], this.row[e.b]]
    for (let bi = 0; bi < 2; bi++) {
      if (rows[bi] < 0) continue
      this.dirty = Math.min(this.dirty, rows[bi])
      for (let bj = 0; bj < 2; bj++) {
        if (rows[bj] < 0) continue
        for (let i = 0; i < 6; i++) {
          const r = rows[bi] + i
          for (let j = 0; j < 6; j++) {
            const c = rows[bj] + j
            if (c <= r) this.K[this.ptr[r] + c] += s * e.kG[12 * (6 * bi + i) + 6 * bj + j]
          }
        }
      }
    }
  }

  removeElement(i: number): void {
    const e = this.elements[i]
    if (!e.alive) return
    this.stamp(e, -e.scale)
    e.alive = false
    e.w = 0
  }

  setScale(i: number, s: number): void {
    const e = this.elements[i]
    if (!e.alive) return
    this.stamp(e, s - e.scale)
    e.scale = s
  }

  /** Set the lumped mass of a node. Rotary inertia is small but keeps the matrix well posed. */
  setMass(node: number, m: number): void {
    const o = 6 * node
    if (this.mass[o] === m) return
    for (let i = 0; i < 3; i++) {
      this.mass[o + i] = m
      this.mass[o + 3 + i] = m * 0.3
    }
    if (this.row[node] >= 0) this.dirty = Math.min(this.dirty, this.row[node])
  }

  /** Stop tracking a node that is no longer attached to anything. */
  killNode(node: number): void {
    this.setMass(node, 0)
    for (let i = 6 * node; i < 6 * node + 6; i++) this.u[i] = this.v[i] = this.acc[i] = 0
  }

  private factor(kS: number, mS: number): void {
    if (kS !== this.kS || mS !== this.mS) {
      this.kS = kS
      this.mS = mS
      this.dirty = 0
    }
    const { first, ptr, K, L, eff, n } = this
    if (this.dirty >= n) return
    const diagMass = new Float64Array(n)
    for (let node = 0; node < this.row.length; node++)
      if (this.row[node] >= 0)
        for (let i = 0; i < 6; i++) diagMass[this.row[node] + i] = mS * this.mass[6 * node + i]

    for (let i = this.dirty; i < n; i++) {
      const pi = ptr[i]
      let f = first[i]
      // Skip leading entries that cancelled to (nearly) zero when members were removed.
      while (f < i && Math.abs(K[pi + f]) < 1e-3) f++
      eff[i] = f
      for (let j = f; j < i; j++) {
        const pj = ptr[j]
        let sum = kS * K[pi + j]
        for (let k = Math.max(f, eff[j]); k < j; k++) sum -= L[pi + k] * L[pj + k]
        L[pi + j] = sum / L[pj + j]
      }
      let d = kS * K[pi + i] + diagMass[i]
      const scale = Math.abs(d)
      for (let k = f; k < i; k++) d -= L[pi + k] * L[pi + k]
      // A freedom with no stiffness or mass is held in place.
      L[pi + i] = d > 1e-12 * scale && d > 1e-3 ? Math.sqrt(d) : 1e12
    }
    this.dirty = n
  }

  private solve(x: Float64Array): void {
    const { ptr, L, eff, n } = this
    for (let i = 0; i < n; i++) {
      const p = ptr[i]
      let s = x[i]
      for (let k = eff[i]; k < i; k++) s -= L[p + k] * x[k]
      x[i] = s / L[p + i]
    }
    for (let i = n - 1; i >= 0; i--) {
      const p = ptr[i]
      const xi = (x[i] /= L[p + i])
      if (xi !== 0) for (let k = eff[i]; k < i; k++) x[k] -= L[p + k] * xi
    }
  }

  /** Add the end reactions of each member's uniform load to a nodal force vector. */
  addMemberLoads(F: Float64Array): void {
    for (const e of this.elements) {
      if (!e.alive || e.w === 0) continue
      const half = (e.w * e.L) / 2
      F[6 * e.a + 1] -= half
      F[6 * e.b + 1] -= half
      if (e.simple) continue
      const m = (e.w * e.L * e.L) / 12
      const my = -m * e.down[2]
      const mz = m * e.down[1]
      for (let i = 0; i < 3; i++) {
        const g = my * e.R[3 + i] + mz * e.R[6 + i]
        F[6 * e.a + 3 + i] += g
        F[6 * e.b + 3 + i] -= g
      }
    }
  }

  /** Settle under a constant load: K·u = F. */
  solveStatic(F: Float64Array): void {
    this.factor(1, 0)
    this.gather(F)
    this.solve(this.rhs)
    this.scatter(this.u)
    this.v.fill(0)
    this.acc.fill(0)
  }

  private gather(src: Float64Array): void {
    for (let nd = 0; nd < this.row.length; nd++)
      if (this.row[nd] >= 0) for (let i = 0; i < 6; i++) this.rhs[this.row[nd] + i] = src[6 * nd + i]
  }

  private scatter(dst: Float64Array): void {
    for (let nd = 0; nd < this.row.length; nd++)
      if (this.row[nd] >= 0) for (let i = 0; i < 6; i++) dst[6 * nd + i] = this.rhs[this.row[nd] + i]
  }

  /** Advance M·a + C·v + K·u = F by dt, with Rayleigh damping C = alpha·M + eta·K. F is overwritten. */
  step(F: Float64Array, dt: number, alpha: number, eta: number): void {
    const { u, v, acc, mass, tmp } = this
    const a0 = 1 / (BETA * dt * dt)
    const a1 = GAMMA / (BETA * dt)
    const a2 = 1 / (BETA * dt)
    const a3 = 1 / (2 * BETA) - 1
    const a4 = GAMMA / BETA - 1
    const a5 = dt * (GAMMA / (2 * BETA) - 1)
    this.factor(1 + a1 * eta, a0 + a1 * alpha)

    for (let i = 0; i < u.length; i++) {
      const c = a1 * u[i] + a4 * v[i] + a5 * acc[i]
      tmp[i] = eta * c
      F[i] += mass[i] * (a0 * u[i] + a2 * v[i] + a3 * acc[i] + alpha * c)
    }
    for (const e of this.elements) {
      if (!e.alive) continue
      const oa = 6 * e.a
      const ob = 6 * e.b
      const ue = this.ue
      for (let i = 0; i < 6; i++) {
        ue[i] = tmp[oa + i]
        ue[6 + i] = tmp[ob + i]
      }
      for (let i = 0; i < 12; i++) {
        let s = 0
        for (let j = 0; j < 12; j++) s += e.kG[12 * i + j] * ue[j]
        F[i < 6 ? oa + i : ob + i - 6] += s * e.scale
      }
    }
    this.gather(F)
    this.solve(this.rhs)
    this.scatter(tmp)
    for (let nd = 0; nd < this.row.length; nd++) {
      if (this.row[nd] < 0) continue
      for (let i = 6 * nd; i < 6 * nd + 6; i++) {
        const an = a0 * (tmp[i] - u[i]) - a2 * v[i] - a3 * acc[i]
        v[i] += dt * ((1 - GAMMA) * acc[i] + GAMMA * an)
        acc[i] = an
        u[i] = tmp[i]
      }
    }
  }

  /** Internal forces of a member, taking the worst of both ends and midspan. */
  forces(i: number, out: MemberForces): void {
    const e = this.elements[i]
    const { ue, fe, u } = this
    for (let k = 0; k < 6; k++) {
      ue[k] = u[6 * e.a + k]
      ue[6 + k] = u[6 * e.b + k]
    }
    for (let r = 0; r < 12; r++) {
      let s = 0
      for (let j = 0; j < 12; j++) s += e.kT[12 * r + j] * ue[j]
      fe[r] = s * e.scale
    }
    const qy = e.w * e.down[1]
    const qz = e.w * e.down[2]
    const L = e.L
    if (e.simple) {
      out.N = (fe[6] - fe[0]) / 2
      out.Mz = Math.abs((qy * L * L) / 8)
      out.My = Math.abs((qz * L * L) / 8)
      out.V = (e.w * L) / 2
      return
    }
    if (e.w !== 0) {
      const qx = e.w * e.down[0]
      fe[0] -= (qx * L) / 2, fe[6] -= (qx * L) / 2
      fe[1] -= (qy * L) / 2, fe[7] -= (qy * L) / 2
      fe[2] -= (qz * L) / 2, fe[8] -= (qz * L) / 2
      fe[5] -= (qy * L * L) / 12, fe[11] += (qy * L * L) / 12
      fe[4] += (qz * L * L) / 12, fe[10] -= (qz * L * L) / 12
    }
    const midZ = -fe[5] + (fe[1] * L) / 2 + (qy * L * L) / 8
    const midY = fe[4] + (fe[2] * L) / 2 + (qz * L * L) / 8
    out.N = (fe[6] - fe[0]) / 2
    out.Mz = Math.max(Math.abs(fe[5]), Math.abs(fe[11]), Math.abs(midZ))
    out.My = Math.max(Math.abs(fe[4]), Math.abs(fe[10]), Math.abs(midY))
    out.V = Math.max(Math.hypot(fe[1], fe[2]), Math.hypot(fe[7], fe[8]))
  }
}
