import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NetworkMqttClient } from '../mqtt-client.js'
import type { MqttConfig } from '../../config/config.js'

// Mock mqtt module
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

const defaultConfig: MqttConfig = {
  url: 'mqtt://localhost:1883',
  username: 'test',
  password: 'test',
  clientIdPrefix: 'test',
  keepalive: 60,
  reconnectPeriod: 5000,
}

describe('NetworkMqttClient', () => {
  let client: NetworkMqttClient

  beforeEach(() => {
    vi.clearAllMocks()
    client = new NetworkMqttClient(defaultConfig)
  })

  it('connects to MQTT broker', async () => {
    await client.connect('test-node')
    const mqtt = await import('mqtt')
    expect(mqtt.default.connect).toHaveBeenCalledWith(
      'mqtt://localhost:1883',
      expect.objectContaining({ clientId: 'test-node' }),
    )
  })

  it('subscribes to topics', async () => {
    await client.connect()
    await client.subscribe('hume/patterns/validated')
    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: { subscribe: ReturnType<typeof vi.fn> } }).__mockClient
    expect(mockClient.subscribe).toHaveBeenCalledWith(
      'hume/patterns/validated',
      expect.any(Function),
    )
  })

  it('publishes messages', async () => {
    await client.connect()
    const msg = { type: 'propose', nodeId: 'test', timestamp: '', signature: '' } as any
    await client.publish('hume/patterns/propose', msg)
    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: { publish: ReturnType<typeof vi.fn> } }).__mockClient
    expect(mockClient.publish).toHaveBeenCalledWith(
      'hume/patterns/propose',
      JSON.stringify(msg),
      { qos: 1 },
      expect.any(Function),
    )
  })

  it('emits message events on incoming messages', async () => {
    await client.connect()
    const handler = vi.fn()
    client.on('message', handler)

    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: any }).__mockClient
    const payload = Buffer.from(JSON.stringify({ type: 'validated', nodeId: 'hub' }))
    mockClient.emit('message', 'hume/patterns/validated', payload)

    expect(handler).toHaveBeenCalledWith('hume/patterns/validated', {
      type: 'validated',
      nodeId: 'hub',
    })
  })

  it('throws on publish when not connected', async () => {
    await expect(
      client.publish('topic', { type: 'test' } as any),
    ).rejects.toThrow('Not connected')
  })

  it('disconnects cleanly', async () => {
    await client.connect()
    await client.disconnect()
    const mqtt = await import('mqtt')
    const mockClient = (mqtt as unknown as { __mockClient: { end: ReturnType<typeof vi.fn> } }).__mockClient
    expect(mockClient.end).toHaveBeenCalled()
  })
})
