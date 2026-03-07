import { EventEmitter } from 'node:events'
import type { NodeConfig, MqttConfig, MinerConfigSchema } from '../config/config.js'
import type { NodeIdentity } from '../shared/crypto-types.js'
import type { ValidatedMessage, MerkleMessage, SyncResponse } from '../shared/mqtt-types.js'
import { TOPICS } from '../shared/mqtt-types.js'
import { PatternCache } from './cache.js'
import type { CachedPattern } from './cache.js'
import { KeypairManager } from './keypair-manager.js'
import { NetworkMqttClient } from './mqtt-client.js'
import { PatternProposer } from './proposer.js'
import { SyncManager } from './sync-manager.js'
import { PatternMiner } from '../miner/pattern-miner.js'
import type { Observation, MinedPattern } from '../miner/miner-types.js'
import type { PatternContent, PatternCategory } from '../shared/pattern-types.js'
import { verifySignature } from '../crypto/sign.js'

export interface NetworkNodeEvents {
  started: [identity: NodeIdentity]
  stopped: []
  'pattern:received': [pattern: CachedPattern]
  'pattern:proposed': [contentHash: string]
  'pattern:mined': [pattern: MinedPattern]
  'pattern:ready': [pattern: MinedPattern]
  'merkle:updated': [root: string, epoch: number]
  'sync:requested': []
  'sync:completed': [receivedCount: number]
  error: [error: Error]
}

export class NetworkNode extends EventEmitter<NetworkNodeEvents> {
  private readonly nodeConfig: NodeConfig
  private readonly mqttConfig: MqttConfig
  private readonly minerConfig: MinerConfigSchema | null
  private readonly hubPublicKey: Uint8Array
  private cache: PatternCache | null = null
  private keypairMgr: KeypairManager | null = null
  private mqttClient: NetworkMqttClient | null = null
  private proposer: PatternProposer | null = null
  private miner: PatternMiner | null = null
  private syncManager: SyncManager | null = null
  private identity: NodeIdentity | null = null
  private lastMerkleRoot: string | null = null

  constructor(nodeConfig: NodeConfig, mqttConfig: MqttConfig, minerConfig?: MinerConfigSchema) {
    super()
    this.nodeConfig = nodeConfig
    this.mqttConfig = mqttConfig
    this.minerConfig = minerConfig ?? null
    this.hubPublicKey = new Uint8Array(Buffer.from(nodeConfig.hubPublicKey, 'base64'))
  }

  async start(): Promise<NodeIdentity> {
    // 1. Init keypair
    this.keypairMgr = new KeypairManager(this.nodeConfig.keypairPath)
    this.identity = this.keypairMgr.init()

    // 2. Open local cache
    this.cache = new PatternCache(this.nodeConfig.dbPath)

    // 3. Connect MQTT
    this.mqttClient = new NetworkMqttClient(this.mqttConfig)
    await this.mqttClient.connect(this.identity.nodeId)

    // 4. Subscribe to network channels
    await this.mqttClient.subscribe([
      TOPICS.VALIDATED,
      TOPICS.MERKLE,
      TOPICS.nodeInbox(this.identity.nodeId),
    ])

    // 5. Handle incoming messages
    this.mqttClient.on('message', (_topic, msg) => {
      try {
        if (msg.type === 'validated') {
          this.handleValidated(msg as ValidatedMessage)
        } else if (msg.type === 'merkle') {
          this.handleMerkle(msg as MerkleMessage)
        } else if (msg.type === 'sync_response') {
          this.handleSyncResponse(msg as SyncResponse)
        }
      } catch (err) {
        this.emit('error', err instanceof Error ? err : new Error(String(err)))
      }
    })

    // 6. Create proposer
    this.proposer = new PatternProposer(
      this.mqttClient,
      this.cache,
      this.identity,
      this.keypairMgr.getKeypair(),
      {
        minConfidence: this.nodeConfig.minConfidence,
        minObservations: this.nodeConfig.minObservations,
      },
    )

    // 7. Init sync manager
    this.syncManager = new SyncManager({
      cache: this.cache,
      mqtt: this.mqttClient,
      identity: this.identity,
      keypair: this.keypairMgr.getKeypair(),
    })
    this.syncManager.on('sync:requested', () => this.emit('sync:requested'))
    this.syncManager.on('sync:completed', (count) => this.emit('sync:completed', count))
    this.syncManager.on('sync:error', (err) => this.emit('error', err))
    this.syncManager.start(this.nodeConfig.syncIntervalMs)

    // 8. Init miner if enabled
    if (this.minerConfig?.enabled) {
      this.miner = new PatternMiner({
        minObservations: this.minerConfig.minObservations,
        minConfidence: this.minerConfig.minConfidence,
        maxObservations: this.minerConfig.maxObservations,
      })

      this.miner.on('pattern:new', (pattern) => {
        this.emit('pattern:mined', pattern)
      })

      this.miner.on('pattern:ready', async (pattern) => {
        this.emit('pattern:ready', pattern)

        // Auto-propose if configured
        if (this.nodeConfig.autoPropose && this.proposer) {
          try {
            const result = await this.proposer.propose(
              pattern.content,
              pattern.category,
              pattern.observations,
            )
            if (result.hash) {
              this.miner?.markProposed(pattern.contentHash)
              this.emit('pattern:proposed', result.hash)
            } else {
              this.emit('error', new Error(`Propose rejected: ${result.reason}`))
            }
          } catch (err) {
            this.emit('error', err instanceof Error ? err : new Error(String(err)))
          }
        }
      })
    }

    this.emit('started', this.identity)
    return this.identity
  }

