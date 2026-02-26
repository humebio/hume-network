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
   * Returns the content hash if published, null if rejected.
   */
  async propose(
    content: PatternContent,
    category: PatternCategory,
    localObservations: number,
  ): Promise<string | null> {
    // Check thresholds
    if (content.outcome.confidence < this.config.minConfidence) return null
    if (localObservations < this.config.minObservations) return null

    // Check for duplicate
    const contentHash = hashContent(content)
    if (this.cache.getByHash(contentHash)) return null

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
    await this.mqtt.publish(TOPICS.PROPOSE, signed)
    return contentHash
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
