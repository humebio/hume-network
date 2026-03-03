import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SystemCollector } from '../system-collector.js'

describe('SystemCollector', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('has correct metadata', () => {
    const collector = new SystemCollector()

    expect(collector.metadata.id).toBe('system')
    expect(collector.metadata.name).toBe('System Collector')
    expect(collector.metadata.category).toBe('productivity')
    expect(collector.metadata.version).toBe('0.1.0')
  })

  it('checkPrerequisites returns true on macOS', async () => {
    const collector = new SystemCollector()
    const result = await collector.checkPrerequisites()

    // We're running on macOS in dev
    if (process.platform === 'darwin') {
      expect(result).toBe(true)
    } else {
      expect(result).toBe(false)
    }
  })

  it('respects custom config', () => {
    const collector = new SystemCollector({ intervalMs: 30000 })
    expect(collector.config.intervalMs).toBe(30000)
  })

  it('starts and stops correctly', async () => {
    const collector = new SystemCollector()
    const sink = vi.fn()

    // Skip if not macOS
    if (process.platform !== 'darwin') return

    await collector.start(sink)
    expect(collector.isRunning).toBe(true)

    await collector.stop()
    expect(collector.isRunning).toBe(false)
  })

  it('emits collector events', async () => {
    if (process.platform !== 'darwin') return

    const collector = new SystemCollector()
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

  it('produces well-formed observations', async () => {
    if (process.platform !== 'darwin') return

    const collector = new SystemCollector()
    const observations: any[] = []
    const sink = vi.fn((obs) => observations.push(obs))

    await collector.start(sink)
    await collector.stop()

    for (const obs of observations) {
      expect(obs.timestamp).toBeTruthy()
      expect(obs.category).toBeTruthy()
      expect(obs.context.time).toBeTruthy()
      expect(obs.context.activity).toBeTruthy()
      expect(obs.action.type).toBeTruthy()
      expect(obs.action.description).toBeTruthy()
      expect(obs.outcome.metric).toBeTruthy()
      expect(obs.outcome.change).toBeTruthy()
    }
  })

  it('does not start twice', async () => {
    if (process.platform !== 'darwin') return

    const collector = new SystemCollector()
    const sink = vi.fn()

    await collector.start(sink)
    await collector.start(sink) // second call should be no-op

    expect(collector.isRunning).toBe(true)

    await collector.stop()
  })
})
