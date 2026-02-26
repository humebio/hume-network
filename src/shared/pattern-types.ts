// ── Pattern categories ──────────────────────────────────────────
export type PatternCategory =
  | 'productivity'
  | 'developer'
  | 'trading'
  | 'automation'
  | 'tools'

export const PATTERN_CATEGORIES: readonly PatternCategory[] = [
  'productivity',
  'developer',
  'trading',
  'automation',
  'tools',
] as const

// ── Pattern content (context → action → outcome) ───────────────
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night'

export interface PatternContext {
  time: TimeOfDay
  activity: string
  state?: string
}

export type ActionType = 'workflow' | 'tool' | 'command' | 'config' | 'habit'

export interface PatternAction {
  type: ActionType
  description: string
  params?: Record<string, unknown>
}

export interface PatternOutcome {
  metric: string
  change: string
  confidence: number // 0.0 – 1.0
}

export interface PatternContent {
  context: PatternContext
  action: PatternAction
  outcome: PatternOutcome
}

// ── Pattern lifecycle ───────────────────────────────────────────
export type PatternStatus =
  | 'proposed'   // submitted by a node, awaiting votes
  | 'validating' // has votes, under evaluation
  | 'validated'  // accepted by the network
  | 'rejected'   // failed validation
  | 'expired'    // timed out without enough votes

export interface Pattern {
  id: string
  content: PatternContent
  category: PatternCategory
  contentHash: string           // SHA-256 of canonical content
  status: PatternStatus
  weight: number                // 0 = new, increases with validation
  proposerNodeId: string
  localConfidence: number       // proposer's local confidence
  localObservations: number     // how many times proposer observed
  votesFor: number
  votesAgainst: number
  createdAt: string             // ISO 8601
  updatedAt: string
}
