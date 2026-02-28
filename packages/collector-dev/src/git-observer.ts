import { execSync } from 'node:child_process'
import { observe, detectTimeOfDay } from '@humebio/collector-sdk'
import type { Observation } from '@humebio/collector-sdk'
import type { GitCommitInfo, GitMetrics } from './dev-types.js'

const DEFAULT_HISTORY_HOURS = 24

export class GitObserver {
  private readonly repoPath: string
  private readonly historyHours: number

  constructor(repoPath?: string, historyHours?: number) {
    this.repoPath = repoPath ?? process.cwd()
    this.historyHours = historyHours ?? DEFAULT_HISTORY_HOURS
  }

  /** Check if git is available and repo exists */
  isAvailable(): boolean {
    try {
      execSync('git rev-parse --is-inside-work-tree', {
        cwd: this.repoPath,
        stdio: 'pipe',
      })
      return true
    } catch {
      return false
    }
  }

  /** Parse recent git commits into structured info */
  getRecentCommits(): GitCommitInfo[] {
    const since = new Date(Date.now() - this.historyHours * 60 * 60 * 1000).toISOString()

    try {
      // Format: hash|timestamp|filesChanged|insertions|deletions
      const raw = execSync(
        `git log --since="${since}" --format="%h|%aI" --shortstat`,
        { cwd: this.repoPath, stdio: 'pipe', encoding: 'utf-8' }
      )

      return this.parseGitLog(raw)
    } catch {
      return []
    }
  }

  /** Compute aggregated metrics from commits */
  computeMetrics(commits?: GitCommitInfo[]): GitMetrics | null {
    const data = commits ?? this.getRecentCommits()
    if (data.length === 0) return null

    const hourDist: Record<number, number> = {}
    let totalFiles = 0
    let totalIns = 0
    let totalDel = 0

    for (const c of data) {
      hourDist[c.hour] = (hourDist[c.hour] ?? 0) + 1
      totalFiles += c.filesChanged
      totalIns += c.insertions
      totalDel += c.deletions
    }

    let peakHour = 0
    let peakCount = 0
    for (const [h, count] of Object.entries(hourDist)) {
      if (count > peakCount) {
        peakHour = Number(h)
        peakCount = count
      }
    }

    return {
      commitCount: data.length,
      avgFilesChanged: Math.round((totalFiles / data.length) * 10) / 10,
      avgInsertions: Math.round((totalIns / data.length) * 10) / 10,
      avgDeletions: Math.round((totalDel / data.length) * 10) / 10,
      hourDistribution: hourDist,
      peakHour,
    }
  }

  /** Convert metrics into privacy-safe Observations */
  collect(): Observation[] {
    const metrics = this.computeMetrics()
    if (!metrics) return []

    const now = new Date()
    const time = detectTimeOfDay(now)
    const observations: Observation[] = []

    // 1. Commit frequency pattern
    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(time)
        .activity('coding')
        .action('workflow', 'commit frequency', {
          commitsPerDay: metrics.commitCount,
          avgFilesChanged: metrics.avgFilesChanged,
        })
        .outcome('productivity', `${metrics.commitCount} commits in ${this.historyHours}h`)
        .build()
    )

    // 2. Commit size pattern
    const sizeLabel =
      metrics.avgInsertions + metrics.avgDeletions > 100 ? 'large commits' :
      metrics.avgInsertions + metrics.avgDeletions > 30 ? 'medium commits' :
      'small commits'

    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(time)
        .activity('coding')
        .action('workflow', sizeLabel, {
          avgInsertions: metrics.avgInsertions,
          avgDeletions: metrics.avgDeletions,
        })
        .outcome('commit_size', `avg ${metrics.avgInsertions}+ ${metrics.avgDeletions}-`)
        .build()
    )

    // 3. Peak hour pattern
    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(detectTimeOfDay(new Date(now.setHours(metrics.peakHour))))
        .activity('coding')
        .action('habit', 'peak coding hour', { peakHour: metrics.peakHour })
        .outcome('time_preference', `most active at ${metrics.peakHour}:00`)
        .build()
    )

    return observations
  }

  /** Parse `git log --shortstat` output into GitCommitInfo[] */
  parseGitLog(raw: string): GitCommitInfo[] {
    const commits: GitCommitInfo[] = []
    const lines = raw.split('\n').filter((l) => l.trim())

    let current: Partial<GitCommitInfo> | null = null

    for (const line of lines) {
      // Commit line: "abc1234|2025-06-15T10:30:00+03:00"
      if (line.includes('|')) {
        // Save previous commit if it had no shortstat (empty commit)
        if (current?.hash) {
          commits.push({
            hash: current.hash,
            timestamp: current.timestamp!,
            hour: current.hour!,
            filesChanged: current.filesChanged ?? 0,
            insertions: current.insertions ?? 0,
            deletions: current.deletions ?? 0,
          })
        }

        const [hash, timestamp] = line.split('|')
        const date = new Date(timestamp)
        current = {
          hash: hash.trim(),
          timestamp: date.toISOString(),
          hour: date.getHours(),
          filesChanged: 0,
          insertions: 0,
          deletions: 0,
        }
        continue
      }

      // Shortstat line: " 3 files changed, 42 insertions(+), 10 deletions(-)"
      if (current && line.includes('changed')) {
        const filesMatch = line.match(/(\d+) files? changed/)
        const insMatch = line.match(/(\d+) insertions?/)
        const delMatch = line.match(/(\d+) deletions?/)

        current.filesChanged = filesMatch ? parseInt(filesMatch[1], 10) : 0
        current.insertions = insMatch ? parseInt(insMatch[1], 10) : 0
        current.deletions = delMatch ? parseInt(delMatch[1], 10) : 0

        commits.push({
          hash: current.hash!,
          timestamp: current.timestamp!,
          hour: current.hour!,
          filesChanged: current.filesChanged,
          insertions: current.insertions,
          deletions: current.deletions,
        })
        current = null
      }
    }

    // Trailing commit without shortstat
    if (current?.hash) {
      commits.push({
        hash: current.hash,
        timestamp: current.timestamp!,
        hour: current.hour!,
        filesChanged: current.filesChanged ?? 0,
        insertions: current.insertions ?? 0,
        deletions: current.deletions ?? 0,
      })
    }

    return commits
  }
}
