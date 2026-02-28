/** Raw git commit info parsed from git log */
export interface GitCommitInfo {
  /** Commit hash (short) */
  hash: string
  /** ISO 8601 timestamp */
  timestamp: string
  /** Hour of day (0-23) */
  hour: number
  /** Number of files changed */
  filesChanged: number
  /** Total lines inserted */
  insertions: number
  /** Total lines deleted */
  deletions: number
}

/** Aggregated git activity metrics (privacy-safe, no names/paths) */
export interface GitMetrics {
  /** Commits in the analysis window */
  commitCount: number
  /** Average files changed per commit */
  avgFilesChanged: number
  /** Average insertions per commit */
  avgInsertions: number
  /** Average deletions per commit */
  avgDeletions: number
  /** Hour distribution: key=hour (0-23), value=commit count */
  hourDistribution: Record<number, number>
  /** Peak coding hour (most commits) */
  peakHour: number
}

/** File edit event from periodic scan */
export interface FileEditEvent {
  /** File extension (e.g. '.ts', '.py') — NO file name */
  extension: string
  /** Last modified ISO timestamp */
  modifiedAt: string
  /** Hour of last modification */
  hour: number
}

/** Aggregated file activity metrics */
export interface FileMetrics {
  /** Extension distribution: key=extension, value=edit count */
  extensionDistribution: Record<string, number>
  /** Most edited extension */
  topExtension: string
  /** Hour distribution of edits */
  hourDistribution: Record<number, number>
  /** Number of unique files edited */
  uniqueFilesEdited: number
  /** Focused (≤3 extensions) vs scattered (>3) */
  editingStyle: 'focused' | 'scattered'
}

/** DevCollector configuration options */
export interface DevCollectorOptions {
  /** Git repo path to observe (default: cwd) */
  repoPath?: string
  /** Hours of git history to analyze (default: 24) */
  gitHistoryHours?: number
  /** File extensions to watch (default: common code extensions) */
  watchExtensions?: string[]
  /** Directories to scan for file edits (default: [cwd]) */
  scanDirs?: string[]
}
