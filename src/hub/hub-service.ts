import { EventEmitter } from 'node:events'
import type { HubConfig, MqttConfig } from '../config/config.js'
import type { NodeIdentity } from '../shared/crypto-types.js'
import { TOPICS } from '../shared/mqtt-types.js'
import type {
  ProposeMessage,
  VoteMessage,
  SyncRequest,
  ValidatedMessage,
  MerkleMessage,
} from '../shared/mqtt-types.js'
import { NetworkMqttClient } from '../node/mqtt-client.js'
import { PatternStore } from './pg-store.js'
import { PatternLifecycle } from './lifecycle.js'
import { ReputationStore } from './reputation-store.js'
import { ActiveNodeTracker } from './active-node-tracker.js'
import { SyncResponder } from './sync-responder.js'
import { signPayload } from '../crypto/sign.js'
import type { NodeKeypair } from '../shared/crypto-types.js'
import { createHttpServer, startHttpServer } from './http-server.js'
import type { OrganismState } from './http-server.js'
import type { Server } from 'node:http'

export interface HubServiceEvents {
  started: []
  stopped: []
  'proposal:received': [patternId: string, duplicate: boolean]
  'vote:received': [patternId: string, promoted: boolean, rejected: boolean]
  'sync:responded': [nodeId: string, patternCount: number]
  'merkle:published': [root: string, epoch: number]
  'gc:completed': [expired: number, purged: number]
  error: [error: Error]
}

export class HubService extends EventEmitter<HubServiceEvents> {
  private readonly hubConfig: HubConfig
  private readonly mqttConfig: MqttConfig
  private readonly identity: NodeIdentity
  private readonly keypair: NodeKeypair
  private store: PatternStore | null = null
  private reputationStore: ReputationStore | null = null
  private mqttClient: NetworkMqttClient | null = null
  private lifecycle: PatternLifecycle | null = null
  private syncResponder: SyncResponder | null = null
  private merkleTimer: ReturnType<typeof setInterval> | null = null
  private gcTimer: ReturnType<typeof setInterval> | null = null
  private httpServer: Server | null = null
  private nodeTracker: ActiveNodeTracker | null = null
  private epoch = 0
  private organismState: OrganismState | null = null

  constructor(
    hubConfig: HubConfig,
    mqttConfig: MqttConfig,
    identity: NodeIdentity,
    keypair: NodeKeypair,
  ) {
    super()
    this.hubConfig = hubConfig
    this.mqttConfig = mqttConfig
    this.identity = identity
    this.keypair = keypair
  }

  async start(): Promise<void> {
    // 1. Init PG store
    this.store = new PatternStore(this.hubConfig.pgUrl)
    await this.store.init()

    // 1b. Init reputation store
    this.reputationStore = new ReputationStore(this.hubConfig.pgUrl)
    await this.reputationStore.init()

    // 2. Init lifecycle (with reputation) + active node tracker
    this.lifecycle = new PatternLifecycle(this.store, this.hubConfig, this.reputationStore)
    this.nodeTracker = new ActiveNodeTracker()
    this.lifecycle.setNodeTracker(this.nodeTracker)

    // 3. Connect MQTT
    this.mqttClient = new NetworkMqttClient(this.mqttConfig)
    await this.mqttClient.connect(`hub-${this.identity.nodeId}`)

    // 4. Init sync responder
    this.syncResponder = new SyncResponder({
      store: this.store,
      lifecycle: this.lifecycle,
      mqtt: this.mqttClient,
      identity: this.identity,
      keypair: this.keypair,
    })

    // 5. Subscribe to node messages + organism state
    await this.mqttClient.subscribe([TOPICS.PROPOSE, TOPICS.VOTE, TOPICS.SYNC_REQUEST, TOPICS.ORGANISM_STATE])

    // 6. Handle incoming messages
    this.mqttClient.on('message', (topic, msg) => {
      // Cache organism state (plain JSON from engine, not a signed message)
      if (topic === TOPICS.ORGANISM_STATE) {
        this.organismState = msg as unknown as OrganismState
        return
      }

      const handle = async () => {
        if (msg.type === 'propose') {
          await this.handlePropose(msg as ProposeMessage)
        } else if (msg.type === 'vote') {
          await this.handleVote(msg as VoteMessage)
        } else if (msg.type === 'sync_request') {
          await this.handleSyncRequest(msg as SyncRequest)
        }
      }
      handle().catch((err) => {
        this.emit('error', err instanceof Error ? err : new Error(String(err)))
      })
    })

    // 7. Start merkle timer
    this.merkleTimer = setInterval(
      () => this.publishMerkle(),
      this.hubConfig.merkleIntervalMs,
    )

    // 8. Start GC timer
    this.gcTimer = setInterval(
      () => this.runGc(),
      this.hubConfig.gcIntervalMs,
    )

    // 9. Start HTTP server (if port > 0)
    if (this.hubConfig.httpPort > 0) {
      const app = createHttpServer({
        patternStore: this.store,
        reputationStore: this.reputationStore,
        lifecycle: this.lifecycle,
        getEpoch: () => this.epoch,
        hubIdentity: this.identity,
        mqttClient: this.mqttClient,
        getOrganismState: () => this.organismState,
      })
      this.httpServer = await startHttpServer(app, this.hubConfig.httpPort)
    }

    this.emit('started')
  }