  async stop(): Promise<void> {
    this.syncManager?.stop()
    await this.mqttClient?.disconnect()
    this.cache?.close()
    this.emit('stopped')
  }

  /** Trigger a one-shot sync request */
  async requestSync(): Promise<void> {
    if (!this.syncManager) throw new Error('Node not started')
    await this.syncManager.requestSync()
  }

  /** Propose a local pattern to the network */
  async propose(
    content: PatternContent,
    category: PatternCategory,
    localObservations: number,
  ): Promise<string | null> {
    if (!this.proposer) throw new Error('Node not started')
    const result = await this.proposer.propose(content, category, localObservations)
    if (result.hash) this.emit('pattern:proposed', result.hash)
    return result.hash
  }

  /** Vote on a pattern */
  async vote(
    patternId: string,
    vote: 'for' | 'against' | 'abstain',
    localObservations: number,
  ): Promise<void> {
    if (!this.proposer) throw new Error('Node not started')
    await this.proposer.vote(patternId, vote, localObservations)
  }

  /** Get locally cached patterns */
  getPatterns(category?: PatternCategory): CachedPattern[] {
    if (!this.cache) return []
    return this.cache.list(category)
  }

  /** Feed an observation to the miner */
  observe(observation: Observation): MinedPattern | null {
    if (!this.miner) return null
    return this.miner.ingest(observation)
  }

  /** Get the miner instance (null if not enabled) */
  getMiner(): PatternMiner | null {
    return this.miner
  }

  getIdentity(): NodeIdentity | null {
    return this.identity
  }

  private handleValidated(msg: ValidatedMessage): void {
    if (!this.cache) return
    const { signature, ...unsigned } = msg
    if (!verifySignature(JSON.stringify(unsigned), signature, this.hubPublicKey)) {
      this.emit('error', new Error('Invalid hub signature on validated message'))
      return
    }
    if (msg.status === 'validated') {
      const cached: CachedPattern = {
        id: msg.patternId,
        contentHash: msg.contentHash,
        content: msg.content,
        category: msg.category,
        weight: msg.weight,
        syncedAt: new Date().toISOString(),
      }
      this.cache.upsert(cached)
      this.emit('pattern:received', cached)
    }
  }

  private handleMerkle(msg: MerkleMessage): void {
    const { signature, ...unsigned } = msg
    if (!verifySignature(JSON.stringify(unsigned), signature, this.hubPublicKey)) {
      this.emit('error', new Error('Invalid hub signature on merkle message'))
      return
    }
    this.lastMerkleRoot = msg.root
    this.syncManager?.setLastMerkleRoot(msg.root)
    this.emit('merkle:updated', msg.root, msg.epoch)
  }

  private handleSyncResponse(msg: SyncResponse): void {
    if (!this.syncManager) return
    const { signature, ...unsigned } = msg
    if (!verifySignature(JSON.stringify(unsigned), signature, this.hubPublicKey)) {
      this.emit('error', new Error('Invalid hub signature on sync response'))
      return
    }
    this.syncManager.handleSyncResponse(msg)
  }
}
