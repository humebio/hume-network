import type { PatternContent, PatternCategory, TimeOfDay, ActionType } from '../shared/pattern-types.js'

/** Raw event observed from user activity */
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

/** A pattern extracted from multiple observations */
export interface MinedPattern {
  contentHash: string
  content: PatternContent
  category: PatternCategory
  observations: number       // how many times observed
  confidence: number         // 0.0 – 1.0, grows with observations
  firstSeen: string          // ISO 8601
  lastSeen: string
  proposed: boolean          // already proposed to network?
}

/** Miner configuration */
export interface MinerConfig {
  /** Min observations before pattern is ready to propose */
  minObservations: number
  /** Min confidence before pattern is ready to propose */
  minConfidence: number
  /** Max observations to cap confidence at 1.0 */
  maxObservations: number
}

export const DEFAULT_MINER_CONFIG: MinerConfig = {
  minObservations: 3,
  minConfidence: 0.5,
  maxObservations: 20,
}
