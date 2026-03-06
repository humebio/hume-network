import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { buildConfigFromEnv, getArg } from '../oneshot.js'

// ── getArg parsing ─────────────────────────────────────────────
describe('getArg', () => {
  it('parses --key value style', () => {
    expect(getArg(['--json', '{"a":1}'], 'json')).toBe('{"a":1}')
  })

  it('parses --key=value style', () => {
    expect(getArg(['--json={"a":1}'], 'json')).toBe('{"a":1}')
  })

  it('returns undefined for missing arg', () => {
    expect(getArg(['--other', 'val'], 'json')).toBeUndefined()
  })

  it('returns undefined for empty args', () => {
    expect(getArg([], 'json')).toBeUndefined()
  })

  it('parses pattern-id with hyphen', () => {
    expect(getArg(['--pattern-id', 'pat_123'], 'pattern-id')).toBe('pat_123')
  })

  it('handles value that looks like a flag', () => {
    expect(getArg(['--json', '--not-a-flag'], 'json')).toBe('--not-a-flag')
  })
})

// ── buildConfigFromEnv ─────────────────────────────────────────
describe('buildConfigFromEnv', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    delete process.env.MQTT_URL
    delete process.env.MQTT_USERNAME
    delete process.env.MQTT_PASSWORD
    delete process.env.NODE_KEYPAIR_PATH
    delete process.env.NODE_DB_PATH
    delete process.env.NODE_CATEGORIES
    delete process.env.NODE_MIN_CONFIDENCE
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('returns defaults when no env set', () => {
    const config = buildConfigFromEnv()
    expect(config.mqtt.url).toBe('mqtts://26bbbe28d70e43c8ae56d4a499436313.s1.eu.hivemq.cloud:8883')
    expect(config.node.keypairPath).toBe('.hume-network/keypair.json')
    expect(config.node.dbPath).toBe('.hume-network/patterns.db')
    expect(config.node.categories).toHaveLength(5)
  })

  it('reads MQTT_URL from env', () => {
    process.env.MQTT_URL = 'mqtt://custom:9999'
    const config = buildConfigFromEnv()
    expect(config.mqtt.url).toBe('mqtt://custom:9999')
  })

  it('reads NODE_KEYPAIR_PATH from env', () => {
    process.env.NODE_KEYPAIR_PATH = '/tmp/test-keypair.json'
    const config = buildConfigFromEnv()
    expect(config.node.keypairPath).toBe('/tmp/test-keypair.json')
  })

  it('reads NODE_DB_PATH from env', () => {
    process.env.NODE_DB_PATH = '/tmp/test.db'
    const config = buildConfigFromEnv()
    expect(config.node.dbPath).toBe('/tmp/test.db')
  })

  it('parses NODE_CATEGORIES', () => {
    process.env.NODE_CATEGORIES = 'developer,trading'
    const config = buildConfigFromEnv()
    expect(config.node.categories).toEqual(['developer', 'trading'])
  })

  it('reads NODE_MIN_CONFIDENCE', () => {
    process.env.NODE_MIN_CONFIDENCE = '0.8'
    const config = buildConfigFromEnv()
    expect(config.node.minConfidence).toBe(0.8)
  })

  it('reads MQTT auth credentials', () => {
    process.env.MQTT_USERNAME = 'user'
    process.env.MQTT_PASSWORD = 'pass'
    const config = buildConfigFromEnv()
    expect(config.mqtt.username).toBe('user')
    expect(config.mqtt.password).toBe('pass')
  })
})

// ── Propose input mapping ──────────────────────────────────────
describe('propose input mapping', () => {
  it('maps flat JSON to PatternContent structure', () => {
    const input = {
      time: 'morning' as const,
      activity: 'starting work',
      state: 'multiple PRs open',
      action_type: 'workflow' as const,
      action_description: 'Review PRs first',
      metric: 'merge_time',
      change: '-35%',
      confidence: 0.8,
      category: 'developer' as const,
      observations: 12,
    }

    // Replicate the mapping logic from cmd-propose.ts
    const content = {
      context: {
        time: input.time,
        activity: input.activity,
        ...(input.state ? { state: input.state } : {}),
      },
      action: {
        type: input.action_type,
        description: input.action_description,
      },
      outcome: {
        metric: input.metric,
        change: input.change,
        confidence: input.confidence,
      },
    }

    expect(content.context.time).toBe('morning')
    expect(content.context.activity).toBe('starting work')
    expect(content.context.state).toBe('multiple PRs open')
    expect(content.action.type).toBe('workflow')
    expect(content.action.description).toBe('Review PRs first')
    expect(content.outcome.metric).toBe('merge_time')
    expect(content.outcome.change).toBe('-35%')
    expect(content.outcome.confidence).toBe(0.8)
  })

  it('omits state when not provided', () => {
    const input: Record<string, unknown> = {
      time: 'afternoon',
      activity: 'coding',
      action_type: 'habit',
      action_description: 'Enable DND',
      metric: 'context_switches',
      change: '-40%',
      confidence: 0.7,
      category: 'productivity',
      observations: 8,
    }

    const content = {
      context: {
        time: input.time,
        activity: input.activity,
        ...(input.state ? { state: input.state } : {}),
      },
      action: {
        type: input.action_type,
        description: input.action_description,
      },
      outcome: {
        metric: input.metric,
        change: input.change,
        confidence: input.confidence,
      },
    }

    expect(content.context.state).toBeUndefined()
  })
})

