import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PatternLifecycle } from '../lifecycle.js'
import type { HubConfig } from '../../config/config.js'
import type { PatternContent } from '../../shared/pattern-types.js'
import { hashContent } from '../../crypto/hash.js'

const hubConfig: HubConfig = {
  pgUrl: 'postgresql://localhost:5432/test',
  minVotesForValidation: 3,
  voteThreshold: 0.6,
  proposalTtlMs: 86400000,
  merkleIntervalMs: 300000,
  gcIntervalMs: 3600000,
}

const testContent: PatternContent = {
  context: { time: 'morning', activity: 'coding' },
  action: { type: 'workflow', description: 'split screen' },
  outcome: { metric: 'focus', change: '+20min', confidence: 0.8 },
}

function makeMockStore() {
  return {
    init: vi.fn(),
    insert: vi.fn(),
    get: vi.fn(),
    getByHash: vi.fn().mockResolvedValue(null),
    listByStatus: vi.fn().mockResolvedValue([]),
    getValidatedHashes: vi.fn().mockResolvedValue([]),
    updateStatus: vi.fn(),
    recordVote: vi.fn().mockResolvedValue({ votesFor: 0, votesAgainst: 0 }),
    getExpiredProposals: vi.fn().mockResolvedValue([]),
    close: vi.fn(),
  } as any
}

describe('PatternLifecycle', () => {
  let lifecycle: PatternLifecycle
  let store: ReturnType<typeof makeMockStore>

  beforeEach(() => {
    store = makeMockStore()
    lifecycle = new PatternLifecycle(store, hubConfig)
  })

  // ── Proposals ───────────────────────────────────────────────
  it('creates a new proposal', async () => {
    const result = await lifecycle.handleProposal(testContent, 'developer', 'node_1', 0.8, 5)
    expect(result.duplicate).toBe(false)
    expect(result.patternId).toBeTruthy()
    expect(result.contentHash).toBe(hashContent(testContent))
    expect(store.insert).toHaveBeenCalledTimes(1)
  })

  it('detects duplicate proposal', async () => {
    store.getByHash.mockResolvedValue({ id: 'existing_id' })
    const result = await lifecycle.handleProposal(testContent, 'developer', 'node_1', 0.8, 5)
    expect(result.duplicate).toBe(true)
    expect(result.patternId).toBe('existing_id')
    expect(store.insert).not.toHaveBeenCalled()
  })

  // ── Votes ─────────────────────────────────────────────────
  it('records a vote without promotion (below threshold)', async () => {
    store.recordVote.mockResolvedValue({ votesFor: 1, votesAgainst: 0 })
    const result = await lifecycle.handleVote('pat_001', 'node_1', 'for', 3)
    expect(result.votesFor).toBe(1)
    expect(result.promoted).toBe(false)
    expect(result.rejected).toBe(false)
    expect(store.updateStatus).not.toHaveBeenCalled()
  })

  it('promotes pattern when votes meet threshold', async () => {
    store.recordVote.mockResolvedValue({ votesFor: 3, votesAgainst: 0 })
    const result = await lifecycle.handleVote('pat_001', 'node_3', 'for', 5)
    expect(result.promoted).toBe(true)
    expect(result.rejected).toBe(false)
    expect(store.updateStatus).toHaveBeenCalledWith('pat_001', 'validated', 3)
  })

  it('rejects pattern when against votes dominate', async () => {
    store.recordVote.mockResolvedValue({ votesFor: 0, votesAgainst: 3 })
    const result = await lifecycle.handleVote('pat_001', 'node_3', 'against', 5)
    expect(result.rejected).toBe(true)
    expect(result.promoted).toBe(false)
    expect(store.updateStatus).toHaveBeenCalledWith('pat_001', 'rejected')
  })

  it('mixed votes: 2 for 1 against promotes (0.67 >= 0.6)', async () => {
    store.recordVote.mockResolvedValue({ votesFor: 2, votesAgainst: 1 })
    const result = await lifecycle.handleVote('pat_001', 'node_3', 'for', 5)
    expect(result.promoted).toBe(true)
  })

  it('close split: not enough to promote or reject', async () => {
    // 2 for, 2 against = ratio 0.5, neither >= 0.6 nor < 0.4
    store.recordVote.mockResolvedValue({ votesFor: 2, votesAgainst: 2 })
    const result = await lifecycle.handleVote('pat_001', 'node_4', 'against', 3)
    expect(result.promoted).toBe(false)
    expect(result.rejected).toBe(false)
  })

  // ── Expiry ────────────────────────────────────────────────
  it('expires stale proposals', async () => {
    store.getExpiredProposals.mockResolvedValue([
      { id: 'old_1', status: 'proposed' },
      { id: 'old_2', status: 'proposed' },
    ])
    const expired = await lifecycle.expireStale()
    expect(expired).toEqual(['old_1', 'old_2'])
    expect(store.updateStatus).toHaveBeenCalledTimes(2)
  })

  it('returns empty when no stale proposals', async () => {
    const expired = await lifecycle.expireStale()
    expect(expired).toEqual([])
  })

  // ── Merkle ────────────────────────────────────────────────
  it('computes merkle root from validated hashes', async () => {
    store.getValidatedHashes.mockResolvedValue(['hash_a', 'hash_b', 'hash_c'])
    const { root, count } = await lifecycle.computeMerkleRoot()
    expect(root).toBeTruthy()
    expect(count).toBe(3)
  })

  it('returns empty merkle root when no validated patterns', async () => {
    const { root, count } = await lifecycle.computeMerkleRoot()
    expect(root).toBe('')
    expect(count).toBe(0)
  })
})
