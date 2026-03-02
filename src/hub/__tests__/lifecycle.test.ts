import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PatternLifecycle } from '../lifecycle.js'
import { ActiveNodeTracker } from '../active-node-tracker.js'
import type { HubConfig } from '../../config/config.js'
import type { PatternContent } from '../../shared/pattern-types.js'
import { hashContent } from '../../crypto/hash.js'
import { REPUTATION_DELTAS } from '../reputation-store.js'

const hubConfig: HubConfig = {
  pgUrl: 'postgresql://localhost:5432/test',
  minVotesForValidation: 3,
  voteThreshold: 0.6,
  proposalTtlMs: 86400000,
  merkleIntervalMs: 300000,
  gcIntervalMs: 3600000,
  httpPort: 0,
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

  // ── No reputation updates without reputationStore ───────────
  it('no reputation updates when reputationStore absent', async () => {
    store.recordVote.mockResolvedValue({ votesFor: 3, votesAgainst: 0 })
    const result = await lifecycle.handleVote('pat_001', 'node_3', 'for', 5)
    expect(result.promoted).toBe(true)
    // No reputation calls — lifecycle has no reputationStore
    expect(store.updateStatus).toHaveBeenCalledWith('pat_001', 'validated', 3)
  })
})

// ── Reputation-weighted voting ──────────────────────────────────
function makeMockReputationStore(scores: Record<string, number> = {}) {
  return {
    getScore: vi.fn((nodeId: string) => Promise.resolve(scores[nodeId] ?? 1.0)),
    adjustScore: vi.fn().mockResolvedValue(1.0),
    getVotersByPattern: vi.fn().mockResolvedValue([]),
    getHistory: vi.fn().mockResolvedValue([]),
    init: vi.fn(),
    close: vi.fn(),
  } as any
}

