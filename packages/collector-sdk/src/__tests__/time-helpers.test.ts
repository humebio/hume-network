import { describe, it, expect } from 'vitest'
import { detectTimeOfDay } from '../time-helpers.js'

describe('detectTimeOfDay', () => {
  it('returns morning for 06:00-11:59', () => {
    expect(detectTimeOfDay(new Date('2025-01-01T06:00:00'))).toBe('morning')
    expect(detectTimeOfDay(new Date('2025-01-01T09:30:00'))).toBe('morning')
    expect(detectTimeOfDay(new Date('2025-01-01T11:59:00'))).toBe('morning')
  })

  it('returns afternoon for 12:00-17:59', () => {
    expect(detectTimeOfDay(new Date('2025-01-01T12:00:00'))).toBe('afternoon')
    expect(detectTimeOfDay(new Date('2025-01-01T15:00:00'))).toBe('afternoon')
    expect(detectTimeOfDay(new Date('2025-01-01T17:59:00'))).toBe('afternoon')
  })

  it('returns evening for 18:00-22:59', () => {
    expect(detectTimeOfDay(new Date('2025-01-01T18:00:00'))).toBe('evening')
    expect(detectTimeOfDay(new Date('2025-01-01T20:30:00'))).toBe('evening')
    expect(detectTimeOfDay(new Date('2025-01-01T22:59:00'))).toBe('evening')
  })

  it('returns night for 23:00-05:59', () => {
    expect(detectTimeOfDay(new Date('2025-01-01T23:00:00'))).toBe('night')
    expect(detectTimeOfDay(new Date('2025-01-01T02:00:00'))).toBe('night')
    expect(detectTimeOfDay(new Date('2025-01-01T05:59:00'))).toBe('night')
  })

  it('handles boundary at 06:00 (morning start)', () => {
    expect(detectTimeOfDay(new Date('2025-01-01T05:59:59'))).toBe('night')
    expect(detectTimeOfDay(new Date('2025-01-01T06:00:00'))).toBe('morning')
  })
})
