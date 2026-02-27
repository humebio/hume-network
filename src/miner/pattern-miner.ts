import { EventEmitter } from 'node:events'
import { hashContent } from '../crypto/hash.js'
import type { PatternContent } from '../shared/pattern-types.js'
import type { Observation, MinedPattern, MinerConfig } from './miner-types.js'
import { DEFAULT_MINER_CONFIG } from './miner-types.js'

export interface PatternMinerEvents {
  /** Fired when a new unique pattern is first observed */
  'pattern:new': [pattern: MinedPattern]
  /** Fired when an existing pattern gets another observation */
  'pattern:updated': [pattern: MinedPattern]
  /** Fired when a pattern crosses the proposal threshold */
  'pattern:ready': [pattern: MinedPattern]
}

export class PatternMiner extends EventEmitter<PatternMinerEvents> {
  private readonly config: MinerConfig
  private readonly patterns: Map<string, MinedPattern> = new Map()

  constructor(config?: Partial<MinerConfig>) {
    super()
    this.config = { ...DEFAULT_MINER_CONFIG, ...config }
  }

  /** Ingest a raw observation and extract/update a pattern */
  ingest(observation: Observation): MinedPattern {
    const content: PatternContent = {
      context: observation.context,
      action: observation.action,
      outcome: {
        ...observation.outcome,
        confidence: 0, // will be computed below
      },
    }

    const contentHash = hashContent(content)
    const existing = this.patterns.get(contentHash)

    if (existing) {
      existing.observations++
      existing.confidence = this.computeConfidence(existing.observations)
      existing.content.outcome.confidence = existing.confidence
      existing.lastSeen = observation.timestamp

      this.emit('pattern:updated', existing)

      if (this.isReady(existing) && !existing.proposed) {
        this.emit('pattern:ready', existing)
      }

      return existing
    }

    const pattern: MinedPattern = {
      contentHash,
      content,
      category: observation.category,
      observations: 1,
      confidence: this.computeConfidence(1),
      firstSeen: observation.timestamp,
      lastSeen: observation.timestamp,
      proposed: false,
    }
    pattern.content.outcome.confidence = pattern.confidence

    this.patterns.set(contentHash, pattern)
    this.emit('pattern:new', pattern)

    return pattern
  }

  /** Mark a pattern as proposed so it won't trigger 'pattern:ready' again */
  markProposed(contentHash: string): void {
    const pattern = this.patterns.get(contentHash)
    if (pattern) pattern.proposed = true
  }

  /** Get all mined patterns */
  getPatterns(): MinedPattern[] {
    return [...this.patterns.values()]
  }

  /** Get patterns that are ready to propose */
  getReadyPatterns(): MinedPattern[] {
    return this.getPatterns().filter((p) => this.isReady(p) && !p.proposed)
  }

  /** Get a specific pattern by content hash */
  getPattern(contentHash: string): MinedPattern | undefined {
    return this.patterns.get(contentHash)
  }

  /** Total number of unique patterns mined */
  get size(): number {
    return this.patterns.size
  }

  /** Confidence grows logarithmically with observations, capped at 1.0 */
  private computeConfidence(observations: number): number {
    const ratio = Math.min(observations / this.config.maxObservations, 1)
    return Math.min(Math.log1p(ratio * (Math.E - 1)), 1)
  }

  /** Check if a pattern meets proposal thresholds */
  private isReady(pattern: MinedPattern): boolean {
    return (
      pattern.observations >= this.config.minObservations &&
      pattern.confidence >= this.config.minConfidence
    )
  }
}
