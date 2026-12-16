/** How much a member can carry, and how it fails. */
import type { Member } from './building'
import type { MemberForces } from './frame'
import { lookup } from './materials'

export type FailureMode = 'Buckled' | 'Crushed' | 'Bent past limit' | 'Cracked in bending' | 'Pulled apart' | 'Sheared'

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

/** `k` scales strength. */
export function checkMember(m: Member, f: MemberForces, Le: number, k: number, T: number, out: Check): void {
  const mat = m.mat
  const s = k * lookup(mat.hotStrength, T)
  const E = mat.E * lookup(mat.hotStiffness, T)
  const squash = mat.fc * s
  const buckle = bucklingStress(Le, m.r, squash, E)
  const duct = m.kind === 'brace' ? 1 : mat.ductility[m.kind]
  // Bending as a stress: the larger of nothing (braces are pinned) or both directions added.
  const bend = m.kind === 'brace' ? 0 : (f.My / m.Zy + f.Mz / m.Zz) / duct
  const axial = Math.abs(f.N) / m.A
  const p = axial / (f.N > 0 ? mat.ft * s : buckle)

  let util: number
  let mode: FailureMode
  if (mat.brittle) {
    // The load above holds a brittle column together: cracks open only once
    // bending overcomes it. The squeezed side must also not crush.
    const open = (bend - (f.N < 0 ? axial : 0)) / (mat.fb * s) + (f.N > 0 ? p : 0)
    const crush = f.N < 0 ? p + bend / squash : bend / squash
    util = Math.max(open, crush)
    mode = open > crush ? (f.N > 0 && p > open / 2 ? 'Pulled apart' : 'Cracked in bending') : squash > 1.25 * buckle ? 'Buckled' : 'Crushed'
  } else {
    // Combined axial load and bending (AISC 360, H1-1).
    const b = bend / (mat.fb * s)
    util = p >= 0.2 ? p + (8 / 9) * b : p / 2 + b
    mode = b > p ? 'Bent past limit' : f.N > 0 ? 'Pulled apart' : squash > 1.25 * buckle ? 'Buckled' : 'Crushed'
  }
  // Being squeezed helps joints and cracks grip.
  const grip = mat.metal || f.N > 0 ? 0 : 0.4 * Math.min(axial, 0.3 * squash)
  const shear = f.V / ((mat.fv * s + grip) * m.A)
  out.util = Math.max(util, shear)
  out.mode = shear > util ? 'Sheared' : mode
}

/** Energy to break a member, in joules. */
export function breakEnergy(m: Member, k: number): number {
  return m.mat.toughness * m.A * m.L * k * (m.kind === 'brace' ? 0.15 : 1)
}

/** Largest force a member can pass on before it gives way, in newtons. */
export function breakForce(m: Member, k: number): number {
  const { fc, fb } = m.mat
  return k * (m.kind === 'column' ? fc * m.A : m.kind === 'beam' ? (8 * fb * m.Zz) / m.L : 0.2 * Math.min(fc, m.mat.ft) * m.A)
}
