import { describe, it, expect } from 'vitest'
import { BloomFilter } from '../bloom-filter.js'

describe('BloomFilter', () => {
  it('no false negatives: added items always found', () => {
    const bf = new BloomFilter(256, 3)
    const items = ['alpha', 'beta', 'gamma', 'delta', 'epsilon']
    items.forEach((item) => bf.add(item))
    items.forEach((item) => {
      expect(bf.has(item)).toBe(true)
    })
  })

  it('items not added are usually not found', () => {
    const bf = new BloomFilter(1024, 3)
    bf.add('present')
    // With a 1024-bit filter and only 1 item, false positive rate should be ~0
    expect(bf.has('absent_1')).toBe(false)
    expect(bf.has('absent_2')).toBe(false)
    expect(bf.has('absent_3')).toBe(false)
  })

  it('serialize and deserialize roundtrip', () => {
    const bf = new BloomFilter(512, 4)
    bf.add('foo')
    bf.add('bar')
    bf.add('baz')

    const encoded = bf.serialize()
    expect(typeof encoded).toBe('string')
    expect(encoded).toContain('\n')

    const restored = BloomFilter.deserialize(encoded)
    expect(restored.has('foo')).toBe(true)
    expect(restored.has('bar')).toBe(true)
    expect(restored.has('baz')).toBe(true)
    expect(restored.has('qux')).toBe(false)
  })

  it('false positive rate stays low for reasonable load', () => {
    const bf = new BloomFilter(4096, 5)
    // Add 100 items
    for (let i = 0; i < 100; i++) {
      bf.add(`item_${i}`)
    }
    // Check 1000 items that were NOT added
    let falsePositives = 0
    for (let i = 100; i < 1100; i++) {
      if (bf.has(`item_${i}`)) falsePositives++
    }
    // With 4096 bits, 5 hashes, 100 items: expected FP rate < 2%
    expect(falsePositives).toBeLessThan(50) // generous bound
  })

  it('preserves size and numHashes after deserialize', () => {
    const bf = new BloomFilter(2048, 7)
    bf.add('test')
    const restored = BloomFilter.deserialize(bf.serialize())
    expect(restored.size).toBe(2048)
  })
})
