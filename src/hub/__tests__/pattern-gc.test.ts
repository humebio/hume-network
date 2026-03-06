import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { PatternLifecycle } from '../lifecycle.js'
import type { HubConfig, MqttConfig } from '../../config/config.js'
import { generateKeypair, getIdentity } from '../../crypto/keys.js'

// ── Mock MQTT ──────────────────────────────────────────────────
vi.mock('mqtt', () => {
  const EventEmitter = require('node:events').EventEmitter
  const mockClient = new EventEmitter()
  mockClient.connected = false
  mockClient.subscribe = vi.fn((_topic: string | string[], cb: (err?: Error) => void) => cb())
  mockClient.publish = vi.fn(
    (_topic: string, _msg: string, _opts: unknown, cb: (err?: Error) => void) => cb(),
  )
  mockClient.end = vi.fn((_force: boolean, cb: () => void) => cb())

  return {
    default: {
      connect: vi.fn((_url: string, _opts: unknown) => {
        queueMicrotask(() => {
          mockClient.connected = true
          mockClient.emit('connect')
        })
        return mockClient
      }),
    },
    __mockClient: mockClient,
  }
})

// ── Mock PG ────────────────────────────────────────────────────
const mockQuery = vi.fn().mockResolvedValue({ rows: [] })
const mockEnd = vi.fn()
vi.mock('pg', () => ({
  default: {
    Pool: vi.fn(() => ({
      query: mockQuery,
      end: mockEnd,
    })),
  },
}))

import { HubService } from '../hub-service.js'

const hubConfig: HubConfig = {
  pgUrl: 'postgresql://localhost:5432/test',
  minVotesForValidation: 3,
  voteThreshold: 0.6,
  proposalTtlMs: 86400000,
  merkleIntervalMs: 300000,
  gcIntervalMs: 60000, // 1min for tests
  httpPort: 0,
}

const mqttConfig: MqttConfig = {
  url: 'mqtt://localhost:1883',
  username: 'test',
  password: 'test',
  clientIdPrefix: 'hub-test',
  keepalive: 60,
  reconnectPeriod: 5000,
}

// ── Mock store helper ──────────────────────────────────────────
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
    deleteByStatus: vi.fn().mockResolvedValue(0),
    close: vi.fn(),
  } as any
}

// ── PatternStore.deleteByStatus ────────────────────────────────
describe('PatternStore.deleteByStatus', () => {
  it('deletes matching rows and returns count', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // DELETE votes
      .mockResolvedValueOnce({ rows: [], rowCount: 5 }) // DELETE patterns

    const { PatternStore } = await import('../pg-store.js')
    const store = new PatternStore('postgresql://localhost:5432/test')
    const count = await store.deleteByStatus('expired')

    expect(count).toBe(5)
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM votes'),
      ['expired'],
    )
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM patterns'),
      ['expired'],
    )
  })

  it('returns 0 when no rows match', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // DELETE votes
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // DELETE patterns

    const { PatternStore } = await import('../pg-store.js')
    const store = new PatternStore('postgresql://localhost:5432/test')
    const count = await store.deleteByStatus('rejected')

    expect(count).toBe(0)
  })
})

// ── PatternLifecycle.purgeExpired ───────────────────────────────
describe('PatternLifecycle.purgeExpired', () => {
  let lifecycle: PatternLifecycle
  let store: ReturnType<typeof makeMockStore>

  beforeEach(() => {
    store = makeMockStore()
    lifecycle = new PatternLifecycle(store, hubConfig)
  })

  it('calls expireStale then deletes expired and rejected', async () => {
    store.getExpiredProposals.mockResolvedValue([
      { id: 'old_1', status: 'proposed' },
      { id: 'old_2', status: 'proposed' },
    ])
    store.deleteByStatus
      .mockResolvedValueOnce(3) // expired
      .mockResolvedValueOnce(1) // rejected

    const result = await lifecycle.purgeExpired()

    expect(result.expired).toEqual(['old_1', 'old_2'])
    expect(result.purged).toBe(4)
    expect(store.updateStatus).toHaveBeenCalledTimes(2) // from expireStale
    expect(store.deleteByStatus).toHaveBeenCalledWith('expired')
    expect(store.deleteByStatus).toHaveBeenCalledWith('rejected')
  })

  it('returns zero counts when nothing to purge', async () => {
    const result = await lifecycle.purgeExpired()

    expect(result.expired).toEqual([])
    expect(result.purged).toBe(0)
  })
})

// ── HubService GC timer ────────────────────────────────────────
describe('HubService GC timer', () => {
  let hub: HubService

  beforeEach(() => {
    vi.clearAllMocks()
    const kp = generateKeypair()
    const identity = getIdentity(kp)
    hub = new HubService(hubConfig, mqttConfig, identity, kp)
  })

  afterEach(async () => {
    try {
      await hub.stop()
    } catch {
      // may not have started
    }
  })

  it('fires GC on interval and emits gc:completed', async () => {
    vi.useFakeTimers()
    mockQuery.mockResolvedValue({ rows: [] })

    const startPromise = hub.start()
    await vi.advanceTimersByTimeAsync(0)
    await startPromise

    const handler = vi.fn()
    hub.on('gc:completed', handler)

    await vi.advanceTimersByTimeAsync(60000)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(0, 0)
    vi.useRealTimers()
  })

  it('emits gc:completed with correct counts when patterns are expired', async () => {
    vi.useFakeTimers()

    // Mock: getExpiredProposals returns 2 stale patterns, delete returns counts
    mockQuery.mockImplementation((sql: string) => {
      if (typeof sql === 'string' && sql.includes("status = 'proposed'") && sql.includes('INTERVAL')) {
        return Promise.resolve({
          rows: [
            { id: 'p1', content_hash: 'h1', content: '{}', category: 'developer', status: 'proposed', weight: 0, proposer_node_id: 'n1', local_confidence: 0.5, local_observations: 3, votes_for: 0, votes_against: 0, created_at: '2025-01-01T00:00:00Z', updated_at: '2025-01-01T00:00:00Z' },
          ],
        })
      }
      if (typeof sql === 'string' && sql.includes('DELETE FROM patterns')) {
        return Promise.resolve({ rows: [], rowCount: 1 })
      }
      return Promise.resolve({ rows: [], rowCount: 0 })
    })

    const startPromise = hub.start()
    await vi.advanceTimersByTimeAsync(0)
    await startPromise

    const handler = vi.fn()
    hub.on('gc:completed', handler)

    await vi.advanceTimersByTimeAsync(60000)

    expect(handler).toHaveBeenCalledTimes(1)
    // 1 expired pattern, 2 deletes (expired + rejected) each returning 1 = purged 2
    expect(handler).toHaveBeenCalledWith(1, 2)
    vi.useRealTimers()
  })
})