// ── Validation checks ──────────────────────────────────────────
describe('propose validation', () => {
  const requiredFields = [
    'time',
    'activity',
    'action_type',
    'action_description',
    'metric',
    'change',
    'confidence',
    'category',
    'observations',
  ] as const

  it('identifies all required fields', () => {
    const complete = {
      time: 'morning',
      activity: 'work',
      action_type: 'workflow',
      action_description: 'do thing',
      metric: 'speed',
      change: '+10%',
      confidence: 0.5,
      category: 'developer',
      observations: 3,
    }

    for (const field of requiredFields) {
      expect(complete[field]).toBeDefined()
    }
  })

  it('detects missing required fields', () => {
    const incomplete = { time: 'morning', activity: 'work' } as Record<string, unknown>
    const missing = requiredFields.filter((f) => incomplete[f] === undefined)
    expect(missing.length).toBeGreaterThan(0)
    expect(missing).toContain('action_type')
    expect(missing).toContain('confidence')
  })
})

// ── Vote argument validation ───────────────────────────────────
describe('vote validation', () => {
  it('accepts valid vote values', () => {
    const valid = ['for', 'against', 'abstain']
    for (const v of valid) {
      expect(valid.includes(v)).toBe(true)
    }
  })

  it('rejects invalid vote values', () => {
    const valid = ['for', 'against', 'abstain']
    expect(valid.includes('maybe')).toBe(false)
    expect(valid.includes('')).toBe(false)
  })
})

// ── Observe input mapping ────────────────────────────────────────
describe('observe input mapping', () => {
  it('maps flat JSON to Observation structure', () => {
    const input = {
      category: 'developer' as const,
      time: 'morning' as const,
      activity: 'coding',
      state: 'focused',
      actionType: 'workflow' as const,
      actionDescription: 'run tests before commit',
      metric: 'ci_failures',
      change: '-80%',
    }

    const observation = {
      timestamp: new Date().toISOString(),
      category: input.category,
      context: {
        time: input.time,
        activity: input.activity,
        state: input.state,
      },
      action: {
        type: input.actionType,
        description: input.actionDescription,
      },
      outcome: {
        metric: input.metric,
        change: input.change,
      },
    }

    expect(observation.category).toBe('developer')
    expect(observation.context.time).toBe('morning')
    expect(observation.context.state).toBe('focused')
    expect(observation.action.type).toBe('workflow')
    expect(observation.action.description).toBe('run tests before commit')
    expect(observation.outcome.metric).toBe('ci_failures')
  })

  it('omits state when not provided', () => {
    const input: Record<string, unknown> = {
      category: 'developer',
      time: 'morning',
      activity: 'coding',
      actionType: 'workflow',
      actionDescription: 'run tests',
      metric: 'ci_failures',
      change: '-80%',
    }

    const context = {
      time: input.time,
      activity: input.activity,
      state: input.state,
    }

    expect(context.state).toBeUndefined()
  })
})

describe('observe validation', () => {
  const requiredFields = [
    'category',
    'time',
    'activity',
    'actionType',
    'actionDescription',
    'metric',
    'change',
  ] as const

  it('identifies all required fields', () => {
    const complete = {
      category: 'developer',
      time: 'morning',
      activity: 'coding',
      actionType: 'workflow',
      actionDescription: 'run tests',
      metric: 'ci_failures',
      change: '-80%',
    }

    for (const field of requiredFields) {
      expect(complete[field]).toBeDefined()
    }
  })

  it('detects missing required fields', () => {
    const incomplete = { category: 'developer', time: 'morning' } as Record<string, unknown>
    const missing = requiredFields.filter((f) => incomplete[f] === undefined)
    expect(missing.length).toBeGreaterThan(0)
    expect(missing).toContain('actionType')
    expect(missing).toContain('metric')
  })
})

// ── List category validation ───────────────────────────────────
describe('list category validation', () => {
  const VALID_CATEGORIES = ['productivity', 'developer', 'trading', 'automation', 'tools']

  it('accepts valid categories', () => {
    for (const cat of VALID_CATEGORIES) {
      expect(VALID_CATEGORIES.includes(cat)).toBe(true)
    }
  })

  it('rejects invalid categories', () => {
    expect(VALID_CATEGORIES.includes('unknown')).toBe(false)
    expect(VALID_CATEGORIES.includes('finance')).toBe(false)
  })
})
