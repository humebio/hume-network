import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SyncResponder } from '../sync-responder.js'
import { BloomFilter } from '../../shared/bloom-filter.js'
import { generateKeypair, getIdentity } from '../../crypto/keys.js'
import type { SyncRequest } from '../../shared/mqtt-types.js'
import type { Pattern } from '../../shared/pattern-types.js'

function makePattern(id: string, hash: string): Pattern {
  return {
    id,
    contentHash: hash,
    content: {
      context: { time: 'morning', activity: 'coding' },
      action: { type: 'workflow', description: `action-${id}` },
      outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
    },
    category: 'developer',
    status: 'validated',
    weight: 5,
    proposerNodeId: 'node_1',
    localConfidence: 0.8,
    localObservations: 5,
    votesFor: 3,
    votesAgainst: 0,
    createdAt: '2025-02-01T00:00:00.000Z',
    updatedAt: '2025-02-01T00:00:00.000Z',
  }
}

function makeMockStore(patterns: Pattern[] = []) {
  return {
    listByStatus: vi.fn(async () => patterns),
    getValidatedHashes: vi.fn(async () => patterns.map((p) => p.contentHash)),
    get: vi.fn(),
    getByHash: vi.fn(),
    insert: vi.fn(),
    updateStatus: vi.fn(),
    recordVote: vi.fn(),
    getExpiredProposals: vi.fn(async () => []),
    close: vi.fn(),
    init: vi.fn(),
  } as any
}

function makeMockLifecycle(hashes: string[] = []) {
  return {
    computeMerkleRoot: vi.fn(async () => ({ root: 'root_abc', count: hashes.length })),
    handleProposal: vi.fn(),
    handleVote: vi.fn(),
    expireStale: vi.fn(),
  } as any
}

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

function makeSyncRequest(nodeId: string, knownPatterns: string | null = null): SyncRequest {
  return {
    type: 'sync_request',
    nodeId,
    timestamp: new Date().toISOString(),
    signature: 'sig',
    lastMerkleRoot: null,
    knownPatterns,
  }
}

describe('SyncResponder', () => {
  let responder: SyncResponder
  let store: ReturnType<typeof makeMockStore>
  let lifecycle: ReturnType<typeof makeMockLifecycle>
  let mqtt: ReturnType<typeof makeMockMqtt>

  beforeEach(() => {
    const kp = generateKeypair()
    const identity = getIdentity(kp)
    store = makeMockStore()
    lifecycle = makeMockLifecycle()
    mqtt = makeMockMqtt()
    responder = new SyncResponder({ store, lifecycle, mqtt, identity, keypair: kp })
  })

  it('sends all validated patterns when node has empty bloom', async () => {
    const patterns = [makePattern('p1', 'hash_1'), makePattern('p2', 'hash_2')]
    store.listByStatus.mockResolvedValue(patterns)

    const req = makeSyncRequest('node_A')
    const count = await responder.handleSyncRequest(req)

    expect(count).toBe(2)
    expect(mqtt.publish).toHaveBeenCalledTimes(1)
    expect(mqtt.publish.mock.calls[0][0]).toBe('hume/node/node_A/inbox')

    const response = mqtt.publish.mock.calls[0][1]
    expect(response.type).toBe('sync_response')
    expect(response.patterns).toHaveLength(2)
    expect(response.signature).toBeTruthy()
  })

  it('filters out patterns the node already has via bloom filter', async () => {
    const patterns = [
      makePattern('p1', 'hash_1'),
      makePattern('p2', 'hash_2'),
      makePattern('p3', 'hash_3'),
    ]
    store.listByStatus.mockResolvedValue(patterns)

    // Node has hash_1 and hash_3
    const bf = new BloomFilter(1024, 3)
    bf.add('hash_1')
    bf.add('hash_3')
    const req = makeSyncRequest('node_B', bf.serialize())

    const count = await responder.handleSyncRequest(req)

    expect(count).toBe(1) // only hash_2 missing
    const response = mqtt.publish.mock.calls[0][1]
    expect(response.patterns).toHaveLength(1)
    expect(response.patterns[0].contentHash).toBe('hash_2')
  })

  it('respects max batch size of 50', async () => {
    // Create 60 patterns
    const patterns = Array.from({ length: 60 }, (_, i) =>
      makePattern(`p${i}`, `hash_${i}`),
    )
    store.listByStatus.mockResolvedValue(patterns)

    const req = makeSyncRequest('node_C')
    const count = await responder.handleSyncRequest(req)

    expect(count).toBe(50)
    const response = mqtt.publish.mock.calls[0][1]
    expect(response.patterns).toHaveLength(50)
  })

  it('sends empty patterns array when node has everything', async () => {
    const patterns = [makePattern('p1', 'hash_1'), makePattern('p2', 'hash_2')]
    store.listByStatus.mockResolvedValue(patterns)

    const bf = new BloomFilter(1024, 3)
    bf.add('hash_1')
    bf.add('hash_2')
    const req = makeSyncRequest('node_D', bf.serialize())

    const count = await responder.handleSyncRequest(req)

    expect(count).toBe(0)
    const response = mqtt.publish.mock.calls[0][1]
    expect(response.patterns).toHaveLength(0)
  })

  it('sends empty patterns array when store is empty', async () => {
    store.listByStatus.mockResolvedValue([])

    const req = makeSyncRequest('node_E')
    const count = await responder.handleSyncRequest(req)

    expect(count).toBe(0)
    const response = mqtt.publish.mock.calls[0][1]
    expect(response.patterns).toHaveLength(0)
  })

  it('includes merkle root and epoch in response', async () => {
    store.listByStatus.mockResolvedValue([])
    lifecycle.computeMerkleRoot.mockResolvedValue({ root: 'merkle_xyz', count: 42 })

    const req = makeSyncRequest('node_F')
    await responder.handleSyncRequest(req)

    const response = mqtt.publish.mock.calls[0][1]
    expect(response.merkleRoot).toBe('merkle_xyz')
    expect(response.epoch).toBe(42)
  })

  it('publishes to correct node inbox topic', async () => {
    store.listByStatus.mockResolvedValue([])

    const req = makeSyncRequest('node_test_123')
    await responder.handleSyncRequest(req)

    expect(mqtt.publish.mock.calls[0][0]).toBe('hume/node/node_test_123/inbox')
  })

  it('response patterns include only needed fields', async () => {
    const patterns = [makePattern('p1', 'hash_1')]
    store.listByStatus.mockResolvedValue(patterns)

    const req = makeSyncRequest('node_G')
    await responder.handleSyncRequest(req)

    const response = mqtt.publish.mock.calls[0][1]
    const p = response.patterns[0]
    expect(p).toHaveProperty('id')
    expect(p).toHaveProperty('contentHash')
    expect(p).toHaveProperty('content')
    expect(p).toHaveProperty('category')
    expect(p).toHaveProperty('weight')
    // Should not leak internal fields
    expect(p).not.toHaveProperty('status')
    expect(p).not.toHaveProperty('proposerNodeId')
    expect(p).not.toHaveProperty('votesFor')
  })
})
