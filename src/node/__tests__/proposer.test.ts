import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PatternProposer } from '../proposer.js'
import { generateKeypair, getIdentity } from '../../crypto/keys.js'
import type { PatternContent } from '../../shared/pattern-types.js'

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
  const store = new Map<string, unknown>()
  return {
    getByHash: vi.fn((hash: string) => store.get(hash) ?? null),
    upsert: vi.fn((p: any) => store.set(p.contentHash, p)),
    get: vi.fn(),
    list: vi.fn(() => []),
    getAllHashes: vi.fn(() => []),
    count: vi.fn(() => 0),
    delete: vi.fn(),
    close: vi.fn(),
  } as any
}

const content: PatternContent = {
  context: { time: 'morning', activity: 'coding' },
  action: { type: 'workflow', description: 'split screen' },
  outcome: { metric: 'focus', change: '+20min', confidence: 0.8 },
}

describe('PatternProposer', () => {
  let proposer: PatternProposer
  let mqtt: ReturnType<typeof makeMockMqtt>
  let cache: ReturnType<typeof makeMockCache>

  beforeEach(() => {
    const kp = generateKeypair()
    const identity = getIdentity(kp)
    mqtt = makeMockMqtt()
    cache = makeMockCache()
    proposer = new PatternProposer(mqtt, cache, identity, kp, {
      minConfidence: 0.5,
      minObservations: 3,
    })
  })

  it('publishes a propose message', async () => {
    const result = await proposer.propose(content, 'developer', 5)
    expect(result.hash).toBeTruthy()
    expect(result.reason).toBeUndefined()
    expect(mqtt.publish).toHaveBeenCalledTimes(1)
    expect(mqtt.publish.mock.calls[0][0]).toBe('hume/patterns/propose')
  })

  it('rejects low confidence', async () => {
    const lowConf: PatternContent = {
      ...content,
      outcome: { ...content.outcome, confidence: 0.3 },
    }
    const result = await proposer.propose(lowConf, 'developer', 5)
    expect(result.hash).toBeNull()
    expect(result.reason).toContain('confidence')
    expect(mqtt.publish).not.toHaveBeenCalled()
  })

  it('rejects low observation count', async () => {
    const result = await proposer.propose(content, 'developer', 1)
    expect(result.hash).toBeNull()
    expect(result.reason).toContain('observations')
    expect(mqtt.publish).not.toHaveBeenCalled()
  })

  it('rejects duplicate content hash', async () => {
    await proposer.propose(content, 'developer', 5)
    cache.getByHash.mockReturnValue({ id: 'exists' })
    const result = await proposer.propose(content, 'developer', 5)
    expect(result.hash).toBeNull()
    expect(result.reason).toContain('duplicate')
  })

  it('rejects when MQTT not connected', async () => {
    mqtt.connected = false
    const result = await proposer.propose(content, 'developer', 5)
    expect(result.hash).toBeNull()
    expect(result.reason).toContain('MQTT not connected')
    expect(mqtt.publish).not.toHaveBeenCalled()
  })

  it('publishes a vote message', async () => {
    await proposer.vote('pat_001', 'for', 3)
    expect(mqtt.publish).toHaveBeenCalledTimes(1)
    expect(mqtt.publish.mock.calls[0][0]).toBe('hume/patterns/vote')
  })

  it('includes signature in propose message', async () => {
    await proposer.propose(content, 'developer', 5)
    const msg = mqtt.publish.mock.calls[0][1]
    expect(msg.signature).toBeTruthy()
    expect(msg.signature).not.toBe('')
  })
})
