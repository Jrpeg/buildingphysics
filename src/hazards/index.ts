import type { HazardDef } from './types'
import { cut } from './cut'
import { earthquake } from './earthquake'
import { explosive } from './explosive'
import { fire } from './fire'
import { projectile } from './projectile'
import { trebuchet } from './trebuchet'
import { helicopter, meteor, motorbike, plane, truck } from './vehicles'
import { wind } from './wind'
import { wreckingBall } from './wreckingBall'

export const HAZARDS: HazardDef[] = [cut, explosive, wreckingBall, projectile, trebuchet, truck, motorbike, plane, helicopter, meteor, earthquake, wind, fire]
export const hazardByType = new Map(HAZARDS.map((h) => [h.type, h]))
export * from './types'
