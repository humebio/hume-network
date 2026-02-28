import { describe, it, expect } from 'vitest'
import { computeConfidence } from '../confidence-helpers.js'

describe('computeConfidence', () => {
  it('returns 0 for 0 observations', () => {
    expect(computeConfidence(0)).toBe(0)
  })

  it('returns 1.0 at maxObservations', () => {
    expect(computeConfidence(20, 20)).toBeCloseTo(1.0, 5)
  })

  it('returns 1.0 when exceeding maxObservations', () => {
    expect(computeConfidence(100, 20)).toBeCloseTo(1.0, 5)
  })

  it('grows logarithmically', () => {
    const c5 = computeConfidence(5, 20)
    const c10 = computeConfidence(10, 20)
    const c15 = computeConfidence(15, 20)

    // Monotonically increasing
    expect(c5).toBeLessThan(c10)
    expect(c10).toBeLessThan(c15)

    // Logarithmic: increments get smaller
    const delta1 = c10 - c5
    const delta2 = c15 - c10
    expect(delta2).toBeLessThan(delta1)
  })

  it('uses default maxObservations of 20', () => {
    const withDefault = computeConfidence(10)
    const withExplicit = computeConfidence(10, 20)
    expect(withDefault).toBe(withExplicit)
  })

  it('respects custom maxObservations', () => {
    const c10of20 = computeConfidence(10, 20)
    const c10of10 = computeConfidence(10, 10)
    // 10/10 = 1.0 ratio → full confidence
    expect(c10of10).toBeCloseTo(1.0, 5)
    expect(c10of20).toBeLessThan(c10of10)
  })
})
