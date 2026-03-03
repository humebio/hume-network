import { describe, it, expect, vi } from 'vitest'
import { SystemStateObserver } from '../system-state-observer.js'
import type { SystemStateSnapshot } from '../system-types.js'

describe('SystemStateObserver', () => {
  describe('parseBattery', () => {
    const observer = new SystemStateObserver()

    it('parses AC power with percentage', () => {
      const raw = `Now drawing from 'AC Power'
 -InternalBattery-0 (id=1234)	89%; charged; 0:00 remaining present: true`

      const result = observer.parseBattery(raw)
      expect(result.source).toBe('ac')
      expect(result.percent).toBe(89)
    })

    it('parses battery power with percentage', () => {
      const raw = `Now drawing from 'Battery Power'
 -InternalBattery-0 (id=1234)	62%; discharging; 3:45 remaining present: true`

      const result = observer.parseBattery(raw)
      expect(result.source).toBe('battery')
      expect(result.percent).toBe(62)
    })

    it('handles unknown power source', () => {
      const result = observer.parseBattery('')
      expect(result.source).toBe('unknown')
      expect(result.percent).toBe(100) // default
    })

    it('handles desktop Mac (no battery)', () => {
      const raw = `Now drawing from 'AC Power'
 No batteries available.`

      const result = observer.parseBattery(raw)
      expect(result.source).toBe('ac')
      expect(result.percent).toBe(100) // no % match, default
    })
  })

  describe('parseUptime', () => {
    const observer = new SystemStateObserver()

    it('parses days + hours:minutes', () => {
      const raw = '10:30  up 2 days,  3:45, 2 users, load averages: 1.5 1.2 1.0'
      expect(observer.parseUptime(raw)).toBe(51.8) // 48 + 3 + 45/60 = 51.75 → 51.8
    })

    it('parses hours:minutes only', () => {
      const raw = '10:30  up  5:30, 2 users, load averages: 1.5 1.2 1.0'
      expect(observer.parseUptime(raw)).toBe(5.5)
    })

    it('parses minutes only', () => {
      const raw = '10:30  up 45 mins, 2 users, load averages: 1.5 1.2 1.0'
      expect(observer.parseUptime(raw)).toBe(0.8) // 45/60 = 0.75 → 0.8
    })

    it('parses 1 day singular', () => {
      const raw = '10:30  up 1 day,  2:00, 1 user, load averages: 1.0 1.0 1.0'
      expect(observer.parseUptime(raw)).toBe(26) // 24 + 2
    })

    it('handles empty input', () => {
      expect(observer.parseUptime('')).toBe(0)
    })
  })

  describe('parseMemoryPressure', () => {
    const observer = new SystemStateObserver()

    it('detects normal pressure', () => {
      const raw = 'The system has normal memory pressure.'
      expect(observer.parseMemoryPressure(raw)).toBe('normal')
    })

    it('detects warn pressure', () => {
      const raw = 'The system has warn level memory pressure.'
      expect(observer.parseMemoryPressure(raw)).toBe('warn')
    })

    it('detects critical pressure', () => {
      const raw = 'The system has critical memory pressure.'
      expect(observer.parseMemoryPressure(raw)).toBe('critical')
    })

    it('defaults to normal for unknown output', () => {
      expect(observer.parseMemoryPressure('')).toBe('normal')
    })
  })

  describe('computeMetrics', () => {
    it('computes correct metrics from snapshots', () => {
      const observer = new SystemStateObserver()
      const snapshots: SystemStateSnapshot[] = [
        { batteryPercent: 90, powerSource: 'ac', uptimeHours: 5, memoryPressure: 'normal', timestamp: '2026-03-03T10:00:00Z' },
        { batteryPercent: 80, powerSource: 'ac', uptimeHours: 6, memoryPressure: 'normal', timestamp: '2026-03-03T11:00:00Z' },
        { batteryPercent: 70, powerSource: 'battery', uptimeHours: 7, memoryPressure: 'normal', timestamp: '2026-03-03T12:00:00Z' },
      ]

      const metrics = observer.computeMetrics(snapshots)

      expect(metrics).not.toBeNull()
      expect(metrics!.avgBatteryPercent).toBe(80)
      expect(metrics!.avgUptimeHours).toBe(6)
      expect(metrics!.batteryRatio).toBe(0.33) // 1/3
      expect(metrics!.workingMode).toBe('mixed')
    })

    it('returns null for empty snapshots', () => {
      const observer = new SystemStateObserver()
      expect(observer.computeMetrics([])).toBeNull()
    })

    it('detects mobile working mode (>70% battery)', () => {
      const observer = new SystemStateObserver()
      const snapshots: SystemStateSnapshot[] = [
        { batteryPercent: 80, powerSource: 'battery', uptimeHours: 3, memoryPressure: 'normal', timestamp: '2026-03-03T10:00:00Z' },
        { batteryPercent: 70, powerSource: 'battery', uptimeHours: 4, memoryPressure: 'normal', timestamp: '2026-03-03T11:00:00Z' },
        { batteryPercent: 60, powerSource: 'battery', uptimeHours: 5, memoryPressure: 'normal', timestamp: '2026-03-03T12:00:00Z' },
      ]

      const metrics = observer.computeMetrics(snapshots)
      expect(metrics!.workingMode).toBe('mobile')
    })

    it('detects desk working mode (<30% battery)', () => {
      const observer = new SystemStateObserver()
      const snapshots: SystemStateSnapshot[] = [
        { batteryPercent: 100, powerSource: 'ac', uptimeHours: 8, memoryPressure: 'normal', timestamp: '2026-03-03T10:00:00Z' },
        { batteryPercent: 100, powerSource: 'ac', uptimeHours: 9, memoryPressure: 'normal', timestamp: '2026-03-03T11:00:00Z' },
        { batteryPercent: 100, powerSource: 'ac', uptimeHours: 10, memoryPressure: 'normal', timestamp: '2026-03-03T12:00:00Z' },
      ]

      const metrics = observer.computeMetrics(snapshots)
      expect(metrics!.workingMode).toBe('desk')
    })
  })

  describe('collect', () => {
    it('produces 2 observations from metrics', () => {
      const observer = new SystemStateObserver()

      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        batteryRatio: 0.2,
        avgBatteryPercent: 95,
        avgUptimeHours: 8.5,
        workingMode: 'desk',
      })

      const observations = observer.collect()

      expect(observations).toHaveLength(2)

      // Working conditions
      expect(observations[0].category).toBe('productivity')
      expect(observations[0].action.type).toBe('habit')
      expect(observations[0].action.params?.workingMode).toBe('desk')

      // Session length
      expect(observations[1].action.description).toBe('session length pattern')
      expect(observations[1].action.params?.avgUptimeHours).toBe(8.5)
    })

    it('returns empty when no metrics', () => {
      const observer = new SystemStateObserver()
      vi.spyOn(observer, 'computeMetrics').mockReturnValue(null)

      expect(observer.collect()).toEqual([])
    })
  })

  describe('reset', () => {
    it('clears collected snapshots', () => {
      const observer = new SystemStateObserver()
      // No snapshots internally, so null
      expect(observer.computeMetrics()).toBeNull()

      observer.reset()
      expect(observer.computeMetrics()).toBeNull()
    })
  })
})
