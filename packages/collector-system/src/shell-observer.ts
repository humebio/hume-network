import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { observe, detectTimeOfDay } from '@humebio/collector-sdk'
import type { Observation } from '@humebio/collector-sdk'
import type { CommandCategory, ShellEntry, ShellMetrics, WorkflowStyle } from './system-types.js'

const DEFAULT_HISTORY_LIMIT = 200

/** Command prefix → category mapping */
const COMMAND_CATEGORY_MAP: Record<string, CommandCategory> = {
  // Git
  git: 'git',
  gh: 'git',
  // Package managers / Node
  npm: 'npm',
  npx: 'npm',
  pnpm: 'npm',
  yarn: 'npm',
  bun: 'npm',
  node: 'npm',
  deno: 'npm',
  // Docker
  docker: 'docker',
  'docker-compose': 'docker',
  podman: 'docker',
  kubectl: 'docker',
  // System
  sudo: 'system',
  brew: 'system',
  apt: 'system',
  kill: 'system',
  ps: 'system',
  top: 'system',
  htop: 'system',
  df: 'system',
  du: 'system',
  chmod: 'system',
  chown: 'system',
  export: 'system',
  source: 'system',
  // Editors
  vim: 'editor',
  nvim: 'editor',
  nano: 'editor',
  code: 'editor',
  cursor: 'editor',
  // Network
  curl: 'network',
  wget: 'network',
  ssh: 'network',
  scp: 'network',
  ping: 'network',
  ifconfig: 'network',
  netstat: 'network',
  // File ops
  cp: 'file_ops',
  mv: 'file_ops',
  rm: 'file_ops',
  mkdir: 'file_ops',
  touch: 'file_ops',
  cat: 'file_ops',
  ls: 'file_ops',
  cd: 'file_ops',
  ln: 'file_ops',
  tar: 'file_ops',
  zip: 'file_ops',
  unzip: 'file_ops',
  // Search
  grep: 'search',
  rg: 'search',
  find: 'search',
  ag: 'search',
  fd: 'search',
  fzf: 'search',
  // Build
  make: 'build',
  cmake: 'build',
  cargo: 'build',
  go: 'build',
  rustc: 'build',
  gcc: 'build',
  tsc: 'build',
  esbuild: 'build',
  tsup: 'build',
  vite: 'build',
  vitest: 'build',
  jest: 'build',
  pytest: 'build',
}

export class ShellObserver {
  private readonly historyPath: string
  private readonly historyLimit: number

  constructor(historyPath?: string, historyLimit?: number) {
    this.historyPath = historyPath ?? this.detectHistoryPath()
    this.historyLimit = historyLimit ?? DEFAULT_HISTORY_LIMIT
  }

  /** Auto-detect shell history file */
  private detectHistoryPath(): string {
    const home = homedir()
    const shell = process.env.SHELL ?? ''

    if (shell.includes('zsh')) {
      return join(home, '.zsh_history')
    }
    return join(home, '.bash_history')
  }

  /** Read and parse recent history entries */
  getRecentEntries(): ShellEntry[] {
    try {
      const raw = readFileSync(this.historyPath, 'utf-8')
      return this.parseHistory(raw)
    } catch {
      return []
    }
  }

  /** Parse history file content into entries (privacy-safe: only categories) */
  parseHistory(raw: string): ShellEntry[] {
    const lines = raw.split('\n').filter((l) => l.trim())
    const entries: ShellEntry[] = []

    // Take last N lines
    const recent = lines.slice(-this.historyLimit)

    for (const line of recent) {
      const command = this.extractCommand(line)
      if (!command) continue

      entries.push({
        category: this.classifyCommand(command),
      })
    }

    return entries
  }

  /** Extract the base command from a history line */
  extractCommand(line: string): string | null {
    let cleaned = line.trim()

    // zsh extended history format: ": 1234567890:0;actual command"
    const zshMatch = cleaned.match(/^:\s*\d+:\d+;(.+)$/)
    if (zshMatch) {
      cleaned = zshMatch[1].trim()
    }

    // Skip empty lines and comments
    if (!cleaned || cleaned.startsWith('#')) return null

    // Handle pipes/chains — use first command
    const first = cleaned.split(/[|;&]/).at(0)?.trim()
    if (!first) return null

    // Get the base command (first word)
    const parts = first.split(/\s+/)
    return parts[0] || null
  }

  /** Classify command into privacy-safe category */
  classifyCommand(command: string): CommandCategory {
    return COMMAND_CATEGORY_MAP[command] ?? 'other'
  }

  /** Compute aggregated metrics from entries */
  computeMetrics(entries?: ShellEntry[]): ShellMetrics | null {
    const data = entries ?? this.getRecentEntries()
    if (data.length === 0) return null

    const catDist = {} as Record<CommandCategory, number>

    for (const e of data) {
      catDist[e.category] = (catDist[e.category] ?? 0) + 1
    }

    // Top category
    let topCategory: CommandCategory = 'other'
    let topCount = 0
    for (const [cat, count] of Object.entries(catDist)) {
      if (count > topCount) {
        topCategory = cat as CommandCategory
        topCount = count
      }
    }

    const uniqueCategories = Object.keys(catDist).length
    const workflowStyle: WorkflowStyle = uniqueCategories <= 4 ? 'focused' : 'diverse'

    return {
      categoryDistribution: catDist,
      topCategory,
      uniqueCategories,
      workflowStyle,
    }
  }

  /** Produce privacy-safe observations */
  collect(): Observation[] {
    const metrics = this.computeMetrics()
    if (!metrics) return []

    const now = new Date()
    const time = detectTimeOfDay(now)
    const observations: Observation[] = []

    // 1. Workflow style
    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(time)
        .activity('shell usage')
        .action('habit', `${metrics.workflowStyle} workflow`, {
          uniqueCategories: metrics.uniqueCategories,
          workflowStyle: metrics.workflowStyle,
        })
        .outcome('workflow_pattern', `${metrics.workflowStyle}, ${metrics.uniqueCategories} categories`)
        .build()
    )

    // 2. Tool chain preference
    observations.push(
      observe()
        .timestamp(now)
        .category('developer')
        .time(time)
        .activity('shell usage')
        .action('tool', `primary tool chain: ${metrics.topCategory}`, {
          topCategory: metrics.topCategory,
          distribution: metrics.categoryDistribution,
        })
        .outcome('tool_chain', `most used: ${metrics.topCategory}`)
        .build()
    )

    return observations
  }
}