describe('PatternLifecycle — Reputation', () => {
  let store: ReturnType<typeof makeMockStore>
  let repStore: ReturnType<typeof makeMockReputationStore>

  beforeEach(() => {
    store = makeMockStore()
  })

  it('weighted voting: high-rep for votes promote despite count tie', async () => {
    // 2 for (score 2.0 each = 4.0) vs 2 against (score 0.5 each = 1.0)
    // weighted ratio = 4.0 / 5.0 = 0.8 >= 0.6 → promote
    repStore = makeMockReputationStore({ n1: 2.0, n2: 2.0, n3: 0.5, n4: 0.5 })
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'for' },
      { nodeId: 'n3', vote: 'against' },
      { nodeId: 'n4', vote: 'against' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 2, votesAgainst: 2 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 3 }, repStore)
    const result = await lifecycle.handleVote('pat_1', 'n4', 'against', 1)

    expect(result.promoted).toBe(true)
    expect(store.updateStatus).toHaveBeenCalled()
  })

  it('weighted voting: low-rep for votes get rejected despite count majority', async () => {
    // 3 for (score 0.2 each = 0.6) vs 1 against (score 3.0 = 3.0)
    // weighted ratio = 0.6 / 3.6 = 0.167 < 0.4 → reject
    repStore = makeMockReputationStore({ n1: 0.2, n2: 0.2, n3: 0.2, n4: 3.0 })
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'for' },
      { nodeId: 'n3', vote: 'for' },
      { nodeId: 'n4', vote: 'against' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 3, votesAgainst: 1 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 3 }, repStore)
    const result = await lifecycle.handleVote('pat_1', 'n4', 'against', 1)

    expect(result.rejected).toBe(true)
    expect(result.promoted).toBe(false)
  })

  it('proposer rewarded on validated pattern (+0.1)', async () => {
    repStore = makeMockReputationStore()
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'for' },
      { nodeId: 'n3', vote: 'for' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 3, votesAgainst: 0 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, hubConfig, repStore)
    await lifecycle.handleVote('pat_1', 'n3', 'for', 1)

    expect(repStore.adjustScore).toHaveBeenCalledWith(
      'proposer_1', REPUTATION_DELTAS.PROPOSE_VALIDATED, 'propose_validated', 'pat_1',
    )
  })

  it('proposer penalized on rejected pattern (-0.2)', async () => {
    repStore = makeMockReputationStore()
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'against' },
      { nodeId: 'n2', vote: 'against' },
      { nodeId: 'n3', vote: 'against' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 0, votesAgainst: 3 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, hubConfig, repStore)
    await lifecycle.handleVote('pat_1', 'n3', 'against', 1)

    expect(repStore.adjustScore).toHaveBeenCalledWith(
      'proposer_1', REPUTATION_DELTAS.PROPOSE_REJECTED, 'propose_rejected', 'pat_1',
    )
  })

  it('correct voters rewarded (+0.05)', async () => {
    repStore = makeMockReputationStore()
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'for' },
      { nodeId: 'n3', vote: 'for' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 3, votesAgainst: 0 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, hubConfig, repStore)
    await lifecycle.handleVote('pat_1', 'n3', 'for', 1)

    // All 3 voters voted 'for' on a promoted pattern → correct
    expect(repStore.adjustScore).toHaveBeenCalledWith(
      'n1', REPUTATION_DELTAS.VOTE_CORRECT, 'vote_correct', 'pat_1',
    )
    expect(repStore.adjustScore).toHaveBeenCalledWith(
      'n2', REPUTATION_DELTAS.VOTE_CORRECT, 'vote_correct', 'pat_1',
    )
    expect(repStore.adjustScore).toHaveBeenCalledWith(
      'n3', REPUTATION_DELTAS.VOTE_CORRECT, 'vote_correct', 'pat_1',
    )
  })

  it('wrong voters penalized (-0.05)', async () => {
    // 1 'for' (score 0.2) vs 3 'against' (score 1.0)
    // weighted: 0.2 / 3.2 = 0.0625 < 0.4 → rejected
    repStore = makeMockReputationStore({ n1: 0.2, n2: 1.0, n3: 1.0, n4: 1.0 })
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'against' },
      { nodeId: 'n3', vote: 'against' },
      { nodeId: 'n4', vote: 'against' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 1, votesAgainst: 3 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 3 }, repStore)
    await lifecycle.handleVote('pat_1', 'n4', 'against', 1)

    // n1 voted 'for' on a rejected pattern → wrong side
    expect(repStore.adjustScore).toHaveBeenCalledWith(
      'n1', REPUTATION_DELTAS.VOTE_INCORRECT, 'vote_incorrect', 'pat_1',
    )
  })

  it('abstain voters skipped', async () => {
    repStore = makeMockReputationStore()
    repStore.getVotersByPattern.mockResolvedValue([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'for' },
      { nodeId: 'n3', vote: 'for' },
      { nodeId: 'n4', vote: 'abstain' },
    ])
    store.recordVote.mockResolvedValue({ votesFor: 3, votesAgainst: 0 })
    store.get.mockResolvedValue({ id: 'pat_1', proposerNodeId: 'proposer_1' })

    const lifecycle = new PatternLifecycle(store, hubConfig, repStore)
    await lifecycle.handleVote('pat_1', 'n3', 'for', 1)

    // n4 abstained — should not appear in adjustScore calls (except proposer call)
    const adjustCalls = repStore.adjustScore.mock.calls
    const n4Calls = adjustCalls.filter((c: any[]) => c[0] === 'n4')
    expect(n4Calls).toHaveLength(0)
  })
})

