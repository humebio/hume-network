import { statSync, readdirSync } from 'node:fs'
import { join, extname } from 'node:path'
import { observe, detectTimeOfDay } from '@humebio/collector-sdk'
import type { Observation } from '@humebio/collector-sdk'
import type { FileEditEvent, FileMetrics } from './dev-types.js'

const DEFAULT_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs',
  '.java', '.kt', '.swift', '.c', '.cpp', '.h',
  '.css', '.scss', '.html', '.json', '.yaml', '.yml',
  '.md', '.sql', '.sh', '.toml',
]

const DEFAULT_SCAN_DEPTH = 3

export class FileObserver {
  private readonly scanDirs: string[]
  private readonly watchExtensions: Set<string>
  private readonly sinceMs: number
  private readonly maxDepth: number

  constructor(options?: {
    scanDirs?: string[]
    watchExtensions?: string[]
    sinceHours?: number
    maxDepth?: number
  }) {
    this.scanDirs = options?.scanDirs ?? [process.cwd()]
    this.watchExtensions = new Set(options?.watchExtensions ?? DEFAULT_EXTENSIONS)
    this.sinceMs = (options?.sinceHours ?? 24) * 60 * 60 * 1000
    this.maxDepth = options?.maxDepth ?? DEFAULT_SCAN_DEPTH
  }

  /** Scan directories for recently modified files */
  getRecentEdits(): FileEditEvent[] {
    const since = Date.now() - this.sinceMs
    const events: FileEditEvent[] = []

    for (const dir of this.scanDirs) {
      this.scanDir(dir, since, events, 0)
    }

    return events
  }

  /** Compute aggregated file metrics */
  computeMetrics(events?: FileEditEvent[]): FileMetrics | null {
    const data = events ?? this.getRecentEdits()
    if (data.length === 0) return null

    const extDist: Record<string, number> = {}
    const hourDist: Record<number, number> = {}
    const uniqueFiles = new Set<string>()

    for (const e of data) {
      extDist[e.extension] = (extDist[e.extension] ?? 0) + 1
      hourDist[e.hour] = (hourDist[e.hour] ?? 0) + 1
      uniqueFiles.add(`${e.extension}:${e.modifiedAt}`)
    }

    let topExt = ''
    let topCount = 0
    for (const [ext, count] of Object.entries(extDist)) {
      if (count > topCount) {
        topExt = ext
        topCount = count
      }
    }

    const uniqueExtensions = Object.keys(extDist).length

    return {
      extensionDistribution: extDist,
      topExtension: topExt,
      hourDistribution: hourDist,
      uniqueFilesEdited: uniqueFiles.size,
      editingStyle: uniqueExtensions <= 3 ? 'focused' : 'scattered',
    }
  }

  /** Convert metrics into privacy-safe Observations */
  collect(): Observation[] {
    const metrics = this.computeMetrics()
    if (!metrics) return []

    const now = new Date()
    const time = detectTimeOfDay(now)
    const observations: Observation[] = []

    // 1. Extension preference pattern
    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(time)
        .activity('coding')
        .action('workflow', 'language preference', {
          topExtension: metrics.topExtension,
          uniqueExtensions: Object.keys(metrics.extensionDistribution).length,
        })
        .outcome('language_focus', `primary: ${metrics.topExtension}`)
        .build()
    )

    // 2. Editing style pattern
    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(time)
        .activity('coding')
        .action('habit', `${metrics.editingStyle} editing`, {
          uniqueFiles: metrics.uniqueFilesEdited,
          style: metrics.editingStyle,
        })
        .outcome('editing_pattern', `${metrics.uniqueFilesEdited} files, ${metrics.editingStyle}`)
        .build()
    )

    return observations
  }

  private scanDir(dir: string, since: number, events: FileEditEvent[], depth: number): void {
    if (depth > this.maxDepth) return

    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return // permission denied, not found, etc.
    }

    for (const entry of entries) {
      // Skip hidden dirs, node_modules, dist, .git
      if (entry.startsWith('.') || entry === 'node_modules' || entry === 'dist') continue

      const fullPath = join(dir, entry)
      try {
        const stat = statSync(fullPath)

        if (stat.isDirectory()) {
          this.scanDir(fullPath, since, events, depth + 1)
        } else if (stat.isFile() && stat.mtimeMs >= since) {
          const ext = extname(entry)
          if (this.watchExtensions.has(ext)) {
            const modified = new Date(stat.mtimeMs)
            events.push({
              extension: ext,
              modifiedAt: modified.toISOString(),
              hour: modified.getHours(),
            })
          }
        }
      } catch {
        // stat failed, skip
      }
    }
  }
}
