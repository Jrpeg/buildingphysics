import type { Simulation } from '../sim/simulation'

export type Vec3 = [number, number, number]

export interface ParamDef {
  key: string
  label: string
  min: number
  max: number
  step: number
  value: number
  unit: string
}

export interface HazardTarget {
  /** Index of the clicked part. */
  part: number
  point: Vec3
  /** Where the camera was, so things can be thrown from there. */
  from: Vec3
}

export interface HazardInstance {
  type: string
  params: Record<string, number>
  target?: HazardTarget
  /** Simulation time at which it goes live; the start if omitted. */
  at?: number
}

/**
 * A way to damage the building. To add one, write a module exporting a HazardDef
 * and list it in hazards/index.ts; the controls are generated from `params`.
 */
export interface HazardDef {
  type: string
  icon: string
  label: string
  blurb: string
  /** 'part' needs a click on the building; 'none' acts on the whole structure. */
  placement: 'part' | 'none'
  /** Comes from outside, so it can be aimed at glass. */
  outside?: boolean
  params: ParamDef[]
  /** Runs once, when the hazard goes live. */
  start?(sim: Simulation, h: HazardInstance): void
  /** Runs every step. t is seconds since this hazard went live. */
  step?(sim: Simulation, h: HazardInstance, t: number, dt: number): void
}
