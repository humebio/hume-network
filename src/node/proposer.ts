import { hashContent } from '../crypto/hash.js'
import { signPayload } from '../crypto/sign.js'
import { TOPICS } from '../shared/mqtt-types.js'
import type { ProposeMessage, VoteMessage } from '../shared/mqtt-types.js'
import type { PatternContent, PatternCategory } from '../shared/pattern-types.js'
import type { NodeKeypair, NodeIdentity } from '../shared/crypto-types.js'
import type { NetworkMqttClient } from './mqtt-client.js'
import type { PatternCache } from './cache.js'

export interface ProposerConfig {
  minConfidence: number
  minObservations: number
}

export class PatternProposer {
  private readonly mqtt: NetworkMqttClient
  private readonly cache: PatternCache
  private readonly identity: NodeIdentity
  private readonly keypair: NodeKeypair
  private readonly config: ProposerConfig

  constructor(
    mqtt: NetworkMqttClient,
    cache: PatternCache,
    identity: NodeIdentity,
    keypair: NodeKeypair,
    config: ProposerConfig,
  ) {
    this.mqtt = mqtt
    this.cache = cache
    this.identity = identity
    this.keypair = keypair
    this.config = config
  }

  /**
   * Propose a pattern to the network.
   * Returns the content hash if published, null if rejected (with reason).
   */
  async propose(
    content: PatternContent,
    category: PatternCategory,
    localObservations: number,
  ): Promise<{ hash: string | null; reason?: string }> {
    // Check thresholds
    if (content.outcome.confidence < this.config.minConfidence) {
      return { hash: null, reason: `confidence ${content.outcome.confidence} < min ${this.config.minConfidence}` }
    }
    if (localObservations < this.config.minObservations) {
      return { hash: null, reason: `observations ${localObservations} < min ${this.config.minObservations}` }
    }

    // Check for duplicate
    const contentHash = hashContent(content)
    if (this.cache.getByHash(contentHash)) {
      return { hash: null, reason: `duplicate in cache: ${contentHash.slice(0, 12)}` }
    }

    // Check MQTT connection
    if (!this.mqtt.connected) {
      return { hash: null, reason: 'MQTT not connected' }
    }

    // Build unsigned payload for signing
    const unsigned = {
      type: 'propose' as const,
      nodeId: this.identity.nodeId,
      timestamp: new Date().toISOString(),
      content,
      category,
      contentHash,
      localConfidence: content.outcome.confidence,
      localObservations,
    }
    const payload = JSON.stringify(unsigned)
    const signature = signPayload(payload, this.keypair.privateKey)

    const signed: ProposeMessage = { ...unsigned, signature }

    // Publish with timeout guard (QoS 1 can hang if broker unreachable)
    await Promise.race([
      this.mqtt.publish(TOPICS.PROPOSE, signed),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MQTT publish timeout (10s)')), 10_000),
      ),
    ])

    return { hash: contentHash }
  }

  /** Vote on a pattern */
  async vote(
    patternId: string,
    vote: 'for' | 'against' | 'abstain',
    localObservations: number,
  ): Promise<void> {
    const unsigned = {
      type: 'vote' as const,
      nodeId: this.identity.nodeId,
      timestamp: new Date().toISOString(),
      patternId,
      vote,
      localObservations,
    }
    const payload = JSON.stringify(unsigned)
    const signature = signPayload(payload, this.keypair.privateKey)

    const signed: VoteMessage = { ...unsigned, signature }
    await this.mqtt.publish(TOPICS.VOTE, signed)
  }
}
