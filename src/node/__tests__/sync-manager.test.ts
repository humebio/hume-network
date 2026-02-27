import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SyncManager } from '../sync-manager.js'
import { BloomFilter } from '../../shared/bloom-filter.js'
import { generateKeypair, getIdentity } from '../../crypto/keys.js'
import type { SyncResponse } from '../../shared/mqtt-types.js'

function makeMockMqtt() {
  return {
    publish: vi.fn(async () => {}),
    subscribe: vi.fn(async () => {}),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    on: vi.fn(),
    emit: vi.fn(),
    connected: true,
  } as any
}

function makeMockCache() {
  const store = new Map<string, any>()
  return {
    getByHash: vi.fn((hash: string) => store.get(hash) ?? null),
    upsert: vi.fn((p: any) => store.set(p.contentHash, p)),
    get: vi.fn(),
    list: vi.fn(() => []),
    getAllHashes: vi.fn(() => [] as string[]),
    count: vi.fn(() => 0),
    delete: vi.fn(),
    close: vi.fn(),
  } as any
}

describe('SyncManager', () => {
  let mgr: SyncManager
  let mqtt: ReturnType<typeof makeMockMqtt>
  let cache: ReturnType<typeof makeMockCache>

  beforeEach(() => {
    const kp = generateKeypair()
    const identity = getIdentity(kp)
    mqtt = makeMockMqtt()
    cache = makeMockCache()
    mgr = new SyncManager({ cache, mqtt, identity, keypair: kp })
  })

  it('publishes a sync request with null bloom when cache is empty', async () => {
    cache.getAllHashes.mockReturnValue([])
    await mgr.requestSync()

    expect(mqtt.publish).toHaveBeenCalledTimes(1)
    expect(mqtt.publish.mock.calls[0][0]).toBe('hume/patterns/sync/request')
    const msg = mqtt.publish.mock.calls[0][1]
    expect(msg.type).toBe('sync_request')
    expect(msg.knownPatterns).toBeNull()
    expect(msg.signature).toBeTruthy()
  })

  it('builds a bloom filter from cached hashes', async () => {
    const hashes = ['hash_a', 'hash_b', 'hash_c']
    cache.getAllHashes.mockReturnValue(hashes)
    await mgr.requestSync()

    const msg = mqtt.publish.mock.calls[0][1]
    expect(msg.knownPatterns).toBeTruthy()

    // Verify the bloom filter contains all hashes
    const bf = BloomFilter.deserialize(msg.knownPatterns)
    for (const h of hashes) {
      expect(bf.has(h)).toBe(true)
    }
    // Something not added should (very likely) not be present
    expect(bf.has('definitely_not_in_set_xyz')).toBe(false)
  })

  it('includes lastMerkleRoot in sync request', async () => {
    mgr.setLastMerkleRoot('root_42')
    await mgr.requestSync()

    const msg = mqtt.publish.mock.calls[0][1]
    expect(msg.lastMerkleRoot).toBe('root_42')
  })

  it('emits sync:requested on successful request', async () => {
    const handler = vi.fn()
    mgr.on('sync:requested', handler)
    await mgr.requestSync()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('emits sync:error on MQTT failure', async () => {
    mqtt.publish.mockRejectedValue(new Error('mqtt down'))
    const handler = vi.fn()
    mgr.on('sync:error', handler)

    await expect(mgr.requestSync()).rejects.toThrow('mqtt down')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('handles sync response — writes missing patterns to cache', () => {
    const response: SyncResponse = {
      type: 'sync_response',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      patterns: [
        {
          id: 'pat_1',
          contentHash: 'hash_1',
          content: {
            context: { time: 'morning', activity: 'coding' },
            action: { type: 'workflow', description: 'test' },
            outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
          },
          category: 'developer',
          weight: 5,
        },
        {
          id: 'pat_2',
          contentHash: 'hash_2',
          content: {
            context: { time: 'afternoon', activity: 'review' },
            action: { type: 'tool', description: 'linter' },
            outcome: { metric: 'quality', change: '+15%', confidence: 0.9 },
          },
          category: 'developer',
          weight: 3,
        },
      ],
      merkleRoot: 'root_abc',
      epoch: 10,
    }

    const written = mgr.handleSyncResponse(response)
    expect(written).toBe(2)
    expect(cache.upsert).toHaveBeenCalledTimes(2)
  })

  it('skips already-cached patterns in sync response', () => {
    cache.getByHash.mockImplementation((hash: string) => {
      if (hash === 'hash_1') return { id: 'pat_1' } // already have it
      return null
    })

    const response: SyncResponse = {
      type: 'sync_response',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      patterns: [
        {
          id: 'pat_1',
          contentHash: 'hash_1',
          content: {
            context: { time: 'morning', activity: 'coding' },
            action: { type: 'workflow', description: 'test' },
            outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
          },
          category: 'developer',
          weight: 5,
        },
        {
          id: 'pat_2',
          contentHash: 'hash_2',
          content: {
            context: { time: 'afternoon', activity: 'review' },
            action: { type: 'tool', description: 'linter' },
            outcome: { metric: 'quality', change: '+15%', confidence: 0.9 },
          },
          category: 'developer',
          weight: 3,
        },
      ],
      merkleRoot: 'root_abc',
      epoch: 10,
    }

    const written = mgr.handleSyncResponse(response)
    expect(written).toBe(1) // only pat_2 written
    expect(cache.upsert).toHaveBeenCalledTimes(1)
  })

  it('emits sync:completed with written count', () => {
    const handler = vi.fn()
    mgr.on('sync:completed', handler)

    const response: SyncResponse = {
      type: 'sync_response',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig',
      patterns: [
        {
          id: 'pat_1',
          contentHash: 'hash_1',
          content: {
            context: { time: 'morning', activity: 'coding' },
            action: { type: 'workflow', description: 'test' },
            outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
          },
          category: 'developer',
          weight: 5,
        },
      ],
      merkleRoot: 'root_abc',
      epoch: 10,
    }

    mgr.handleSyncResponse(response)
    expect(handler).toHaveBeenCalledWith(1)
  })

  it('start/stop manages interval timer', () => {
    vi.useFakeTimers()

    const requestSpy = vi.spyOn(mgr, 'requestSync').mockResolvedValue()
    mgr.start(1000)

    vi.advanceTimersByTime(3500)
    expect(requestSpy).toHaveBeenCalledTimes(3)

    mgr.stop()
    vi.advanceTimersByTime(2000)
    expect(requestSpy).toHaveBeenCalledTimes(3) // no more calls after stop

    vi.useRealTimers()
  })
})
