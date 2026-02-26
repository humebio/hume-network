import { describe, it, expect } from 'vitest'
import { TOPICS } from '../mqtt-types.js'
import type {
  ProposeMessage,
  VoteMessage,
  ValidatedMessage,
  MerkleMessage,
  SyncRequest,
  SyncResponse,
} from '../mqtt-types.js'
import type { NodeIdentity, SerializedKeypair } from '../crypto-types.js'

describe('mqtt-types', () => {
  it('has all required TOPICS', () => {
    expect(TOPICS.PROPOSE).toBe('hume/patterns/propose')
    expect(TOPICS.VOTE).toBe('hume/patterns/vote')
    expect(TOPICS.VALIDATED).toBe('hume/patterns/validated')
    expect(TOPICS.MERKLE).toBe('hume/patterns/merkle')
    expect(TOPICS.SYNC_REQUEST).toBe('hume/patterns/sync/request')
    expect(TOPICS.SYNC_RESPONSE).toBe('hume/patterns/sync/response')
  })

  it('generates node inbox topic', () => {
    expect(TOPICS.nodeInbox('abc123')).toBe('hume/node/abc123/inbox')
  })

  it('constructs ProposeMessage', () => {
    const msg: ProposeMessage = {
      type: 'propose',
      nodeId: 'node1',
      timestamp: new Date().toISOString(),
      signature: 'sig_abc',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'test' },
        outcome: { metric: 'speed', change: '+10%', confidence: 0.7 },
      },
      category: 'developer',
      contentHash: 'hash123',
      localConfidence: 0.7,
      localObservations: 5,
    }
    expect(msg.type).toBe('propose')
  })

  it('constructs VoteMessage', () => {
    const msg: VoteMessage = {
      type: 'vote',
      nodeId: 'node2',
      timestamp: new Date().toISOString(),
      signature: 'sig_def',
      patternId: 'pat_001',
      vote: 'for',
      localObservations: 3,
    }
    expect(msg.vote).toBe('for')
  })

  it('constructs ValidatedMessage', () => {
    const msg: ValidatedMessage = {
      type: 'validated',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig_hub',
      patternId: 'pat_001',
      contentHash: 'hash123',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'test' },
        outcome: { metric: 'speed', change: '+10%', confidence: 0.7 },
      },
      category: 'developer',
      status: 'validated',
      weight: 5,
      votesFor: 8,
      votesAgainst: 1,
    }
    expect(msg.status).toBe('validated')
  })

  it('constructs MerkleMessage', () => {
    const msg: MerkleMessage = {
      type: 'merkle',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig_hub',
      root: 'merkle_root_abc',
      patternCount: 42,
      epoch: 1,
    }
    expect(msg.epoch).toBe(1)
  })

  it('constructs SyncRequest', () => {
    const msg: SyncRequest = {
      type: 'sync_request',
      nodeId: 'node1',
      timestamp: new Date().toISOString(),
      signature: 'sig_abc',
      lastMerkleRoot: null,
      knownPatterns: null,
    }
    expect(msg.lastMerkleRoot).toBeNull()
  })

  it('constructs SyncResponse', () => {
    const msg: SyncResponse = {
      type: 'sync_response',
      nodeId: 'hub',
      timestamp: new Date().toISOString(),
      signature: 'sig_hub',
      patterns: [
        {
          id: 'pat_001',
          contentHash: 'hash123',
          content: {
            context: { time: 'morning', activity: 'coding' },
            action: { type: 'workflow', description: 'test' },
            outcome: { metric: 'speed', change: '+10%', confidence: 0.7 },
          },
          category: 'developer',
          weight: 5,
        },
      ],
      merkleRoot: 'root_abc',
      epoch: 2,
    }
    expect(msg.patterns).toHaveLength(1)
  })
})

describe('crypto-types', () => {
  it('constructs NodeIdentity', () => {
    const identity: NodeIdentity = {
      nodeId: 'abcdef1234567890',
      publicKey: 'base64pubkey==',
    }
    expect(identity.nodeId).toHaveLength(16)
  })

  it('constructs SerializedKeypair', () => {
    const kp: SerializedKeypair = {
      publicKey: 'base64pub==',
      privateKey: 'base64priv==',
    }
    expect(kp.publicKey).toBeDefined()
    expect(kp.privateKey).toBeDefined()
  })
})
