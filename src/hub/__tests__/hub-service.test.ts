import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { HubConfig, MqttConfig } from '../../config/config.js'
import { generateKeypair, getIdentity } from '../../crypto/keys.js'

// Mock mqtt — emit connect via queueMicrotask to avoid timer issues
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

// Mock pg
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
  merkleIntervalMs: 60000,
  gcIntervalMs: 3600000,
  httpPort: 0, // disabled in tests
}

const mqttConfig: MqttConfig = {
  url: 'mqtt://localhost:1883',
  username: 'test',
  password: 'test',
  clientIdPrefix: 'hub-test',
  keepalive: 60,
  reconnectPeriod: 5000,
}

describe('HubService', () => {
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

  it('emits started event', async () => {
    const handler = vi.fn()
    hub.on('started', handler)
    await hub.start()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('subscribes to propose and vote topics', async () => {
    await hub.start()
    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: { subscribe: ReturnType<typeof vi.fn> } }).__mockClient
    expect(mockClient.subscribe).toHaveBeenCalledWith(
      ['hume/patterns/propose', 'hume/patterns/vote', 'hume/patterns/sync/request'],
      expect.any(Function),
    )
  })

  it('handles incoming propose message', async () => {
    mockQuery.mockImplementation((sql: string) => {
      // recordVote COUNT query
      if (typeof sql === 'string' && sql.includes('COUNT(*)')) {
        return Promise.resolve({ rows: [{ votes_for: '1', votes_against: '0' }] })
      }
      return Promise.resolve({ rows: [] })
    })
    const handler = vi.fn()
    hub.on('proposal:received', handler)
    await hub.start()

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const proposeMsg = {
      type: 'propose',
      nodeId: 'node_1',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'test' },
        outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
      },
      category: 'developer',
      contentHash: 'hash_test',
      localConfidence: 0.8,
      localObservations: 5,
    }
    mockClient.emit('message', 'hume/patterns/propose', Buffer.from(JSON.stringify(proposeMsg)))

    await new Promise((r) => setTimeout(r, 50))
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('handles incoming vote message', async () => {
    mockQuery.mockImplementation((sql: string) => {
      if (typeof sql === 'string' && sql.includes('COUNT(*)')) {
        return Promise.resolve({ rows: [{ votes_for: '3', votes_against: '0' }] })
      }
      if (typeof sql === 'string' && sql.includes('SELECT * FROM patterns WHERE id')) {
        return Promise.resolve({
          rows: [
            {
              id: 'pat_001',
              content_hash: 'hash_001',
              content: {
                context: { time: 'morning', activity: 'coding' },
                action: { type: 'workflow', description: 'test' },
                outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
              },
              category: 'developer',
              status: 'validated',
              weight: 3,
              proposer_node_id: 'node_1',
              local_confidence: 0.8,
              local_observations: 5,
              votes_for: 3,
              votes_against: 0,
              created_at: '2025-02-01T00:00:00.000Z',
              updated_at: '2025-02-01T00:00:00.000Z',
            },
          ],
        })
      }
      // Reputation: SELECT score
      if (typeof sql === 'string' && sql.includes('SELECT score FROM node_reputation')) {
        return Promise.resolve({ rows: [] }) // default score
      }
      // Reputation: SELECT voters
      if (typeof sql === 'string' && sql.includes('SELECT node_id, vote FROM votes')) {
        return Promise.resolve({ rows: [{ node_id: 'node_3', vote: 'for' }] })
      }
      // Reputation: UPSERT node_reputation
      if (typeof sql === 'string' && sql.includes('INSERT INTO node_reputation')) {
        return Promise.resolve({ rows: [{ score: 1.1 }] })
      }
      // Reputation: INSERT history
      if (typeof sql === 'string' && sql.includes('INSERT INTO reputation_history')) {
        return Promise.resolve({ rows: [] })
      }
      return Promise.resolve({ rows: [] })
    })

    const voteHandler = vi.fn()
    hub.on('vote:received', voteHandler)
    await hub.start()

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const voteMsg = {
      type: 'vote',
      nodeId: 'node_3',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      patternId: 'pat_001',
      vote: 'for',
      localObservations: 5,
    }
    mockClient.emit('message', 'hume/patterns/vote', Buffer.from(JSON.stringify(voteMsg)))

    await new Promise((r) => setTimeout(r, 50))
    expect(voteHandler).toHaveBeenCalledTimes(1)
    expect(voteHandler).toHaveBeenCalledWith('pat_001', true, false)
  })

  it('emits stopped event', async () => {
    const handler = vi.fn()
    hub.on('stopped', handler)
    await hub.start()
    await hub.stop()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('publishes merkle root on interval', async () => {
    vi.useFakeTimers()
    mockQuery.mockResolvedValue({ rows: [] })

    const startPromise = hub.start()
    await vi.advanceTimersByTimeAsync(0)
    await startPromise

    const handler = vi.fn()
    hub.on('merkle:published', handler)

    await vi.advanceTimersByTimeAsync(60000)

    expect(handler).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