// ── Dynamic vote threshold ──────────────────────────────────────
describe('PatternLifecycle — Dynamic Threshold', () => {
  let store: ReturnType<typeof makeMockStore>

  beforeEach(() => {
    store = makeMockStore()
  })

  it('getEffectiveMinVotes returns config value when no tracker', () => {
    const lifecycle = new PatternLifecycle(store, hubConfig)
    expect(lifecycle.getEffectiveMinVotes()).toBe(3)
  })

  it('getEffectiveMinVotes returns config value when tracker has zero nodes', () => {
    const lifecycle = new PatternLifecycle(store, hubConfig)
    const tracker = new ActiveNodeTracker()
    lifecycle.setNodeTracker(tracker)
    // No nodes tracked → 0 active → falls back to config
    expect(lifecycle.getEffectiveMinVotes()).toBe(3)
  })

  it('getEffectiveMinVotes returns active count when less than config', () => {
    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 5 })
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')
    tracker.track('node_2')
    lifecycle.setNodeTracker(tracker)
    // 2 active < 5 config → returns 2
    expect(lifecycle.getEffectiveMinVotes()).toBe(2)
  })

  it('getEffectiveMinVotes returns config when active exceeds config', () => {
    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 2 })
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')
    tracker.track('node_2')
    tracker.track('node_3')
    tracker.track('node_4')
    tracker.track('node_5')
    lifecycle.setNodeTracker(tracker)
    // 5 active > 2 config → returns 2
    expect(lifecycle.getEffectiveMinVotes()).toBe(2)
  })

  it('getEffectiveMinVotes never returns less than 1', () => {
    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 0 })
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')
    lifecycle.setNodeTracker(tracker)
    expect(lifecycle.getEffectiveMinVotes()).toBe(1)
  })

  it('single-node network: 1 vote promotes', async () => {
    const lifecycle = new PatternLifecycle(store, hubConfig) // minVotes=3
    const tracker = new ActiveNodeTracker()
    tracker.track('node_solo')
    lifecycle.setNodeTracker(tracker)

    // 1 active node → effectiveMinVotes = min(3, 1) = 1
    store.recordVote.mockResolvedValue({ votesFor: 1, votesAgainst: 0 })
    const result = await lifecycle.handleVote('pat_001', 'node_solo', 'for', 5)

    expect(result.promoted).toBe(true)
    expect(store.updateStatus).toHaveBeenCalledWith('pat_001', 'validated', 1)
  })

  it('two-node network: needs 2 votes (not 3)', async () => {
    const lifecycle = new PatternLifecycle(store, hubConfig) // minVotes=3
    const tracker = new ActiveNodeTracker()
    tracker.track('node_a')
    tracker.track('node_b')
    lifecycle.setNodeTracker(tracker)

    // 2 active → effectiveMinVotes = min(3, 2) = 2
    // 1 vote → not enough
    store.recordVote.mockResolvedValue({ votesFor: 1, votesAgainst: 0 })
    const r1 = await lifecycle.handleVote('pat_001', 'node_a', 'for', 5)
    expect(r1.promoted).toBe(false)

    // 2 votes → promoted
    store.recordVote.mockResolvedValue({ votesFor: 2, votesAgainst: 0 })
    const r2 = await lifecycle.handleVote('pat_001', 'node_b', 'for', 5)
    expect(r2.promoted).toBe(true)
  })

  it('growing network: threshold scales up with more nodes', async () => {
    const lifecycle = new PatternLifecycle(store, { ...hubConfig, minVotesForValidation: 5 })
    const tracker = new ActiveNodeTracker()
    lifecycle.setNodeTracker(tracker)

    // Start with 1 node
    tracker.track('n1')
    expect(lifecycle.getEffectiveMinVotes()).toBe(1)

    // Add nodes
    tracker.track('n2')
    tracker.track('n3')
    expect(lifecycle.getEffectiveMinVotes()).toBe(3)

    // Hit config cap at 5
    tracker.track('n4')
    tracker.track('n5')
    expect(lifecycle.getEffectiveMinVotes()).toBe(5)

    // More nodes than config → capped at config
    tracker.track('n6')
    tracker.track('n7')
    expect(lifecycle.getEffectiveMinVotes()).toBe(5)
  })
})
