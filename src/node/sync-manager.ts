import { EventEmitter } from 'node:events'
import { BloomFilter } from '../shared/bloom-filter.js'
import { TOPICS } from '../shared/mqtt-types.js'
import type { SyncRequest, SyncResponse } from '../shared/mqtt-types.js'
import type { PatternCache, CachedPattern } from './cache.js'
import type { NetworkMqttClient } from './mqtt-client.js'
import type { NodeIdentity } from '../shared/crypto-types.js'
import type { NodeKeypair } from '../shared/crypto-types.js'
import { signPayload } from '../crypto/sign.js'

export interface SyncManagerEvents {
  'sync:requested': []
  'sync:completed': [receivedCount: number]
  'sync:error': [error: Error]
}

export interface SyncManagerDeps {
  cache: PatternCache
  mqtt: NetworkMqttClient
  identity: NodeIdentity
  keypair: NodeKeypair
}

export class SyncManager extends EventEmitter<SyncManagerEvents> {
  private readonly deps: SyncManagerDeps
  private timer: ReturnType<typeof setInterval> | null = null
  private lastMerkleRoot: string | null = null

  constructor(deps: SyncManagerDeps) {
    super()
    this.deps = deps
  }

  /** Start periodic sync loop */
  start(intervalMs: number): void {
    this.stop()
    this.timer = setInterval(() => {
      this.requestSync().catch((err) => {
        this.emit('sync:error', err instanceof Error ? err : new Error(String(err)))
      })
    }, intervalMs)
  }

  /** Stop periodic sync loop */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Update last known merkle root (called by NetworkNode on merkle messages) */
  setLastMerkleRoot(root: string): void {
    this.lastMerkleRoot = root
  }

  /** Build a bloom filter from local cache and publish sync request */
  async requestSync(): Promise<void> {
    try {
      const hashes = this.deps.cache.getAllHashes()
      let knownPatterns: string | null = null

      if (hashes.length > 0) {
        // Size bloom filter based on expected item count (10 bits per item, min 1024)
        const size = Math.max(1024, hashes.length * 10)
        const bf = new BloomFilter(size, 3)
        for (const hash of hashes) {
          bf.add(hash)
        }
        knownPatterns = bf.serialize()
      }

      const unsigned = {
        type: 'sync_request' as const,
        nodeId: this.deps.identity.nodeId,
        timestamp: new Date().toISOString(),
        lastMerkleRoot: this.lastMerkleRoot,
        knownPatterns,
      }
      const signature = signPayload(JSON.stringify(unsigned), this.deps.keypair.privateKey)
      const msg: SyncRequest = { ...unsigned, signature }

      await this.deps.mqtt.publish(TOPICS.SYNC_REQUEST, msg)
      this.emit('sync:requested')
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err))
      this.emit('sync:error', error)
      throw error
    }
  }

  /** Handle incoming sync response — write missing patterns to cache */
  handleSyncResponse(msg: SyncResponse): number {
    let written = 0
    for (const p of msg.patterns) {
      // Only write if we don't already have it
      const existing = this.deps.cache.getByHash(p.contentHash)
      if (!existing) {
        const cached: CachedPattern = {
          id: p.id,
          contentHash: p.contentHash,
          content: p.content,
          category: p.category,
          weight: p.weight,
          syncedAt: new Date().toISOString(),
        }
        this.deps.cache.upsert(cached)
        written++
      }
    }
    this.emit('sync:completed', written)
    return written
  }
}
