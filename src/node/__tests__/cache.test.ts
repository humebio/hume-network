import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, unlinkSync } from 'node:fs'
import { PatternCache, type CachedPattern } from '../cache.js'
import type { PatternContent, PatternCategory } from '../../shared/pattern-types.js'

const TEST_DB = '/tmp/hume-network-test-cache.db'

function makePattern(id: string, category: PatternCategory = 'developer'): CachedPattern {
  const content: PatternContent = {
    context: { time: 'morning', activity: 'coding' },
    action: { type: 'workflow', description: `pattern-${id}` },
    outcome: { metric: 'speed', change: '+10%', confidence: 0.8 },
  }
  return {
    id,
    contentHash: `hash_${id}`,
    content,
    category,
    weight: 5,
    syncedAt: new Date().toISOString(),
  }
}

describe('PatternCache', () => {
  let cache: PatternCache

  beforeEach(() => {
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB)
    cache = new PatternCache(TEST_DB)
  })

  afterEach(() => {
    cache.close()
    if (existsSync(TEST_DB)) unlinkSync(TEST_DB)
  })

  it('starts empty', () => {
    expect(cache.count()).toBe(0)
    expect(cache.list()).toEqual([])
  })

  it('upserts and retrieves a pattern', () => {
    const p = makePattern('p1')
    cache.upsert(p)
    const got = cache.get('p1')
    expect(got).not.toBeNull()
    expect(got!.id).toBe('p1')
    expect(got!.content.action.description).toBe('pattern-p1')
  })

  it('upserts updates existing pattern', () => {
    cache.upsert(makePattern('p1'))
    const updated = { ...makePattern('p1'), weight: 99 }
    cache.upsert(updated)
    expect(cache.get('p1')!.weight).toBe(99)
    expect(cache.count()).toBe(1)
  })

  it('gets by content hash', () => {
    cache.upsert(makePattern('p1'))
    expect(cache.getByHash('hash_p1')).not.toBeNull()
    expect(cache.getByHash('nonexistent')).toBeNull()
  })

  it('lists by category', () => {
    cache.upsert(makePattern('p1', 'developer'))
    cache.upsert(makePattern('p2', 'trading'))
    cache.upsert(makePattern('p3', 'developer'))
    expect(cache.list('developer')).toHaveLength(2)
    expect(cache.list('trading')).toHaveLength(1)
  })

  it('lists all patterns sorted by weight', () => {
    cache.upsert({ ...makePattern('p1'), weight: 10 })
    cache.upsert({ ...makePattern('p2'), weight: 20 })
    cache.upsert({ ...makePattern('p3'), weight: 5 })
    const all = cache.list()
    expect(all).toHaveLength(3)
    expect(all[0].weight).toBe(20)
    expect(all[2].weight).toBe(5)
  })

  it('gets all content hashes', () => {
    cache.upsert(makePattern('p1'))
    cache.upsert(makePattern('p2'))
    const hashes = cache.getAllHashes()
    expect(hashes).toContain('hash_p1')
    expect(hashes).toContain('hash_p2')
  })

  it('deletes a pattern', () => {
    cache.upsert(makePattern('p1'))
    cache.delete('p1')
    expect(cache.get('p1')).toBeNull()
    expect(cache.count()).toBe(0)
  })

  it('persists across instances', () => {
    cache.upsert(makePattern('p1'))
    cache.close()
    const cache2 = new PatternCache(TEST_DB)
    expect(cache2.get('p1')).not.toBeNull()
    cache2.close()
  })
})
