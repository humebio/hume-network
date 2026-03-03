// ── App Usage ──

export type AppCategory =
  | 'browser'
  | 'editor'
  | 'terminal'
  | 'chat'
  | 'media'
  | 'productivity'
  | 'design'
  | 'other'

export type FocusStyle = 'deep_focus' | 'moderate' | 'multitasking'

export interface AppUsageMetrics {
  /** Category distribution: key=category, value=sample count */
  categoryDistribution: Record<AppCategory, number>
  /** Most used app category */
  topCategory: AppCategory
  /** Number of app switches detected */
  switchCount: number
  /** Focus style based on switch frequency */
  focusStyle: FocusStyle
  /** Hour with most app activity (0-23) */
  peakHour: number
}

/** Single app sample (privacy-safe — no app name stored) */
export interface AppSample {
  category: AppCategory
  hour: number
  timestamp: string
}

// ── Shell ──

export type CommandCategory =
  | 'git'
  | 'npm'
  | 'docker'
  | 'system'
  | 'editor'
  | 'network'
  | 'file_ops'
  | 'search'
  | 'build'
  | 'other'

export type WorkflowStyle = 'focused' | 'diverse'

export interface ShellMetrics {
  /** Category distribution: key=category, value=command count */
  categoryDistribution: Record<CommandCategory, number>
  /** Most used command category */
  topCategory: CommandCategory
  /** Number of unique categories used */
  uniqueCategories: number
  /** Workflow style based on category diversity */
  workflowStyle: WorkflowStyle
}

/** Single history entry (privacy-safe — only category stored) */
export interface ShellEntry {
  category: CommandCategory
  timestamp?: string
}

// ── System State ──

export type PowerSource = 'ac' | 'battery' | 'unknown'

export type WorkingMode = 'mobile' | 'desk' | 'mixed'

export interface SystemStateSnapshot {
  batteryPercent: number
  powerSource: PowerSource
  uptimeHours: number
  memoryPressure: 'normal' | 'warn' | 'critical'
  timestamp: string
}

export interface SystemStateMetrics {
  /** Ratio of samples on battery vs AC (0 = always AC, 1 = always battery) */
  batteryRatio: number
  /** Average battery percentage across snapshots */
  avgBatteryPercent: number
  /** Average uptime in hours */
  avgUptimeHours: number
  /** Working mode based on power source distribution */
  workingMode: WorkingMode
}

// ── Collector options ──

export interface SystemCollectorOptions {
  /** Number of recent history entries to analyze (default: 200) */
  historyLimit?: number
  /** Path to shell history file (default: auto-detect) */
  historyPath?: string
}
