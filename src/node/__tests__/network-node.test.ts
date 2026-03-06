import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, rmSync } from 'node:fs'
import type { NodeConfig, MqttConfig } from '../../config/config.js'

// Mock mqtt before importing NetworkNode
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
        setTimeout(() => {
          mockClient.connected = true
          mockClient.emit('connect')
        }, 0)
        return mockClient
      }),
    },
    __mockClient: mockClient,
  }
})

import { NetworkNode } from '../network-node.js'

const TEST_DIR = '/tmp/hume-network-test-node'

const nodeConfig: NodeConfig = {
  keypairPath: `${TEST_DIR}/keypair.json`,
  dbPath: `${TEST_DIR}/patterns.db`,
  categories: ['developer', 'productivity'],
  minConfidence: 0.5,
  minObservations: 3,
  autoPropose: false,
  syncIntervalMs: 900000,
}

const mqttConfig: MqttConfig = {
  url: 'mqtt://localhost:1883',
  username: 'test',
  password: 'test',
  clientIdPrefix: 'test',
  keepalive: 60,
  reconnectPeriod: 5000,
}

describe('NetworkNode', () => {
  let node: NetworkNode

  beforeEach(() => {
    if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true })
    node = new NetworkNode(nodeConfig, mqttConfig)
  })

  afterEach(async () => {
    try {
      await node.stop()
    } catch {
      // may not have started
    }
    if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true })
  })

  it('starts and returns identity', async () => {
    const identity = await node.start()
    expect(identity.nodeId).toHaveLength(16)
    expect(identity.publicKey).toBeTruthy()
  })

  it('emits started event', async () => {
    const handler = vi.fn()
    node.on('started', handler)
    await node.start()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('emits stopped event', async () => {
    const handler = vi.fn()
    node.on('stopped', handler)
    await node.start()
    await node.stop()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('returns empty patterns before start', () => {
    expect(node.getPatterns()).toEqual([])
  })

  it('proposes a pattern', async () => {
    await node.start()
    const hash = await node.propose(
      {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'test' },
        outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
      },
      'developer',
      5,
    )
    expect(hash).toBeTruthy()
  })

  it('throws on propose before start', async () => {
    await expect(
      node.propose(
        {
          context: { time: 'morning', activity: 'coding' },
          action: { type: 'workflow', description: 'test' },
          outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
        },
        'developer',
        5,
      ),
    ).rejects.toThrow('not started')
  })

  it('handles incoming validated pattern', async () => {
    await node.start()
    const handler = vi.fn()
    node.on('pattern:received', handler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const validatedMsg = {
      type: 'validated',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      patternId: 'pat_001',
      contentHash: 'hash_001',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'test' },
        outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
      },
      category: 'developer',
      status: 'validated',
      weight: 5,
      votesFor: 8,
      votesAgainst: 1,
    }
    mockClient.emit('message', 'hume/patterns/validated', Buffer.from(JSON.stringify(validatedMsg)))

    expect(handler).toHaveBeenCalledTimes(1)
    expect(node.getPatterns()).toHaveLength(1)
  })

  it('handles merkle update', async () => {
    await node.start()
    const handler = vi.fn()
    node.on('merkle:updated', handler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const merkleMsg = {
      type: 'merkle',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      root: 'root_abc',
      patternCount: 42,
      epoch: 1,
    }
    mockClient.emit('message', 'hume/patterns/merkle', Buffer.from(JSON.stringify(merkleMsg)))

    expect(handler).toHaveBeenCalledWith('root_abc', 1)
  })
})
