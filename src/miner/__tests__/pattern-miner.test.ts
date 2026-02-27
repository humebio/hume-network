import { describe, it, expect, vi } from 'vitest'
import { PatternMiner } from '../pattern-miner.js'
import type { Observation } from '../miner-types.js'

function makeObservation(overrides: Partial<Observation> = {}): Observation {
  return {
    timestamp: new Date().toISOString(),
    category: 'developer',
    context: { time: 'morning', activity: 'coding' },
    action: { type: 'workflow', description: 'run tests before commit' },
    outcome: { metric: 'ci_failures', change: '-80%' },
    ...overrides,
  }
}

describe('PatternMiner', () => {
  it('starts empty', () => {
    const miner = new PatternMiner()
    expect(miner.size).toBe(0)
    expect(miner.getPatterns()).toEqual([])
  })

  it('ingests an observation and creates a pattern', () => {
    const miner = new PatternMiner()
    const obs = makeObservation()
    const pattern = miner.ingest(obs)

    expect(pattern.contentHash).toBeTruthy()
    expect(pattern.observations).toBe(1)
    expect(pattern.category).toBe('developer')
    expect(pattern.proposed).toBe(false)
    expect(miner.size).toBe(1)
  })

  it('groups identical observations into one pattern', () => {
    const miner = new PatternMiner()
    const obs = makeObservation()

    miner.ingest(obs)
    miner.ingest(obs)
    miner.ingest(obs)

    expect(miner.size).toBe(1)
    const pattern = miner.getPatterns()[0]
    expect(pattern.observations).toBe(3)
  })

  it('creates separate patterns for different actions', () => {
    const miner = new PatternMiner()

    miner.ingest(makeObservation({
      action: { type: 'workflow', description: 'run tests' },
    }))
    miner.ingest(makeObservation({
      action: { type: 'command', description: 'lint code' },
    }))

    expect(miner.size).toBe(2)
  })

  it('increases confidence with more observations', () => {
    const miner = new PatternMiner()
    const obs = makeObservation()

    const p1 = miner.ingest(obs)
    const conf1 = p1.confidence

    miner.ingest(obs)
    const conf2 = miner.getPattern(p1.contentHash)!.confidence

    miner.ingest(obs)
    const conf3 = miner.getPattern(p1.contentHash)!.confidence

    expect(conf2).toBeGreaterThan(conf1)
    expect(conf3).toBeGreaterThan(conf2)
  })

  it('caps confidence at 1.0', () => {
    const miner = new PatternMiner({ maxObservations: 5 })
    const obs = makeObservation()

    for (let i = 0; i < 100; i++) miner.ingest(obs)

    const pattern = miner.getPattern(miner.getPatterns()[0].contentHash)!
    expect(pattern.confidence).toBeLessThanOrEqual(1.0)
  })

  it('emits pattern:new on first observation', () => {
    const miner = new PatternMiner()
    const handler = vi.fn()
    miner.on('pattern:new', handler)

    miner.ingest(makeObservation())

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0][0].observations).toBe(1)
  })

  it('emits pattern:updated on subsequent observations', () => {
    const miner = new PatternMiner()
    const handler = vi.fn()
    miner.on('pattern:updated', handler)

    const obs = makeObservation()
    miner.ingest(obs) // first — no update event
    miner.ingest(obs) // second — update event

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0][0].observations).toBe(2)
  })

  it('emits pattern:ready when thresholds are met', () => {
    const miner = new PatternMiner({ minObservations: 3, minConfidence: 0, maxObservations: 20 })
    const handler = vi.fn()
    miner.on('pattern:ready', handler)

    const obs = makeObservation()
    miner.ingest(obs) // 1
    miner.ingest(obs) // 2
    expect(handler).not.toHaveBeenCalled()

    miner.ingest(obs) // 3 — threshold met
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('does not emit pattern:ready again after markProposed', () => {
    const miner = new PatternMiner({ minObservations: 2, minConfidence: 0, maxObservations: 20 })
    const handler = vi.fn()
    miner.on('pattern:ready', handler)

    const obs = makeObservation()
    miner.ingest(obs)
    miner.ingest(obs) // ready fired
    expect(handler).toHaveBeenCalledTimes(1)

    const hash = miner.getPatterns()[0].contentHash
    miner.markProposed(hash)

    miner.ingest(obs) // should NOT fire ready again
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('getReadyPatterns returns only unproposed ready patterns', () => {
    const miner = new PatternMiner({ minObservations: 2, minConfidence: 0, maxObservations: 20 })

    const obs1 = makeObservation({ action: { type: 'workflow', description: 'action-a' } })
    const obs2 = makeObservation({ action: { type: 'workflow', description: 'action-b' } })

    // obs1: 3 observations — ready
    miner.ingest(obs1)
    miner.ingest(obs1)
    miner.ingest(obs1)

    // obs2: 1 observation — not ready
    miner.ingest(obs2)

    expect(miner.getReadyPatterns()).toHaveLength(1)

    // mark obs1 as proposed
    miner.markProposed(miner.getReadyPatterns()[0].contentHash)
    expect(miner.getReadyPatterns()).toHaveLength(0)
  })

  it('tracks firstSeen and lastSeen timestamps', () => {
    const miner = new PatternMiner()
    const early = '2025-01-01T08:00:00.000Z'
    const late = '2025-01-01T17:00:00.000Z'

    miner.ingest(makeObservation({ timestamp: early }))
    miner.ingest(makeObservation({ timestamp: late }))

    const pattern = miner.getPatterns()[0]
    expect(pattern.firstSeen).toBe(early)
    expect(pattern.lastSeen).toBe(late)
  })

  it('sets outcome.confidence on the PatternContent', () => {
    const miner = new PatternMiner()
    const obs = makeObservation()

    const pattern = miner.ingest(obs)
    expect(pattern.content.outcome.confidence).toBe(pattern.confidence)

    miner.ingest(obs)
    const updated = miner.getPattern(pattern.contentHash)!
    expect(updated.content.outcome.confidence).toBe(updated.confidence)
  })
})
