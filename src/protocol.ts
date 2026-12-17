import type { HazardInstance } from './hazards'
import type { BuildingSpec } from './sim/building'
import type { Effect, LogEntry, PropView, Stats } from './sim/simulation'

export type ToWorker =
  | { type: 'build'; id: number; spec: BuildingSpec; hazards: HazardInstance[]; run: boolean }
  | { type: 'add'; hazard: HazardInstance }
  | { type: 'run'; run: boolean }
  | { type: 'speed'; speed: number }
  | { type: 'exaggerate'; value: number }

export interface FrameMessage {
  /** Matches the build this frame belongs to, so stale frames can be dropped. */
  id: number
  poses: Float32Array
  state: Uint8Array
  util: Float32Array
  props: PropView[]
  stats: Stats
  effects: Effect[]
  /** Failures since the previous frame. */
  log: LogEntry[]
  /** Simulated seconds per real second. */
  rate: number
}
