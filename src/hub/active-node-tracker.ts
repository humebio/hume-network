/**
 * ActiveNodeTracker — tracks unique node IDs within a sliding time window.
 * Used by the hub to dynamically adjust minVotesForValidation based on
 * how many nodes are actively participating in the network.
 */

const DEFAULT_WINDOW_MS = 60 * 60 * 1000 // 1 hour

export interface ActiveNodeTrackerConfig {
  /** Sliding window duration in ms. Nodes inactive longer than this are pruned. Default: 1h */
  windowMs?: number
}

export class ActiveNodeTracker {
  private readonly windowMs: number
  private readonly lastSeen = new Map<string, number>()

  constructor(config?: ActiveNodeTrackerConfig) {
    this.windowMs = config?.windowMs ?? DEFAULT_WINDOW_MS
  }

  /** Record activity from a node */
  track(nodeId: string): void {
    this.lastSeen.set(nodeId, Date.now())
  }

  /** Get count of nodes active within the sliding window */
  getActiveCount(): number {
    this.prune()
    return this.lastSeen.size
  }

  /** Get all active node IDs */
  getActiveNodeIds(): string[] {
    this.prune()
    return [...this.lastSeen.keys()]
  }

  /** Remove nodes that haven't been seen within the window */
  private prune(): void {
    const cutoff = Date.now() - this.windowMs
    for (const [nodeId, ts] of this.lastSeen) {
      if (ts < cutoff) {
        this.lastSeen.delete(nodeId)
      }
    }
  }
}
