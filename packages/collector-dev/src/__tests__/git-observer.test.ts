import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GitObserver } from '../git-observer.js'

describe('GitObserver', () => {
  describe('parseGitLog', () => {
    it('parses standard git log --shortstat output', () => {
      const raw = [
        'abc1234|2025-06-15T10:30:00+00:00',
        ' 3 files changed, 42 insertions(+), 10 deletions(-)',
        'def5678|2025-06-15T14:00:00+00:00',
        ' 1 file changed, 5 insertions(+)',
      ].join('\n')

      const observer = new GitObserver()
      const commits = observer.parseGitLog(raw)

      expect(commits).toHaveLength(2)

      expect(commits[0].hash).toBe('abc1234')
      expect(commits[0].filesChanged).toBe(3)
      expect(commits[0].insertions).toBe(42)
      expect(commits[0].deletions).toBe(10)
      expect(commits[0].hour).toBe(new Date('2025-06-15T10:30:00+00:00').getHours())

      expect(commits[1].hash).toBe('def5678')
      expect(commits[1].filesChanged).toBe(1)
      expect(commits[1].insertions).toBe(5)
      expect(commits[1].deletions).toBe(0)
    })

    it('handles commits with no shortstat (empty commits)', () => {
      const raw = [
        'abc1234|2025-06-15T10:30:00+00:00',
        'def5678|2025-06-15T14:00:00+00:00',
        ' 2 files changed, 20 insertions(+), 5 deletions(-)',
      ].join('\n')

      const observer = new GitObserver()
      const commits = observer.parseGitLog(raw)

      expect(commits).toHaveLength(2)
      expect(commits[0].hash).toBe('abc1234')
      expect(commits[0].filesChanged).toBe(0)
      expect(commits[1].hash).toBe('def5678')
      expect(commits[1].filesChanged).toBe(2)
    })

    it('handles empty output', () => {
      const observer = new GitObserver()
      expect(observer.parseGitLog('')).toEqual([])
    })

    it('handles trailing commit without shortstat', () => {
      const raw = 'abc1234|2025-06-15T10:30:00+00:00\n'

      const observer = new GitObserver()
      const commits = observer.parseGitLog(raw)

      expect(commits).toHaveLength(1)
      expect(commits[0].hash).toBe('abc1234')
      expect(commits[0].filesChanged).toBe(0)
    })

    it('parses deletions-only shortstat', () => {
      const raw = [
        'abc1234|2025-06-15T10:30:00+00:00',
        ' 2 files changed, 15 deletions(-)',
      ].join('\n')

      const observer = new GitObserver()
      const commits = observer.parseGitLog(raw)

      expect(commits[0].insertions).toBe(0)
      expect(commits[0].deletions).toBe(15)
    })
  })

  describe('computeMetrics', () => {
    it('computes correct metrics from commits', () => {
      const observer = new GitObserver()
      const commits = [
        { hash: 'a', timestamp: '2025-06-15T09:00:00Z', hour: 9, filesChanged: 3, insertions: 30, deletions: 10 },
        { hash: 'b', timestamp: '2025-06-15T09:30:00Z', hour: 9, filesChanged: 1, insertions: 10, deletions: 5 },
        { hash: 'c', timestamp: '2025-06-15T14:00:00Z', hour: 14, filesChanged: 2, insertions: 20, deletions: 0 },
      ]

      const metrics = observer.computeMetrics(commits)

      expect(metrics).not.toBeNull()
      expect(metrics!.commitCount).toBe(3)
      expect(metrics!.avgFilesChanged).toBe(2)
      expect(metrics!.avgInsertions).toBe(20)
      expect(metrics!.avgDeletions).toBe(5)
      expect(metrics!.peakHour).toBe(9)
      expect(metrics!.hourDistribution[9]).toBe(2)
      expect(metrics!.hourDistribution[14]).toBe(1)
    })

    it('returns null for empty commits', () => {
      const observer = new GitObserver()
      expect(observer.computeMetrics([])).toBeNull()
    })

    it('handles single commit', () => {
      const observer = new GitObserver()
      const commits = [
        { hash: 'a', timestamp: '2025-06-15T22:00:00Z', hour: 22, filesChanged: 5, insertions: 100, deletions: 50 },
      ]

      const metrics = observer.computeMetrics(commits)

      expect(metrics!.commitCount).toBe(1)
      expect(metrics!.avgFilesChanged).toBe(5)
      expect(metrics!.peakHour).toBe(22)
    })
  })

  describe('collect', () => {
    it('produces observations from git metrics', () => {
      const observer = new GitObserver()

      // Mock computeMetrics to avoid real git calls
      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        commitCount: 5,
        avgFilesChanged: 3,
        avgInsertions: 40,
        avgDeletions: 10,
        hourDistribution: { 10: 3, 14: 2 },
        peakHour: 10,
      })

      const observations = observer.collect()

      expect(observations).toHaveLength(3)

      // Commit frequency observation
      expect(observations[0].category).toBe('developer')
      expect(observations[0].action.description).toBe('commit frequency')
      expect(observations[0].action.params?.commitsPerDay).toBe(5)

      // Commit size observation
      expect(observations[1].action.description).toBe('medium commits')

      // Peak hour observation
      expect(observations[2].action.description).toBe('peak coding hour')
      expect(observations[2].action.params?.peakHour).toBe(10)
    })

    it('returns empty when no metrics', () => {
      const observer = new GitObserver()
      vi.spyOn(observer, 'computeMetrics').mockReturnValue(null)

      expect(observer.collect()).toEqual([])
    })

    it('classifies large commits correctly', () => {
      const observer = new GitObserver()
      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        commitCount: 2,
        avgFilesChanged: 10,
        avgInsertions: 200,
        avgDeletions: 50,
        hourDistribution: { 15: 2 },
        peakHour: 15,
      })

      const observations = observer.collect()
      expect(observations[1].action.description).toBe('large commits')
    })

    it('classifies small commits correctly', () => {
      const observer = new GitObserver()
      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        commitCount: 10,
        avgFilesChanged: 1,
        avgInsertions: 5,
        avgDeletions: 3,
        hourDistribution: { 9: 10 },
        peakHour: 9,
      })

      const observations = observer.collect()
      expect(observations[1].action.description).toBe('small commits')
    })
  })

  describe('isAvailable', () => {
    it('returns true in a git repo', () => {
      // This test runs inside hume-network which is a git repo
      const observer = new GitObserver()
      expect(observer.isAvailable()).toBe(true)
    })

    it('returns false for non-repo path', () => {
      const observer = new GitObserver('/tmp')
      expect(observer.isAvailable()).toBe(false)
    })
  })
})