  async stop(): Promise<void> {
    if (this.merkleTimer) clearInterval(this.merkleTimer)
    if (this.gcTimer) clearInterval(this.gcTimer)
    if (this.httpServer) {
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()))
      this.httpServer = null
    }
    await this.mqttClient?.disconnect()
    await this.reputationStore?.close()
    await this.store?.close()
    this.emit('stopped')
  }

  private async handlePropose(msg: ProposeMessage): Promise<void> {
    if (!this.lifecycle) return
    this.nodeTracker?.track(msg.nodeId)
    const result = await this.lifecycle.handleProposal(
      msg.content,
      msg.category,
      msg.nodeId,
      msg.localConfidence,
      msg.localObservations,
    )
    this.emit('proposal:received', result.patternId, result.duplicate)

    // Auto-vote: proposing = endorsing, record proposer's 'for' vote
    if (!result.duplicate) {
      const voteResult = await this.lifecycle.handleVote(
        result.patternId,
        msg.nodeId,
        'for',
        msg.localObservations,
      )
      this.emit('vote:received', result.patternId, voteResult.promoted, voteResult.rejected)
      if (voteResult.promoted || voteResult.rejected) {
        await this.publishValidated(result.patternId, voteResult)
      }
    }
  }

  private async handleSyncRequest(msg: SyncRequest): Promise<void> {
    if (!this.syncResponder) return
    try {
      const count = await this.syncResponder.handleSyncRequest(msg)
      this.emit('sync:responded', msg.nodeId, count)
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
    }
  }

  private async handleVote(msg: VoteMessage): Promise<void> {
    if (!this.lifecycle) return
    this.nodeTracker?.track(msg.nodeId)

    const result = await this.lifecycle.handleVote(
      msg.patternId,
      msg.nodeId,
      msg.vote,
      msg.localObservations,
    )

    this.emit('vote:received', result.patternId, result.promoted, result.rejected)

    if (result.promoted || result.rejected) {
      await this.publishValidated(msg.patternId, result)
    }
  }

  /** Publish a validated/rejected message to MQTT */
  private async publishValidated(
    patternId: string,
    result: { votesFor: number; votesAgainst: number; promoted: boolean },
  ): Promise<void> {
    if (!this.mqttClient || !this.store) return
    const pattern = await this.store.get(patternId)
    if (!pattern) return

    const unsigned = {
      type: 'validated' as const,
      nodeId: this.identity.nodeId,
      timestamp: new Date().toISOString(),
      patternId: pattern.id,
      contentHash: pattern.contentHash,
      content: pattern.content,
      category: pattern.category,
      status: result.promoted ? ('validated' as const) : ('rejected' as const),
      weight: pattern.weight,
      votesFor: result.votesFor,
      votesAgainst: result.votesAgainst,
    }
    const signature = signPayload(JSON.stringify(unsigned), this.keypair.privateKey)
    const validated: ValidatedMessage = { ...unsigned, signature }
    await this.mqttClient.publish(TOPICS.VALIDATED, validated)
  }

  private async runGc(): Promise<void> {
    if (!this.lifecycle) return
    try {
      const { expired, purged } = await this.lifecycle.purgeExpired()
      this.emit('gc:completed', expired.length, purged)
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
    }
  }

  private async publishMerkle(): Promise<void> {
    if (!this.lifecycle || !this.mqttClient) return
    try {
      const { root, count } = await this.lifecycle.computeMerkleRoot()
      this.epoch++
      const unsigned = {
        type: 'merkle' as const,
        nodeId: this.identity.nodeId,
        timestamp: new Date().toISOString(),
        root,
        patternCount: count,
        epoch: this.epoch,
      }
      const signature = signPayload(JSON.stringify(unsigned), this.keypair.privateKey)
      const msg: MerkleMessage = { ...unsigned, signature }
      await this.mqttClient.publish(TOPICS.MERKLE, msg)
      this.emit('merkle:published', root, this.epoch)
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
    }
  }
}
