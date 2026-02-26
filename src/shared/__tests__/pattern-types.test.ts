import { describe, it, expect } from 'vitest'
import type { Pattern, PatternContent, PatternCategory, PatternStatus } from '../pattern-types.js'
import { PATTERN_CATEGORIES } from '../pattern-types.js'

describe('pattern-types', () => {
  it('exports all pattern categories', () => {
    expect(PATTERN_CATEGORIES).toEqual([
      'productivity',
      'developer',
      'trading',
      'automation',
      'tools',
    ])
  })

  it('constructs valid PatternContent', () => {
    const content: PatternContent = {
      context: { time: 'morning', activity: 'coding', state: 'focused' },
      action: { type: 'workflow', description: 'split screen IDE + terminal' },
      outcome: { metric: 'focus_duration', change: '+25min', confidence: 0.8 },
    }
    expect(content.context.time).toBe('morning')
    expect(content.action.type).toBe('workflow')
    expect(content.outcome.confidence).toBe(0.8)
  })

  it('constructs valid Pattern', () => {
    const pattern: Pattern = {
      id: 'pat_001',
      content: {
        context: { time: 'evening', activity: 'trading' },
        action: { type: 'tool', description: 'check momentum indicator' },
        outcome: { metric: 'win_rate', change: '+12%', confidence: 0.65 },
      },
      category: 'trading',
      contentHash: 'abc123',
      status: 'proposed',
      weight: 0,
      proposerNodeId: 'node_xyz',
      localConfidence: 0.65,
      localObservations: 7,
      votesFor: 0,
      votesAgainst: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    expect(pattern.status).toBe('proposed')
    expect(pattern.weight).toBe(0)
  })

  it('allows all pattern statuses', () => {
    const statuses: PatternStatus[] = [
      'proposed',
      'validating',
      'validated',
      'rejected',
      'expired',
    ]
    expect(statuses).toHaveLength(5)
  })

  it('allows all pattern categories', () => {
    const cats: PatternCategory[] = [
      'productivity',
      'developer',
      'trading',
      'automation',
      'tools',
    ]
    expect(cats).toHaveLength(5)
  })

  it('allows optional fields in context and action', () => {
    const content: PatternContent = {
      context: { time: 'night', activity: 'automation' },
      action: {
        type: 'command',
        description: 'run backup script',
        params: { path: '/backups', schedule: 'daily' },
      },
      outcome: { metric: 'data_safety', change: 'improved', confidence: 0.9 },
    }
    expect(content.context.state).toBeUndefined()
    expect(content.action.params).toBeDefined()
    expect(content.action.params!['path']).toBe('/backups')
  })
})
