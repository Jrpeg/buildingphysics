/** How much a steel member can carry, and how heat reduces it. */
import { STEEL, type Member } from './building'
import type { MemberForces } from './frame'

/** Expected steel strength runs a little above its specified minimum. */
const OVERSTRENGTH = 1.1
/**
 * The solver is elastic, but steel bends plastically before it snaps. Dividing the
 * elastic moment by these factors allows for that, as progressive-collapse guidelines do.
 */
const DUCTILITY = { column: 1.5, beam: 3, brace: 1 }

export type FailureMode = 'Buckled' | 'Crushed' | 'Bent past limit' | 'Snapped in tension' | 'Sheared'

function lookup(table: [number, number][], T: number): number {
  if (T <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++)
    if (T <= table[i][0]) {
      const [t0, k0] = table[i - 1]
      const [t1, k1] = table[i]
      return k0 + ((k1 - k0) * (T - t0)) / (t1 - t0)
    }
  return table[table.length - 1][1]
}

/** Eurocode 3 reduction factors for hot steel. */
export const heatStrength = (T: number) => lookup([[400, 1], [500, 0.78], [600, 0.47], [700, 0.23], [800, 0.11], [1000, 0.04]], T)
export const heatStiffness = (T: number) => lookup([[100, 1], [500, 0.6], [600, 0.31], [700, 0.13], [800, 0.09], [1000, 0.045]], T)

/** Critical compressive stress for an unbraced length (AISC 360, E3). */
export function bucklingStress(Le: number, r: number, fy: number, E: number): number {
  const fe = (Math.PI ** 2 * E) / (Le / r) ** 2
  return fy / fe <= 2.25 ? 0.658 ** (fy / fe) * fy : 0.877 * fe
}

export interface Check {
  /** Demand over capacity; the member fails above 1. */
  util: number
  mode: FailureMode
}

/** Combined axial load and bending (AISC 360, H1-1), plus shear. `k` scales strength. */
export function checkMember(m: Member, f: MemberForces, Le: number, k: number, T: number, out: Check): void {
  const fy = STEEL.fy * OVERSTRENGTH * k * heatStrength(T)
  const squash = f.N > 0 ? fy : bucklingStress(Le, m.r, fy, STEEL.E * heatStiffness(T))
  const p = Math.abs(f.N) / (m.A * squash)
  const b = m.kind === 'brace' ? 0 : (f.My / m.Zy + f.Mz / m.Zz) / (fy * DUCTILITY[m.kind])
  const shear = f.V / (0.3 * fy * m.A)
  const combined = p >= 0.2 ? p + (8 / 9) * b : p / 2 + b
  out.util = Math.max(combined, shear)
  out.mode = shear > combined ? 'Sheared' : b > p ? 'Bent past limit' : f.N > 0 ? 'Snapped in tension' : squash < 0.8 * fy ? 'Buckled' : 'Crushed'
}

/** Energy to fold a member through plastic hinges, in joules. */
export function breakEnergy(m: Member, k: number): number {
  return (m.kind === 'brace' ? 1e5 : 1.2 * STEEL.fy * m.Zz) * k
}

/** Largest force a member can pass on before it gives way, in newtons. */
export function breakForce(m: Member, k: number): number {
  const F = m.kind === 'column' ? STEEL.fy * m.A : m.kind === 'beam' ? (8 * STEEL.fy * m.Zz) / m.L : 0.2 * STEEL.fy * m.A
  return F * k
}
