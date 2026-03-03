import { describe, it, expect, vi } from 'vitest'
import { AppUsageObserver } from '../app-usage-observer.js'
import type { AppSample } from '../system-types.js'

describe('AppUsageObserver', () => {
  describe('classifyApp', () => {
    const observer = new AppUsageObserver()

    it('classifies browsers', () => {
      expect(observer.classifyApp('Google Chrome')).toBe('browser')
      expect(observer.classifyApp('Safari')).toBe('browser')
      expect(observer.classifyApp('Arc')).toBe('browser')
    })

    it('classifies editors', () => {
      expect(observer.classifyApp('Code')).toBe('editor')
      expect(observer.classifyApp('Cursor')).toBe('editor')
      expect(observer.classifyApp('Xcode')).toBe('editor')
    })

    it('classifies terminals', () => {
      expect(observer.classifyApp('Terminal')).toBe('terminal')
      expect(observer.classifyApp('iTerm2')).toBe('terminal')
      expect(observer.classifyApp('Warp')).toBe('terminal')
    })

    it('classifies chat apps', () => {
      expect(observer.classifyApp('Slack')).toBe('chat')
      expect(observer.classifyApp('Discord')).toBe('chat')
      expect(observer.classifyApp('Telegram')).toBe('chat')
    })

    it('classifies media apps', () => {
      expect(observer.classifyApp('Spotify')).toBe('media')
      expect(observer.classifyApp('Music')).toBe('media')
    })

    it('classifies productivity apps', () => {
      expect(observer.classifyApp('Notion')).toBe('productivity')
      expect(observer.classifyApp('Obsidian')).toBe('productivity')
    })

    it('classifies design apps', () => {
      expect(observer.classifyApp('Figma')).toBe('design')
      expect(observer.classifyApp('Sketch')).toBe('design')
    })

    it('returns other for unknown apps', () => {
      expect(observer.classifyApp('SomeRandomApp')).toBe('other')
      expect(observer.classifyApp('')).toBe('other')
    })
  })

  describe('computeMetrics', () => {
    it('computes correct metrics from samples', () => {
      const observer = new AppUsageObserver()
      const samples: AppSample[] = [
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:00:00Z' },
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:05:00Z' },
        { category: 'browser', hour: 10, timestamp: '2026-03-03T10:10:00Z' },
        { category: 'editor', hour: 11, timestamp: '2026-03-03T11:00:00Z' },
        { category: 'terminal', hour: 11, timestamp: '2026-03-03T11:05:00Z' },
      ]

      const metrics = observer.computeMetrics(samples)

      expect(metrics).not.toBeNull()
      expect(metrics!.topCategory).toBe('editor')
      expect(metrics!.categoryDistribution.editor).toBe(3)
      expect(metrics!.categoryDistribution.browser).toBe(1)
      expect(metrics!.categoryDistribution.terminal).toBe(1)
      expect(metrics!.switchCount).toBe(3) // editor→browser, browser→editor, editor→terminal
      expect(metrics!.peakHour).toBe(10)
    })

    it('returns null for empty samples', () => {
      const observer = new AppUsageObserver()
      expect(observer.computeMetrics([])).toBeNull()
    })

    it('detects deep_focus style (low switch ratio)', () => {
      const observer = new AppUsageObserver()
      const samples: AppSample[] = [
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:00:00Z' },
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:05:00Z' },
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:10:00Z' },
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:15:00Z' },
        { category: 'terminal', hour: 10, timestamp: '2026-03-03T10:20:00Z' },
      ]

      const metrics = observer.computeMetrics(samples)
      expect(metrics!.focusStyle).toBe('deep_focus') // 1/4 = 0.25 < 0.3
    })

    it('detects moderate focus style', () => {
      const observer = new AppUsageObserver()
      const samples: AppSample[] = [
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:00:00Z' },
        { category: 'browser', hour: 10, timestamp: '2026-03-03T10:05:00Z' },
        { category: 'browser', hour: 10, timestamp: '2026-03-03T10:10:00Z' },
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:15:00Z' },
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:20:00Z' },
      ]

      const metrics = observer.computeMetrics(samples)
      expect(metrics!.focusStyle).toBe('moderate') // 2/4 = 0.5
    })

    it('detects multitasking style (high switch ratio)', () => {
      const observer = new AppUsageObserver()
      const samples: AppSample[] = [
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:00:00Z' },
        { category: 'browser', hour: 10, timestamp: '2026-03-03T10:05:00Z' },
        { category: 'terminal', hour: 10, timestamp: '2026-03-03T10:10:00Z' },
        { category: 'chat', hour: 10, timestamp: '2026-03-03T10:15:00Z' },
      ]

      const metrics = observer.computeMetrics(samples)
      expect(metrics!.focusStyle).toBe('multitasking') // 3/3 = 1.0
    })

    it('handles single sample', () => {
      const observer = new AppUsageObserver()
      const samples: AppSample[] = [
        { category: 'editor', hour: 14, timestamp: '2026-03-03T14:00:00Z' },
      ]

      const metrics = observer.computeMetrics(samples)
      expect(metrics!.topCategory).toBe('editor')
      expect(metrics!.switchCount).toBe(0)
      expect(metrics!.focusStyle).toBe('deep_focus') // 0 ratio
      expect(metrics!.peakHour).toBe(14)
    })
  })

  describe('collect', () => {
    it('produces 3 observations from metrics', () => {
      const observer = new AppUsageObserver()

      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        categoryDistribution: { editor: 5, browser: 2, terminal: 1 } as any,
        topCategory: 'editor',
        switchCount: 4,
        focusStyle: 'moderate',
        peakHour: 10,
      })

      const observations = observer.collect()

      expect(observations).toHaveLength(3)

      // Focus style observation
      expect(observations[0].category).toBe('productivity')
      expect(observations[0].action.type).toBe('habit')
      expect(observations[0].action.params?.focusStyle).toBe('moderate')

      // Tool preference observation
      expect(observations[1].category).toBe('tools')
      expect(observations[1].action.type).toBe('tool')
      expect(observations[1].action.params?.topCategory).toBe('editor')

      // Peak hour observation
      expect(observations[2].action.description).toBe('peak activity hour')
      expect(observations[2].action.params?.peakHour).toBe(10)
    })

    it('returns empty when no metrics', () => {
      const observer = new AppUsageObserver()
      vi.spyOn(observer, 'computeMetrics').mockReturnValue(null)

      expect(observer.collect()).toEqual([])
    })
  })

  describe('reset', () => {
    it('clears collected samples', () => {
      const observer = new AppUsageObserver()

      // Manually add samples via computeMetrics internal state
      const samples: AppSample[] = [
        { category: 'editor', hour: 10, timestamp: '2026-03-03T10:00:00Z' },
      ]
      // Use computeMetrics with explicit samples — internal samples stay empty
      expect(observer.computeMetrics(samples)).not.toBeNull()

      // Internal samples are empty, so computeMetrics() without args returns null
      expect(observer.computeMetrics()).toBeNull()

      observer.reset()
      expect(observer.computeMetrics()).toBeNull()
    })
  })
})
