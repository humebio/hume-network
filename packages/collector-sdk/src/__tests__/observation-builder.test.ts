import { describe, it, expect } from 'vitest'
import { observe, ObservationBuilder } from '../observation-builder.js'

describe('ObservationBuilder', () => {
  it('builds a complete observation', () => {
    const obs = observe()
      .category('developer')
      .time('morning')
      .activity('coding')
      .action('workflow', 'split screen layout')
      .outcome('focus', '+20min deep work')
      .build()

    expect(obs.category).toBe('developer')
    expect(obs.context.time).toBe('morning')
    expect(obs.context.activity).toBe('coding')
    expect(obs.action.type).toBe('workflow')
    expect(obs.action.description).toBe('split screen layout')
    expect(obs.outcome.metric).toBe('focus')
    expect(obs.outcome.change).toBe('+20min deep work')
    expect(obs.timestamp).toBeTruthy()
  })

  it('sets custom timestamp from Date', () => {
    const date = new Date('2025-06-15T10:30:00Z')
    const obs = observe()
      .timestamp(date)
      .category('productivity')
      .activity('planning')
      .action('habit', 'morning review')
      .outcome('clarity', '+1 session')
      .build()

    expect(obs.timestamp).toBe('2025-06-15T10:30:00.000Z')
  })

  it('sets custom timestamp from string', () => {
    const obs = observe()
      .timestamp('2025-06-15T10:30:00Z')
      .category('productivity')
      .activity('planning')
      .action('habit', 'morning review')
      .outcome('clarity', '+1 session')
      .build()

    expect(obs.timestamp).toBe('2025-06-15T10:30:00Z')
  })

  it('auto-detects time of day', () => {
    const morning = new Date('2025-06-15T08:00:00')
    const obs = observe()
      .autoTime(morning)
      .category('developer')
      .activity('coding')
      .action('workflow', 'test')
      .outcome('focus', '+1')
      .build()

    expect(obs.context.time).toBe('morning')
  })

  it('includes optional state', () => {
    const obs = observe()
      .category('developer')
      .time('afternoon')
      .activity('debugging')
      .state('frustrated')
      .action('tool', 'debugger attached')
      .outcome('bug_fix', 'resolved in 15min')
      .build()

    expect(obs.context.state).toBe('frustrated')
  })

  it('includes optional action params', () => {
    const obs = observe()
      .category('developer')
      .time('evening')
      .activity('coding')
      .action('command', 'git commit', { files: 3, insertions: 42 })
      .outcome('commits', '+1')
      .build()

    expect(obs.action.params).toEqual({ files: 3, insertions: 42 })
  })

  it('omits state when not set', () => {
    const obs = observe()
      .category('developer')
      .time('morning')
      .activity('coding')
      .action('workflow', 'test')
      .outcome('focus', '+1')
      .build()

    expect(obs.context.state).toBeUndefined()
  })

  it('omits action params when not set', () => {
    const obs = observe()
      .category('developer')
      .time('morning')
      .activity('coding')
      .action('workflow', 'test')
      .outcome('focus', '+1')
      .build()

    expect(obs.action.params).toBeUndefined()
  })

  it('throws if category missing', () => {
    expect(() =>
      observe().activity('coding').action('workflow', 'test').outcome('x', 'y').build()
    ).toThrow('category is required')
  })

  it('throws if activity missing', () => {
    expect(() =>
      observe().category('developer').action('workflow', 'test').outcome('x', 'y').build()
    ).toThrow('activity is required')
  })

  it('throws if action missing', () => {
    expect(() =>
      observe().category('developer').activity('coding').outcome('x', 'y').build()
    ).toThrow('action')
  })

  it('throws if outcome missing', () => {
    expect(() =>
      observe().category('developer').activity('coding').action('workflow', 'test').build()
    ).toThrow('outcome')
  })
})
