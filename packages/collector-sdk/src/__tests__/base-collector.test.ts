import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { BaseCollector } from '../base-collector.js'
import type { Observation, CollectorMetadata } from '../collector-types.js'

const META: CollectorMetadata = {
  id: 'test-collector',
  name: 'Test Collector',
  version: '0.1.0',
  description: 'A test collector',
  category: 'developer',
}

const SAMPLE_OBS: Observation = {
  timestamp: new Date().toISOString(),
  category: 'developer',
  context: { time: 'morning', activity: 'coding' },
  action: { type: 'workflow', description: 'test action' },
  outcome: { metric: 'focus', change: '+10min' },
}

class TestCollector extends BaseCollector {
  prereqResult = true
  collectResult: Observation[] = [SAMPLE_OBS]

  async checkPrerequisites(): Promise<boolean> {
    return this.prereqResult
  }

  protected async doCollect(): Promise<Observation[]> {
    return this.collectResult
  }
}

describe('BaseCollector', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts and sends observations to sink', async () => {
    const collector = new TestCollector(META)
    const sink = vi.fn()

    await collector.start(sink)

    expect(collector.isRunning).toBe(true)
    expect(sink).toHaveBeenCalledWith(SAMPLE_OBS)
  })

  it('emits collector:started event', async () => {
    const collector = new TestCollector(META)
    const handler = vi.fn()
    collector.on('collector:started', handler)

    await collector.start(vi.fn())

    expect(handler).toHaveBeenCalledWith(META)
  })

  it('emits collector:collected with count', async () => {
    const collector = new TestCollector(META)
    const handler = vi.fn()
    collector.on('collector:collected', handler)

    await collector.start(vi.fn())

    expect(handler).toHaveBeenCalledWith(1, META)
  })

  it('collects periodically on timer', async () => {
    const collector = new TestCollector(META, { intervalMs: 1000 })
    const sink = vi.fn()

    await collector.start(sink)
    expect(sink).toHaveBeenCalledTimes(1) // initial

    await vi.advanceTimersByTimeAsync(1000)
    expect(sink).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1000)
    expect(sink).toHaveBeenCalledTimes(3)
  })

  it('stops and clears timer', async () => {
    const collector = new TestCollector(META, { intervalMs: 1000 })
    const sink = vi.fn()

    await collector.start(sink)
    await collector.stop()

    expect(collector.isRunning).toBe(false)

    await vi.advanceTimersByTimeAsync(5000)
    expect(sink).toHaveBeenCalledTimes(1) // only initial, no more
  })

  it('emits collector:stopped event', async () => {
    const collector = new TestCollector(META)
    const handler = vi.fn()
    collector.on('collector:stopped', handler)

    await collector.start(vi.fn())
    await collector.stop()

    expect(handler).toHaveBeenCalledWith(META)
  })

  it('throws if prerequisites not met', async () => {
    const collector = new TestCollector(META)
    collector.prereqResult = false

    await expect(collector.start(vi.fn())).rejects.toThrow('prerequisites not met')
  })

  it('emits collector:error on doCollect failure', async () => {
    const collector = new TestCollector(META, { intervalMs: 1000 })
    const errorHandler = vi.fn()
    collector.on('collector:error', errorHandler)

    await collector.start(vi.fn())

    // Make next collect fail
    collector.collectResult = null as any
    await vi.advanceTimersByTimeAsync(1000)

    expect(errorHandler).toHaveBeenCalled()
  })

  it('does not call sink when no observations returned', async () => {
    const collector = new TestCollector(META)
    collector.collectResult = []
    const sink = vi.fn()

    await collector.start(sink)

    expect(sink).not.toHaveBeenCalled()
  })

  it('merges config with defaults', () => {
    const collector = new TestCollector(META, { intervalMs: 10000 })

    expect(collector.config.intervalMs).toBe(10000)
    expect(collector.config.enabled).toBe(true) // from default
  })

  it('ignores duplicate start calls', async () => {
    const collector = new TestCollector(META)
    const sink = vi.fn()

    await collector.start(sink)
    await collector.start(sink) // should be ignored

    expect(sink).toHaveBeenCalledTimes(1)
  })
})
