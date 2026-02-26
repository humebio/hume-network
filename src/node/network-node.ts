import { EventEmitter } from 'node:events'
import type { NodeConfig, MqttConfig } from '../config/config.js'
import type { NodeIdentity } from '../shared/crypto-types.js'
import type { ValidatedMessage, MerkleMessage } from '../shared/mqtt-types.js'
import { TOPICS } from '../shared/mqtt-types.js'
import { PatternCache } from './cache.js'
import type { CachedPattern } from './cache.js'
import { KeypairManager } from './keypair-manager.js'
import { NetworkMqttClient } from './mqtt-client.js'
import { PatternProposer } from './proposer.js'
import type { PatternContent, PatternCategory } from '../shared/pattern-types.js'

export interface NetworkNodeEvents {
  started: [identity: NodeIdentity]
  stopped: []
  'pattern:received': [pattern: CachedPattern]
  'pattern:proposed': [contentHash: string]
  'merkle:updated': [root: string, epoch: number]
  error: [error: Error]
}

export class NetworkNode extends EventEmitter<NetworkNodeEvents> {
  private readonly nodeConfig: NodeConfig
  private readonly mqttConfig: MqttConfig
  private cache: PatternCache | null = null
  private keypairMgr: KeypairManager | null = null
  private mqttClient: NetworkMqttClient | null = null
  private proposer: PatternProposer | null = null
  private identity: NodeIdentity | null = null
  private lastMerkleRoot: string | null = null

  constructor(nodeConfig: NodeConfig, mqttConfig: MqttConfig) {
    super()
    this.nodeConfig = nodeConfig
    this.mqttConfig = mqttConfig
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

    this.emit('started', this.identity)
    return this.identity
  }

  async stop(): Promise<void> {
    await this.mqttClient?.disconnect()
    this.cache?.close()
    this.emit('stopped')
  }

  /** Propose a local pattern to the network */
  async propose(
    content: PatternContent,
    category: PatternCategory,
    localObservations: number,
  ): Promise<string | null> {
    if (!this.proposer) throw new Error('Node not started')
    const hash = await this.proposer.propose(content, category, localObservations)
    if (hash) this.emit('pattern:proposed', hash)
    return hash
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

  getIdentity(): NodeIdentity | null {
    return this.identity
  }

  private handleValidated(msg: ValidatedMessage): void {
    if (!this.cache) return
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
    this.lastMerkleRoot = msg.root
    this.emit('merkle:updated', msg.root, msg.epoch)
  }
}
