// ── Category & shared enums (mirrors pattern-types.ts — independent for SDK consumers) ──

export type PatternCategory =
  | 'productivity'
  | 'developer'
  | 'trading'
  | 'automation'
  | 'tools'

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night'

export type ActionType = 'workflow' | 'tool' | 'command' | 'config' | 'habit'

// ── Observation (mirrors miner-types.ts — SDK's own copy) ──

export interface Observation {
  timestamp: string          // ISO 8601
  category: PatternCategory
  context: {
    time: TimeOfDay
    activity: string
    state?: string
  }
  action: {
    type: ActionType
    description: string
    params?: Record<string, unknown>
  }
  outcome: {
    metric: string
    change: string
  }
}

// ── Collector interfaces ──

/** Function that receives observations from a collector */
export type ObservationSink = (observation: Observation) => void

export interface CollectorMetadata {
  id: string
  name: string
  version: string
  description: string
  category: PatternCategory
}

export interface CollectorConfig {
  /** Collection interval in milliseconds */
  intervalMs: number
  /** Whether the collector is enabled */
  enabled: boolean
  /** Collector-specific options */
  options?: Record<string, unknown>
}

export const DEFAULT_COLLECTOR_CONFIG: CollectorConfig = {
  intervalMs: 5 * 60 * 1000, // 5 minutes
  enabled: true,
}

export interface ICollector {
  readonly metadata: CollectorMetadata
  readonly config: CollectorConfig

  /** Check if prerequisites are met (e.g. git installed) */
  checkPrerequisites(): Promise<boolean>

  /** Initialize the collector */
  init(): Promise<void>

  /** Start collecting, sending observations to the sink */
  start(sink: ObservationSink): Promise<void>

  /** Stop collecting */
  stop(): Promise<void>
}
