import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Pattern, PatternContent } from '../../shared/pattern-types.js'

// Mock pg module
const mockQuery = vi.fn()
const mockEnd = vi.fn()
vi.mock('pg', () => ({
  default: {
    Pool: vi.fn(() => ({
      query: mockQuery,
      end: mockEnd,
    })),
  },
}))

import { PatternStore } from '../pg-store.js'

const testContent: PatternContent = {
  context: { time: 'morning', activity: 'coding' },
  action: { type: 'workflow', description: 'split screen' },
  outcome: { metric: 'focus', change: '+20min', confidence: 0.8 },
}

const testPattern: Pattern = {
  id: 'pat_001',
  contentHash: 'hash_001',
  content: testContent,
  category: 'developer',
  status: 'proposed',
  weight: 0,
  proposerNodeId: 'node_abc',
  localConfidence: 0.8,
  localObservations: 5,
  votesFor: 0,
  votesAgainst: 0,
  createdAt: '2025-02-01T00:00:00.000Z',
  updatedAt: '2025-02-01T00:00:00.000Z',
}

describe('PatternStore', () => {
  let store: PatternStore

  beforeEach(() => {
    vi.clearAllMocks()
    mockQuery.mockResolvedValue({ rows: [] })
    store = new PatternStore('postgresql://localhost:5432/test')
  })

  it('initializes with CREATE TABLE', async () => {
    await store.init()
    expect(mockQuery).toHaveBeenCalledTimes(1)
    const sql = mockQuery.mock.calls[0][0] as string
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS patterns')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS votes')
  })

  it('inserts a pattern', async () => {
    await store.insert(testPattern)
    expect(mockQuery).toHaveBeenCalledTimes(1)
    const args = mockQuery.mock.calls[0]
    expect(args[0]).toContain('INSERT INTO patterns')
    expect(args[1][0]).toBe('pat_001')
  })

  it('gets by id', async () => {
    mockQuery.mockResolvedValue({
      rows: [
        {
          id: 'pat_001',
          content_hash: 'hash_001',
          content: testContent,
          category: 'developer',
          status: 'proposed',
          weight: 0,
          proposer_node_id: 'node_abc',
          local_confidence: 0.8,
          local_observations: 5,
          votes_for: 0,
          votes_against: 0,
          created_at: '2025-02-01T00:00:00.000Z',
          updated_at: '2025-02-01T00:00:00.000Z',
        },
      ],
    })
    const result = await store.get('pat_001')
    expect(result).not.toBeNull()
    expect(result!.id).toBe('pat_001')
    expect(result!.proposerNodeId).toBe('node_abc')
  })

  it('returns null for missing pattern', async () => {
    mockQuery.mockResolvedValue({ rows: [] })
    const result = await store.get('nonexistent')
    expect(result).toBeNull()
  })

  it('updates status', async () => {
    await store.updateStatus('pat_001', 'validated', 5)
    expect(mockQuery).toHaveBeenCalledTimes(1)
    const args = mockQuery.mock.calls[0]
    expect(args[0]).toContain('UPDATE patterns SET status')
    expect(args[1]).toContain('validated')
  })

  it('records a vote and returns counts', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // upsert
      .mockResolvedValueOnce({ rows: [{ votes_for: '3', votes_against: '1' }] }) // count
      .mockResolvedValueOnce({ rows: [] }) // update
    const result = await store.recordVote('pat_001', 'node_1', 'for', 5)
    expect(result.votesFor).toBe(3)
    expect(result.votesAgainst).toBe(1)
    expect(mockQuery).toHaveBeenCalledTimes(3)
  })

  it('gets validated hashes', async () => {
    mockQuery.mockResolvedValue({
      rows: [{ content_hash: 'hash_a' }, { content_hash: 'hash_b' }],
    })
    const hashes = await store.getValidatedHashes()
    expect(hashes).toEqual(['hash_a', 'hash_b'])
  })

  it('closes connection pool', async () => {
    await store.close()
    expect(mockEnd).toHaveBeenCalledTimes(1)
  })
})
