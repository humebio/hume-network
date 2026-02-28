import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { DevCollector } from '../dev-collector.js'

describe('DevCollector', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('has correct metadata', () => {
    const collector = new DevCollector()

    expect(collector.metadata.id).toBe('dev')
    expect(collector.metadata.name).toBe('Developer Collector')
    expect(collector.metadata.category).toBe('developer')
  })

  it('checkPrerequisites returns true in a git repo', async () => {
    const collector = new DevCollector()
    const result = await collector.checkPrerequisites()
    expect(result).toBe(true)
  })

  it('checkPrerequisites returns false for invalid path', async () => {
    const collector = new DevCollector(undefined, { repoPath: '/tmp/nonexistent-repo' })
    const result = await collector.checkPrerequisites()
    expect(result).toBe(false)
  })

  it('starts and collects observations via sink', async () => {
    const collector = new DevCollector()
    const sink = vi.fn()

    await collector.start(sink)

    // Should have called sink with git + file observations
    expect(sink).toHaveBeenCalled()
    expect(collector.isRunning).toBe(true)

    await collector.stop()
    expect(collector.isRunning).toBe(false)
  })

  it('emits collector events', async () => {
    const collector = new DevCollector()
    const startHandler = vi.fn()
    const collectHandler = vi.fn()
    const stopHandler = vi.fn()

    collector.on('collector:started', startHandler)
    collector.on('collector:collected', collectHandler)
    collector.on('collector:stopped', stopHandler)

    await collector.start(vi.fn())
    expect(startHandler).toHaveBeenCalled()
    expect(collectHandler).toHaveBeenCalled()

    await collector.stop()
    expect(stopHandler).toHaveBeenCalled()
  })

  it('respects custom config', () => {
    const collector = new DevCollector({ intervalMs: 60000 })
    expect(collector.config.intervalMs).toBe(60000)
  })

  it('produces well-formed observations', async () => {
    const collector = new DevCollector()
    const observations: any[] = []
    const sink = vi.fn((obs) => observations.push(obs))

    await collector.start(sink)
    await collector.stop()

    // Each observation should have required fields
    for (const obs of observations) {
      expect(obs.timestamp).toBeTruthy()
      expect(obs.category).toBe('developer')
      expect(obs.context.time).toBeTruthy()
      expect(obs.context.activity).toBeTruthy()
      expect(obs.action.type).toBeTruthy()
      expect(obs.action.description).toBeTruthy()
      expect(obs.outcome.metric).toBeTruthy()
      expect(obs.outcome.change).toBeTruthy()
    }
  })
})
