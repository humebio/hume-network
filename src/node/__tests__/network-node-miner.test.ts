import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, rmSync } from 'node:fs'
import type { NodeConfig, MqttConfig, MinerConfigSchema } from '../../config/config.js'
import { HUME_HUB_PUBLIC_KEY } from '../../config/config.js'
import type { Observation } from '../../miner/miner-types.js'

// Mock mqtt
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

const TEST_DIR = '/tmp/hume-network-test-node-miner'

const nodeConfig: NodeConfig = {
  keypairPath: `${TEST_DIR}/keypair.json`,
  dbPath: `${TEST_DIR}/patterns.db`,
  categories: ['developer', 'productivity'],
  minConfidence: 0.5,
  minObservations: 3,
  autoPropose: false,
  syncIntervalMs: 900000,
  hubPublicKey: HUME_HUB_PUBLIC_KEY,
}

const mqttConfig: MqttConfig = {
  url: 'mqtt://localhost:1883',
  username: 'test',
  password: 'test',
  clientIdPrefix: 'test',
  keepalive: 60,
  reconnectPeriod: 5000,
}

const minerConfig: MinerConfigSchema = {
  enabled: true,
  minObservations: 3,
  minConfidence: 0,
  maxObservations: 20,
}

function makeObservation(): Observation {
  return {
    timestamp: new Date().toISOString(),
    category: 'developer',
    context: { time: 'morning', activity: 'coding' },
    action: { type: 'workflow', description: 'run tests before commit' },
    outcome: { metric: 'ci_failures', change: '-80%' },
  }
}

describe('NetworkNode with Miner', () => {
  let node: NetworkNode

  beforeEach(() => {
    if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true })
  })

  afterEach(async () => {
    try {
      await node.stop()
    } catch {
      // may not have started
    }
    if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true })
  })

  it('observe returns null when miner is not enabled', async () => {
    node = new NetworkNode(nodeConfig, mqttConfig) // no miner config
    await node.start()

    const result = node.observe(makeObservation())
    expect(result).toBeNull()
    expect(node.getMiner()).toBeNull()
  })

  it('observe returns mined pattern when miner is enabled', async () => {
    node = new NetworkNode(nodeConfig, mqttConfig, minerConfig)
    await node.start()

    const result = node.observe(makeObservation())
    expect(result).not.toBeNull()
    expect(result!.observations).toBe(1)
    expect(result!.category).toBe('developer')
  })

  it('getMiner returns the miner instance', async () => {
    node = new NetworkNode(nodeConfig, mqttConfig, minerConfig)
    await node.start()

    const miner = node.getMiner()
    expect(miner).not.toBeNull()
    expect(miner!.size).toBe(0)
  })

  it('emits pattern:mined on first observation', async () => {
    node = new NetworkNode(nodeConfig, mqttConfig, minerConfig)
    await node.start()

    const handler = vi.fn()
    node.on('pattern:mined', handler)

    node.observe(makeObservation())
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('emits pattern:ready when threshold is met', async () => {
    node = new NetworkNode(nodeConfig, mqttConfig, minerConfig)
    await node.start()

    const handler = vi.fn()
    node.on('pattern:ready', handler)

    const obs = makeObservation()
    node.observe(obs) // 1
    node.observe(obs) // 2
    expect(handler).not.toHaveBeenCalled()

    node.observe(obs) // 3 — threshold met
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('auto-proposes when autoPropose is true and pattern is ready', async () => {
    const autoConfig: NodeConfig = { ...nodeConfig, autoPropose: true, minConfidence: 0 }
    node = new NetworkNode(autoConfig, mqttConfig, minerConfig)
    await node.start()

    const proposedHandler = vi.fn()
    node.on('pattern:proposed', proposedHandler)

    const obs = makeObservation()
    node.observe(obs)
    node.observe(obs)
    node.observe(obs) // triggers pattern:ready → auto-propose

    // auto-propose is async, wait a tick
    await new Promise((r) => setTimeout(r, 10))

    expect(proposedHandler).toHaveBeenCalledTimes(1)

    // pattern should be marked as proposed
    const miner = node.getMiner()!
    const patterns = miner.getReadyPatterns()
    expect(patterns).toHaveLength(0) // already proposed
  })

  it('does not auto-propose when autoPropose is false', async () => {
    node = new NetworkNode(nodeConfig, mqttConfig, minerConfig) // autoPropose: false
    await node.start()

    const proposedHandler = vi.fn()
    node.on('pattern:proposed', proposedHandler)

    const obs = makeObservation()
    node.observe(obs)
    node.observe(obs)
    node.observe(obs)

    await new Promise((r) => setTimeout(r, 10))
    expect(proposedHandler).not.toHaveBeenCalled()
  })
})
