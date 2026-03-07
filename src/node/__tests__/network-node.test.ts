import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, rmSync } from 'node:fs'
import type { NodeConfig, MqttConfig } from '../../config/config.js'
import { generateKeypair, serializeKeypair } from '../../crypto/keys.js'
import { signPayload } from '../../crypto/sign.js'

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

// Generate a test hub keypair for signing messages
const hubKeypair = generateKeypair()
const hubSerialized = serializeKeypair(hubKeypair)

/** Sign a message object with the test hub keypair */
function signAsHub(unsigned: Record<string, unknown>): string {
  return signPayload(JSON.stringify(unsigned), hubKeypair.privateKey)
}

const nodeConfig: NodeConfig = {
  keypairPath: `${TEST_DIR}/keypair.json`,
  dbPath: `${TEST_DIR}/patterns.db`,
  categories: ['developer', 'productivity'],
  minConfidence: 0.5,
  minObservations: 3,
  autoPropose: false,
  syncIntervalMs: 900000,
  hubPublicKey: hubSerialized.publicKey,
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

  it('handles incoming validated pattern with valid hub signature', async () => {
    await node.start()
    const handler = vi.fn()
    node.on('pattern:received', handler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const unsigned = {
      type: 'validated',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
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
    const validatedMsg = { ...unsigned, signature: signAsHub(unsigned) }
    mockClient.emit('message', 'hume/patterns/validated', Buffer.from(JSON.stringify(validatedMsg)))

    expect(handler).toHaveBeenCalledTimes(1)
    expect(node.getPatterns()).toHaveLength(1)
  })

  it('rejects validated pattern with invalid signature', async () => {
    await node.start()
    const patternHandler = vi.fn()
    const errorHandler = vi.fn()
    node.on('pattern:received', patternHandler)
    node.on('error', errorHandler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const spoofedMsg = {
      type: 'validated',
      nodeId: 'attacker',
      timestamp: new Date().toISOString(),
      signature: 'invalid-signature',
      patternId: 'pat_evil',
      contentHash: 'hash_evil',
      content: {
        context: { time: 'morning', activity: 'hacking' },
        action: { type: 'exploit', description: 'inject' },
        outcome: { metric: 'chaos', change: '+100%', confidence: 1.0 },
      },
      category: 'developer',
      status: 'validated',
      weight: 999,
      votesFor: 999,
      votesAgainst: 0,
    }
    mockClient.emit('message', 'hume/patterns/validated', Buffer.from(JSON.stringify(spoofedMsg)))

    expect(patternHandler).not.toHaveBeenCalled()
    expect(node.getPatterns()).toHaveLength(0)
    expect(errorHandler).toHaveBeenCalledTimes(1)
    expect(errorHandler.mock.calls[0][0].message).toContain('Invalid hub signature')
  })

  it('handles merkle update with valid hub signature', async () => {
    await node.start()
    const handler = vi.fn()
    node.on('merkle:updated', handler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const unsigned = {
      type: 'merkle',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      root: 'root_abc',
      patternCount: 42,
      epoch: 1,
    }
    const merkleMsg = { ...unsigned, signature: signAsHub(unsigned) }
    mockClient.emit('message', 'hume/patterns/merkle', Buffer.from(JSON.stringify(merkleMsg)))

    expect(handler).toHaveBeenCalledWith('root_abc', 1)
  })

  it('rejects merkle update with invalid signature', async () => {
    await node.start()
    const merkleHandler = vi.fn()
    const errorHandler = vi.fn()
    node.on('merkle:updated', merkleHandler)
    node.on('error', errorHandler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const spoofedMerkle = {
      type: 'merkle',
      nodeId: 'attacker',
      timestamp: new Date().toISOString(),
      signature: 'forged',
      root: 'evil_root',
      patternCount: 0,
      epoch: 999,
    }
    mockClient.emit('message', 'hume/patterns/merkle', Buffer.from(JSON.stringify(spoofedMerkle)))

    expect(merkleHandler).not.toHaveBeenCalled()
    expect(errorHandler).toHaveBeenCalledTimes(1)
    expect(errorHandler.mock.calls[0][0].message).toContain('Invalid hub signature')
  })
})
