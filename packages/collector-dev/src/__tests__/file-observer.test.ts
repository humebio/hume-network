import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FileObserver } from '../file-observer.js'
import type { FileEditEvent } from '../dev-types.js'

describe('FileObserver', () => {
  describe('computeMetrics', () => {
    it('computes correct metrics from file events', () => {
      const observer = new FileObserver()
      const events: FileEditEvent[] = [
        { extension: '.ts', modifiedAt: '2025-06-15T10:00:00Z', hour: 10 },
        { extension: '.ts', modifiedAt: '2025-06-15T10:30:00Z', hour: 10 },
        { extension: '.ts', modifiedAt: '2025-06-15T14:00:00Z', hour: 14 },
        { extension: '.json', modifiedAt: '2025-06-15T11:00:00Z', hour: 11 },
      ]

      const metrics = observer.computeMetrics(events)

      expect(metrics).not.toBeNull()
      expect(metrics!.topExtension).toBe('.ts')
      expect(metrics!.extensionDistribution['.ts']).toBe(3)
      expect(metrics!.extensionDistribution['.json']).toBe(1)
      expect(metrics!.editingStyle).toBe('focused') // 2 extensions <= 3
    })

    it('returns null for empty events', () => {
      const observer = new FileObserver()
      expect(observer.computeMetrics([])).toBeNull()
    })

    it('detects scattered editing style', () => {
      const observer = new FileObserver()
      const events: FileEditEvent[] = [
        { extension: '.ts', modifiedAt: '2025-06-15T10:00:00Z', hour: 10 },
        { extension: '.py', modifiedAt: '2025-06-15T11:00:00Z', hour: 11 },
        { extension: '.go', modifiedAt: '2025-06-15T12:00:00Z', hour: 12 },
        { extension: '.rs', modifiedAt: '2025-06-15T13:00:00Z', hour: 13 },
      ]

      const metrics = observer.computeMetrics(events)

      expect(metrics!.editingStyle).toBe('scattered') // 4 extensions > 3
    })

    it('tracks hour distribution', () => {
      const observer = new FileObserver()
      const events: FileEditEvent[] = [
        { extension: '.ts', modifiedAt: '2025-06-15T09:00:00Z', hour: 9 },
        { extension: '.ts', modifiedAt: '2025-06-15T09:30:00Z', hour: 9 },
        { extension: '.ts', modifiedAt: '2025-06-15T15:00:00Z', hour: 15 },
      ]

      const metrics = observer.computeMetrics(events)

      expect(metrics!.hourDistribution[9]).toBe(2)
      expect(metrics!.hourDistribution[15]).toBe(1)
    })

    it('counts unique files edited', () => {
      const observer = new FileObserver()
      const events: FileEditEvent[] = [
        { extension: '.ts', modifiedAt: '2025-06-15T10:00:00Z', hour: 10 },
        { extension: '.ts', modifiedAt: '2025-06-15T10:00:00Z', hour: 10 }, // same file+time = same
        { extension: '.ts', modifiedAt: '2025-06-15T11:00:00Z', hour: 11 }, // different time
      ]

      const metrics = observer.computeMetrics(events)

      expect(metrics!.uniqueFilesEdited).toBe(2)
    })
  })

  describe('collect', () => {
    it('produces observations from file metrics', () => {
      const observer = new FileObserver()

      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        extensionDistribution: { '.ts': 5, '.json': 2 },
        topExtension: '.ts',
        hourDistribution: { 10: 4, 14: 3 },
        uniqueFilesEdited: 7,
        editingStyle: 'focused',
      })

      const observations = observer.collect()

      expect(observations).toHaveLength(2)

      // Language preference
      expect(observations[0].action.description).toBe('language preference')
      expect(observations[0].action.params?.topExtension).toBe('.ts')

      // Editing style
      expect(observations[1].action.description).toBe('focused editing')
      expect(observations[1].action.params?.style).toBe('focused')
    })

    it('returns empty when no metrics', () => {
      const observer = new FileObserver()
      vi.spyOn(observer, 'computeMetrics').mockReturnValue(null)

      expect(observer.collect()).toEqual([])
    })

    it('labels scattered editing correctly', () => {
      const observer = new FileObserver()

      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        extensionDistribution: { '.ts': 2, '.py': 2, '.go': 2, '.rs': 2 },
        topExtension: '.ts',
        hourDistribution: { 10: 8 },
        uniqueFilesEdited: 8,
        editingStyle: 'scattered',
      })

      const observations = observer.collect()
      expect(observations[1].action.description).toBe('scattered editing')
    })
  })
})
