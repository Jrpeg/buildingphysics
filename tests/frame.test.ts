import { describe, expect, it } from 'vitest'
import { FrameSolver, type MemberForces } from '../src/sim/frame'
import { bucklingStress } from '../src/sim/capacity'
import { lookup, MATERIALS } from '../src/sim/materials'

const E = 200e9
const G = 77e9
const S = { A: 0.01, Iy: 2e-5, Iz: 3e-4, J: 1e-6 }
const f: MemberForces = { N: 0, My: 0, Mz: 0, V: 0 }

/** A straight run of elements from the origin, with one or both ends fixed. */
function run(dir: number[], L: number, n: number, fixedEnds: 1 | 2) {
  const pos = new Float64Array(3 * (n + 1))
  for (let i = 0; i <= n; i++) for (let c = 0; c < 3; c++) pos[3 * i + c] = (dir[c] * L * i) / n
  const fixed = Array.from({ length: n + 1 }, (_, i) => i === 0 || (fixedEnds === 2 && i === n))
  const s = new FrameSolver(pos, fixed)
  for (let i = 0; i < n; i++) s.addElement(i, i + 1, E, G, S)
  s.finalize()
  return s
}

const near = (got: number, want: number, tol = 1e-6) => expect(Math.abs(got / want - 1)).toBeLessThan(tol)

describe('frame solver against textbook results', () => {
  it('cantilever tip load: PL³/3EI and PL', () => {
    const s = run([1, 0, 0], 4, 4, 1)
    const F = new Float64Array(30)
    F[6 * 4 + 1] = -1e4
    s.solveStatic(F)
    near(s.u[6 * 4 + 1], (-1e4 * 64) / (3 * E * S.Iz))
    s.forces(0, f)
    near(f.Mz, 4e4)
  })

  it('a beam along z pushed sideways bends about its weak axis', () => {
    const s = run([0, 0, 1], 3, 3, 1)
    const F = new Float64Array(24)
    F[6 * 3] = 1e3
    s.solveStatic(F)
    near(s.u[6 * 3], (1e3 * 27) / (3 * E * S.Iy))
  })

  it('fixed-ended beam under uniform load: wL²/12 at the ends, wL⁴/384EI at midspan', () => {
    for (const dir of [[1, 0, 0], [0, 0, 1]]) {
      const s = run(dir, 6, 2, 2)
      for (const e of s.elements) e.w = 2e4
      const F = new Float64Array(18)
      s.addMemberLoads(F)
      s.solveStatic(F)
      near(s.u[7], (-2e4 * 6 ** 4) / (384 * E * S.Iz))
      s.forces(0, f)
      near(f.Mz, (2e4 * 36) / 12)
    }
  })

  it('column shortens by PL/EA and reports compression', () => {
    const s = run([0, 1, 0], 3.6, 3, 1)
    const F = new Float64Array(24)
    F[6 * 3 + 1] = -1e6
    s.solveStatic(F)
    near(s.u[6 * 3 + 1], (-1e6 * 3.6) / (E * S.A))
    s.forces(1, f)
    near(f.N, -1e6)
  })

  it('a suddenly applied load swings to about twice its static deflection', () => {
    const s = run([1, 0, 0], 4, 1, 1)
    s.setMass(1, 2000)
    const k = (3 * E * S.Iz) / 64
    let peak = 0
    for (let i = 0; i < 800; i++) {
      const F = new Float64Array(12)
      F[7] = -1e4
      s.step(F, 1 / 4000, 0, 0)
      peak = Math.min(peak, s.u[7])
    }
    expect(peak / (-1e4 / k)).toBeGreaterThan(1.85)
    expect(peak / (-1e4 / k)).toBeLessThan(2.1)
  })

  it('re-solving after removing a member matches a fresh solve', () => {
    const make = (skip: boolean) => {
      const pos = new Float64Array([0, 3, 0, 4, 3, 0, 8, 3, 0, 0, 0, 0, 4, 0, 0, 8, 0, 0])
      const s = new FrameSolver(pos, [false, false, false, true, true, true])
      const ends = [[0, 1], [1, 2], [3, 0], [4, 1], [5, 2]]
      ends.forEach(([a, b], i) => skip && i === 3 ? 0 : s.addElement(a, b, E, G, S))
      s.finalize()
      return s
    }
    const F = new Float64Array(36)
    F[7] = -5e4
    const a = make(false)
    a.solveStatic(F)
    a.removeElement(3)
    a.solveStatic(F)
    const b = make(true)
    b.solveStatic(F)
    for (let i = 0; i < 18; i++) expect(Math.abs(a.u[i] - b.u[i])).toBeLessThan(1e-12)
  })
})

describe('member capacity', () => {
  it('slender columns approach 0.877 of the Euler load; stocky ones approach yield', () => {
    near(bucklingStress(20, 0.1, 355e6, E), (0.877 * Math.PI ** 2 * E) / 200 ** 2)
    expect(bucklingStress(0.5, 0.1, 355e6, E) / 355e6).toBeGreaterThan(0.98)
  })
  it('steel at 600 °C keeps about 47% of its strength', () => expect(lookup(MATERIALS.steel.hotStrength, 600)).toBeCloseTo(0.47))
})
