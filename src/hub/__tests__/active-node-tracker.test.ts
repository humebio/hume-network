import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ActiveNodeTracker } from '../active-node-tracker.js'

describe('ActiveNodeTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts with zero active nodes', () => {
    const tracker = new ActiveNodeTracker()
    expect(tracker.getActiveCount()).toBe(0)
  })

  it('tracks a single node', () => {
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')
    expect(tracker.getActiveCount()).toBe(1)
  })

  it('tracks multiple unique nodes', () => {
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')
    tracker.track('node_2')
    tracker.track('node_3')
    expect(tracker.getActiveCount()).toBe(3)
  })

  it('deduplicates same node', () => {
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')
    tracker.track('node_1')
    tracker.track('node_1')
    expect(tracker.getActiveCount()).toBe(1)
  })

  it('prunes nodes after window expires', () => {
    const tracker = new ActiveNodeTracker({ windowMs: 10_000 })
    tracker.track('node_1')
    tracker.track('node_2')

    expect(tracker.getActiveCount()).toBe(2)

    // Advance past window
    vi.advanceTimersByTime(11_000)

    expect(tracker.getActiveCount()).toBe(0)
  })

  it('keeps recently active nodes, prunes old ones', () => {
    const tracker = new ActiveNodeTracker({ windowMs: 10_000 })

    tracker.track('node_old')
    vi.advanceTimersByTime(8_000)

    tracker.track('node_new')
    vi.advanceTimersByTime(3_000)

    // node_old: 11s ago → pruned
    // node_new: 3s ago → kept
    expect(tracker.getActiveCount()).toBe(1)
    expect(tracker.getActiveNodeIds()).toEqual(['node_new'])
  })

  it('refreshes timestamp on re-track', () => {
    const tracker = new ActiveNodeTracker({ windowMs: 10_000 })

    tracker.track('node_1')
    vi.advanceTimersByTime(8_000)

    // Re-track refreshes the timestamp
    tracker.track('node_1')
    vi.advanceTimersByTime(5_000)

    // 5s since last track, still within 10s window
    expect(tracker.getActiveCount()).toBe(1)
  })

  it('uses default 1h window', () => {
    const tracker = new ActiveNodeTracker()
    tracker.track('node_1')

    // 59 minutes — still active
    vi.advanceTimersByTime(59 * 60 * 1000)
    expect(tracker.getActiveCount()).toBe(1)

    // 2 more minutes — expired
    vi.advanceTimersByTime(2 * 60 * 1000)
    expect(tracker.getActiveCount()).toBe(0)
  })

  it('returns active node IDs', () => {
    const tracker = new ActiveNodeTracker()
    tracker.track('node_a')
    tracker.track('node_b')
    const ids = tracker.getActiveNodeIds()
    expect(ids).toContain('node_a')
    expect(ids).toContain('node_b')
    expect(ids).toHaveLength(2)
  })
})
