import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ReputationStore, DEFAULT_SCORE, SCORE_FLOOR } from '../reputation-store.js'

// Mock pg
vi.mock('pg', () => {
  const mockPool = {
    query: vi.fn(),
    end: vi.fn(),
  }
  return { default: { Pool: vi.fn(() => mockPool) } }
})

function getPool(store: ReputationStore): any {
  return (store as any).pool
}

describe('ReputationStore', () => {
  let store: ReputationStore
  let pool: any

  beforeEach(() => {
    vi.clearAllMocks()
    store = new ReputationStore('postgresql://localhost:5432/test')
    pool = getPool(store)
  })

  it('init creates tables', async () => {
    pool.query.mockResolvedValue({ rows: [] })
    await store.init()
    expect(pool.query).toHaveBeenCalledTimes(1)
    const sql: string = pool.query.mock.calls[0][0]
    expect(sql).toContain('node_reputation')
    expect(sql).toContain('reputation_history')
  })

  it('getScore returns 1.0 for unknown node', async () => {
    pool.query.mockResolvedValue({ rows: [] })
    const score = await store.getScore('unknown_node')
    expect(score).toBe(DEFAULT_SCORE)
  })

  it('getScore returns stored score', async () => {
    pool.query.mockResolvedValue({ rows: [{ score: 1.35 }] })
    const score = await store.getScore('node_1')
    expect(score).toBe(1.35)
  })

  it('adjustScore returns new score (positive delta)', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ score: 1.1 }] }) // UPSERT
      .mockResolvedValueOnce({ rows: [] }) // history insert
    const newScore = await store.adjustScore('node_1', 0.1, 'propose_validated', 'pat_1')
    expect(newScore).toBe(1.1)
    // Verify history was recorded
    expect(pool.query).toHaveBeenCalledTimes(2)
    const historyArgs = pool.query.mock.calls[1]
    expect(historyArgs[1]).toEqual(['node_1', 0.1, 'propose_validated', 'pat_1', 1.1])
  })

  it('adjustScore returns new score (negative delta)', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ score: 0.8 }] })
      .mockResolvedValueOnce({ rows: [] })
    const newScore = await store.adjustScore('node_1', -0.2, 'propose_rejected', 'pat_2')
    expect(newScore).toBe(0.8)
  })

  it('adjustScore floors at 0.1 (via SQL GREATEST)', async () => {
    // DB returns floored value
    pool.query
      .mockResolvedValueOnce({ rows: [{ score: SCORE_FLOOR }] })
      .mockResolvedValueOnce({ rows: [] })
    const newScore = await store.adjustScore('node_1', -5, 'propose_rejected')
    expect(newScore).toBe(SCORE_FLOOR)
  })

  it('getVotersByPattern returns correct records', async () => {
    pool.query.mockResolvedValue({
      rows: [
        { node_id: 'n1', vote: 'for' },
        { node_id: 'n2', vote: 'against' },
        { node_id: 'n3', vote: 'abstain' },
      ],
    })
    const voters = await store.getVotersByPattern('pat_1')
    expect(voters).toEqual([
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'against' },
      { nodeId: 'n3', vote: 'abstain' },
    ])
  })

  it('getHistory returns mapped events', async () => {
    pool.query.mockResolvedValue({
      rows: [
        {
          id: 1,
          node_id: 'n1',
          delta: 0.1,
          reason: 'propose_validated',
          pattern_id: 'pat_1',
          new_score: 1.1,
          created_at: '2025-02-01T00:00:00.000Z',
        },
      ],
    })
    const history = await store.getHistory('n1')
    expect(history).toEqual([
      {
        id: 1,
        nodeId: 'n1',
        delta: 0.1,
        reason: 'propose_validated',
        patternId: 'pat_1',
        newScore: 1.1,
        createdAt: '2025-02-01T00:00:00.000Z',
      },
    ])
  })

  it('close ends pool', async () => {
    pool.end.mockResolvedValue(undefined)
    await store.close()
    expect(pool.end).toHaveBeenCalledTimes(1)
  })
})
