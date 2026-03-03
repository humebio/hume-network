import { describe, it, expect, vi } from 'vitest'
import { ShellObserver } from '../shell-observer.js'
import type { ShellEntry } from '../system-types.js'

describe('ShellObserver', () => {
  describe('classifyCommand', () => {
    const observer = new ShellObserver('/dev/null')

    it('classifies git commands', () => {
      expect(observer.classifyCommand('git')).toBe('git')
      expect(observer.classifyCommand('gh')).toBe('git')
    })

    it('classifies npm/node commands', () => {
      expect(observer.classifyCommand('npm')).toBe('npm')
      expect(observer.classifyCommand('pnpm')).toBe('npm')
      expect(observer.classifyCommand('yarn')).toBe('npm')
      expect(observer.classifyCommand('node')).toBe('npm')
    })

    it('classifies docker commands', () => {
      expect(observer.classifyCommand('docker')).toBe('docker')
      expect(observer.classifyCommand('kubectl')).toBe('docker')
    })

    it('classifies system commands', () => {
      expect(observer.classifyCommand('sudo')).toBe('system')
      expect(observer.classifyCommand('brew')).toBe('system')
    })

    it('classifies editor commands', () => {
      expect(observer.classifyCommand('vim')).toBe('editor')
      expect(observer.classifyCommand('code')).toBe('editor')
    })

    it('classifies network commands', () => {
      expect(observer.classifyCommand('curl')).toBe('network')
      expect(observer.classifyCommand('ssh')).toBe('network')
    })

    it('classifies file ops', () => {
      expect(observer.classifyCommand('cp')).toBe('file_ops')
      expect(observer.classifyCommand('mkdir')).toBe('file_ops')
      expect(observer.classifyCommand('ls')).toBe('file_ops')
    })

    it('classifies search commands', () => {
      expect(observer.classifyCommand('grep')).toBe('search')
      expect(observer.classifyCommand('rg')).toBe('search')
      expect(observer.classifyCommand('find')).toBe('search')
    })

    it('classifies build commands', () => {
      expect(observer.classifyCommand('make')).toBe('build')
      expect(observer.classifyCommand('cargo')).toBe('build')
      expect(observer.classifyCommand('tsc')).toBe('build')
    })

    it('returns other for unknown commands', () => {
      expect(observer.classifyCommand('someweirdcmd')).toBe('other')
    })
  })

  describe('extractCommand', () => {
    const observer = new ShellObserver('/dev/null')

    it('extracts simple command', () => {
      expect(observer.extractCommand('git status')).toBe('git')
    })

    it('extracts from zsh extended history format', () => {
      expect(observer.extractCommand(': 1709123456:0;git push origin main')).toBe('git')
    })

    it('extracts first command from pipe', () => {
      expect(observer.extractCommand('cat file.txt | grep foo')).toBe('cat')
    })

    it('extracts first command from chain', () => {
      expect(observer.extractCommand('mkdir foo && cd foo')).toBe('mkdir')
    })

    it('returns null for empty lines', () => {
      expect(observer.extractCommand('')).toBeNull()
      expect(observer.extractCommand('   ')).toBeNull()
    })

    it('returns null for comments', () => {
      expect(observer.extractCommand('# this is a comment')).toBeNull()
    })
  })

  describe('parseHistory', () => {
    it('parses bash-style history', () => {
      const raw = [
        'git status',
        'npm install',
        'docker ps',
        'ls -la',
      ].join('\n')

      const observer = new ShellObserver('/dev/null', 10)
      const entries = observer.parseHistory(raw)

      expect(entries).toHaveLength(4)
      expect(entries[0].category).toBe('git')
      expect(entries[1].category).toBe('npm')
      expect(entries[2].category).toBe('docker')
      expect(entries[3].category).toBe('file_ops')
    })

    it('parses zsh extended history', () => {
      const raw = [
        ': 1709123450:0;git commit -m "test"',
        ': 1709123460:0;npm run build',
        ': 1709123470:0;curl https://example.com',
      ].join('\n')

      const observer = new ShellObserver('/dev/null', 10)
      const entries = observer.parseHistory(raw)

      expect(entries).toHaveLength(3)
      expect(entries[0].category).toBe('git')
      expect(entries[1].category).toBe('npm')
      expect(entries[2].category).toBe('network')
    })

    it('respects history limit', () => {
      const lines = Array.from({ length: 500 }, (_, i) => `git status ${i}`)
      const raw = lines.join('\n')

      const observer = new ShellObserver('/dev/null', 100)
      const entries = observer.parseHistory(raw)

      expect(entries).toHaveLength(100)
    })

    it('handles empty input', () => {
      const observer = new ShellObserver('/dev/null')
      expect(observer.parseHistory('')).toEqual([])
    })
  })

  describe('computeMetrics', () => {
    it('computes correct metrics from entries', () => {
      const observer = new ShellObserver('/dev/null')
      const entries: ShellEntry[] = [
        { category: 'git' },
        { category: 'git' },
        { category: 'git' },
        { category: 'npm' },
        { category: 'file_ops' },
      ]

      const metrics = observer.computeMetrics(entries)

      expect(metrics).not.toBeNull()
      expect(metrics!.topCategory).toBe('git')
      expect(metrics!.categoryDistribution.git).toBe(3)
      expect(metrics!.uniqueCategories).toBe(3)
      expect(metrics!.workflowStyle).toBe('focused') // 3 <= 4
    })

    it('returns null for empty entries', () => {
      const observer = new ShellObserver('/dev/null')
      expect(observer.computeMetrics([])).toBeNull()
    })

    it('detects focused workflow (<=4 categories)', () => {
      const observer = new ShellObserver('/dev/null')
      const entries: ShellEntry[] = [
        { category: 'git' },
        { category: 'npm' },
        { category: 'build' },
      ]

      const metrics = observer.computeMetrics(entries)
      expect(metrics!.workflowStyle).toBe('focused')
    })

    it('detects diverse workflow (>4 categories)', () => {
      const observer = new ShellObserver('/dev/null')
      const entries: ShellEntry[] = [
        { category: 'git' },
        { category: 'npm' },
        { category: 'docker' },
        { category: 'network' },
        { category: 'file_ops' },
      ]

      const metrics = observer.computeMetrics(entries)
      expect(metrics!.workflowStyle).toBe('diverse') // 5 > 4
    })
  })

  describe('collect', () => {
    it('produces 2 observations from metrics', () => {
      const observer = new ShellObserver('/dev/null')

      vi.spyOn(observer, 'computeMetrics').mockReturnValue({
        categoryDistribution: { git: 10, npm: 5, file_ops: 3 } as any,
        topCategory: 'git',
        uniqueCategories: 3,
        workflowStyle: 'focused',
      })

      const observations = observer.collect()

      expect(observations).toHaveLength(2)

      // Workflow style
      expect(observations[0].category).toBe('developer')
      expect(observations[0].action.type).toBe('habit')
      expect(observations[0].action.params?.workflowStyle).toBe('focused')

      // Tool chain preference
      expect(observations[1].category).toBe('developer')
      expect(observations[1].action.type).toBe('tool')
      expect(observations[1].action.params?.topCategory).toBe('git')
    })

    it('returns empty when no metrics', () => {
      const observer = new ShellObserver('/dev/null')
      vi.spyOn(observer, 'computeMetrics').mockReturnValue(null)

      expect(observer.collect()).toEqual([])
    })
  })
})
