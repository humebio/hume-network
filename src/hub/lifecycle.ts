import { randomUUID } from 'node:crypto'
import { hashContent } from '../crypto/hash.js'
import { computeMerkleRoot } from '../crypto/merkle.js'
import type { PatternStore } from './pg-store.js'
import type { HubConfig } from '../config/config.js'
import type { Pattern, PatternContent, PatternCategory } from '../shared/pattern-types.js'
import type { ReputationStore } from './reputation-store.js'
import { REPUTATION_DELTAS, DEFAULT_SCORE } from './reputation-store.js'
import type { ActiveNodeTracker } from './active-node-tracker.js'

export interface ProposalResult {
  patternId: string
  contentHash: string
  duplicate: boolean
}

export interface VoteResult {
  patternId: string
  votesFor: number
  votesAgainst: number
  promoted: boolean
  rejected: boolean
}

export class PatternLifecycle {
  private readonly store: PatternStore
  private readonly config: HubConfig
  private readonly reputationStore?: ReputationStore
  private nodeTracker?: ActiveNodeTracker

  constructor(store: PatternStore, config: HubConfig, reputationStore?: ReputationStore) {
    this.store = store
    this.config = config
    this.reputationStore = reputationStore
  }

  /** Attach an active node tracker for dynamic vote thresholds */
  setNodeTracker(tracker: ActiveNodeTracker): void {
    this.nodeTracker = tracker
  }

  /**
   * Effective min votes: min(configured, activeNodeCount).
   * Falls back to configured value if no tracker or no active nodes.
   * Always returns at least 1.
   */
  getEffectiveMinVotes(): number {
    if (!this.nodeTracker) return this.config.minVotesForValidation
    const active = this.nodeTracker.getActiveCount()
    if (active === 0) return this.config.minVotesForValidation
    return Math.max(1, Math.min(this.config.minVotesForValidation, active))
  }

  /** Handle a new pattern proposal from a node */
  async handleProposal(
    content: PatternContent,
    category: PatternCategory,
    proposerNodeId: string,
    localConfidence: number,
    localObservations: number,
  ): Promise<ProposalResult> {
    const contentHash = hashContent(content)

    // Check for duplicate
    const existing = await this.store.getByHash(contentHash)
    if (existing) {
      return { patternId: existing.id, contentHash, duplicate: true }
    }

    const pattern: Pattern = {
      id: randomUUID(),
      content,
      category,
      contentHash,
      status: 'proposed',
      weight: 0,
      proposerNodeId,
      localConfidence,
      localObservations,
      votesFor: 0,
      votesAgainst: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    await this.store.insert(pattern)
    return { patternId: pattern.id, contentHash, duplicate: false }
  }

  /** Handle a vote on a pattern, check promotion/rejection */
  async handleVote(
    patternId: string,
    nodeId: string,
    vote: 'for' | 'against' | 'abstain',
    localObservations: number,
  ): Promise<VoteResult> {
    const { votesFor, votesAgainst } = await this.store.recordVote(
      patternId,
      nodeId,
      vote,
      localObservations,
    )

    const totalVotes = votesFor + votesAgainst
    let promoted = false
    let rejected = false

    if (totalVotes >= this.getEffectiveMinVotes()) {
      let ratio: number

      if (this.reputationStore) {
        // Weighted voting: sum scores per side
        const voters = await this.reputationStore.getVotersByPattern(patternId)
        let weightedFor = 0
        let weightedAgainst = 0
        for (const v of voters) {
          if (v.vote === 'abstain') continue
          const score = await this.reputationStore.getScore(v.nodeId)
          if (v.vote === 'for') weightedFor += score
          else weightedAgainst += score
        }
        const weightedTotal = weightedFor + weightedAgainst
        ratio = weightedTotal > 0 ? weightedFor / weightedTotal : 0
      } else {
        ratio = votesFor / totalVotes
      }

      if (ratio >= this.config.voteThreshold) {
        // Promote
        const weight = Math.round(ratio * totalVotes)
        await this.store.updateStatus(patternId, 'validated', weight)
        promoted = true
      } else if (ratio < 1 - this.config.voteThreshold) {
        // Reject
        await this.store.updateStatus(patternId, 'rejected')
        rejected = true
      }
    }

    // Update reputations on final decision
    if ((promoted || rejected) && this.reputationStore) {
      await this.updateReputations(patternId, promoted)
    }

    return { patternId, votesFor, votesAgainst, promoted, rejected }
  }

  /** Adjust proposer + voter reputation after pattern promotion/rejection */
  private async updateReputations(patternId: string, promoted: boolean): Promise<void> {
    if (!this.reputationStore) return

    // Get the pattern to find proposer
    const pattern = await this.store.get(patternId)
    if (!pattern) return

    // Adjust proposer
    const proposerDelta = promoted
      ? REPUTATION_DELTAS.PROPOSE_VALIDATED
      : REPUTATION_DELTAS.PROPOSE_REJECTED
    const proposerReason = promoted ? 'propose_validated' : 'propose_rejected'
    await this.reputationStore.adjustScore(pattern.proposerNodeId, proposerDelta, proposerReason, patternId)

    // Adjust voters
    const voters = await this.reputationStore.getVotersByPattern(patternId)
    const winningSide = promoted ? 'for' : 'against'
    for (const v of voters) {
      if (v.vote === 'abstain') continue
      const correct = v.vote === winningSide
      const delta = correct ? REPUTATION_DELTAS.VOTE_CORRECT : REPUTATION_DELTAS.VOTE_INCORRECT
      const reason = correct ? 'vote_correct' : 'vote_incorrect'
      await this.reputationStore.adjustScore(v.nodeId, delta, reason, patternId)
    }
  }

  /** Expire stale proposals that have been sitting too long */
  async expireStale(): Promise<string[]> {
    const expired = await this.store.getExpiredProposals(this.config.proposalTtlMs)
    const ids: string[] = []
    for (const p of expired) {
      await this.store.updateStatus(p.id, 'expired')
      ids.push(p.id)
    }
    return ids
  }

  /** Expire stale proposals, then purge all expired + rejected rows */
  async purgeExpired(): Promise<{ expired: string[]; purged: number }> {
    const expired = await this.expireStale()
    const purgedExpired = await this.store.deleteByStatus('expired')
    const purgedRejected = await this.store.deleteByStatus('rejected')
    return { expired, purged: purgedExpired + purgedRejected }
  }

  /** Compute merkle root of all validated patterns */
  async computeMerkleRoot(): Promise<{ root: string; count: number }> {
    const hashes = await this.store.getValidatedHashes()
    const root = computeMerkleRoot(hashes)
    return { root, count: hashes.length }
  }
}
