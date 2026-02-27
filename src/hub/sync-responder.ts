import { BloomFilter } from '../shared/bloom-filter.js'
import { TOPICS } from '../shared/mqtt-types.js'
import type { SyncRequest, SyncResponse } from '../shared/mqtt-types.js'
import type { PatternStore } from './pg-store.js'
import type { PatternLifecycle } from './lifecycle.js'
import type { NetworkMqttClient } from '../node/mqtt-client.js'
import type { NodeIdentity } from '../shared/crypto-types.js'
import type { NodeKeypair } from '../shared/crypto-types.js'
import { signPayload } from '../crypto/sign.js'

const MAX_BATCH_SIZE = 50

export interface SyncResponderDeps {
  store: PatternStore
  lifecycle: PatternLifecycle
  mqtt: NetworkMqttClient
  identity: NodeIdentity
  keypair: NodeKeypair
}

export class SyncResponder {
  private readonly deps: SyncResponderDeps

  constructor(deps: SyncResponderDeps) {
    this.deps = deps
  }

  /** Handle an incoming sync request: find missing patterns and respond */
  async handleSyncRequest(msg: SyncRequest): Promise<number> {
    // 1. Get all validated patterns
    const validatedPatterns = await this.deps.store.listByStatus('validated')

    // 2. Filter out patterns the node already has (via bloom filter)
    let missingPatterns = validatedPatterns
    if (msg.knownPatterns) {
      const bf = BloomFilter.deserialize(msg.knownPatterns)
      missingPatterns = validatedPatterns.filter((p) => !bf.has(p.contentHash))
    }

    // 3. Batch — send at most MAX_BATCH_SIZE patterns
    const batch = missingPatterns.slice(0, MAX_BATCH_SIZE)

    // 4. Get current merkle root
    const { root, count } = await this.deps.lifecycle.computeMerkleRoot()

    // 5. Build response
    const patterns = batch.map((p) => ({
      id: p.id,
      contentHash: p.contentHash,
      content: p.content,
      category: p.category,
      weight: p.weight,
    }))

    const unsigned = {
      type: 'sync_response' as const,
      nodeId: this.deps.identity.nodeId,
      timestamp: new Date().toISOString(),
      patterns,
      merkleRoot: root,
      epoch: count,
    }
    const signature = signPayload(JSON.stringify(unsigned), this.deps.keypair.privateKey)
    const response: SyncResponse = { ...unsigned, signature }

    // 6. Publish to the requesting node's inbox
    await this.deps.mqtt.publish(TOPICS.nodeInbox(msg.nodeId), response)

    return patterns.length
  }
}
