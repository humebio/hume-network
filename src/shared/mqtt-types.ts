import type { PatternContent, PatternCategory } from './pattern-types.js'

// ── MQTT topics ─────────────────────────────────────────────────
export const TOPICS = {
  /** Node → Hub: propose a new pattern */
  PROPOSE: 'hume/patterns/propose',
  /** Node → Hub: vote on a pattern */
  VOTE: 'hume/patterns/vote',
  /** Hub → Nodes: pattern validated/rejected */
  VALIDATED: 'hume/patterns/validated',
  /** Hub → Nodes: merkle root update */
  MERKLE: 'hume/patterns/merkle',
  /** Hub → Nodes: sync response */
  SYNC_RESPONSE: 'hume/patterns/sync/response',
  /** Node → Hub: sync request */
  SYNC_REQUEST: 'hume/patterns/sync/request',
  /** Hub → Engine: external stimulus (agent touch) */
  STIMULUS: 'hume/embodiment/stimulus',
  /** Engine → Hub: organism state (retained) */
  ORGANISM_STATE: 'hume/organism/state',
  /** Hub → specific node inbox */
  nodeInbox: (nodeId: string) => `hume/node/${nodeId}/inbox` as const,
} as const

// ── Base message envelope ───────────────────────────────────────
export interface NetworkMessage {
  type: string
  nodeId: string
  timestamp: string   // ISO 8601
  signature: string   // Ed25519 signature of payload
}

// ── Node → Hub messages ─────────────────────────────────────────
export interface ProposeMessage extends NetworkMessage {
  type: 'propose'
  content: PatternContent
  category: PatternCategory
  contentHash: string
  localConfidence: number
  localObservations: number
}

export interface VoteMessage extends NetworkMessage {
  type: 'vote'
  patternId: string
  vote: 'for' | 'against' | 'abstain'
  localObservations: number
}

export interface SyncRequest extends NetworkMessage {
  type: 'sync_request'
  lastMerkleRoot: string | null
  /** Bloom filter of known pattern hashes (base64-encoded) */
  knownPatterns: string | null
}

// ── Hub → Node messages ─────────────────────────────────────────
export interface ValidatedMessage extends NetworkMessage {
  type: 'validated'
  patternId: string
  contentHash: string
  content: PatternContent
  category: PatternCategory
  status: 'validated' | 'rejected'
  weight: number
  votesFor: number
  votesAgainst: number
}

export interface MerkleMessage extends NetworkMessage {
  type: 'merkle'
  root: string
  patternCount: number
  epoch: number
}

export interface SyncResponse extends NetworkMessage {
  type: 'sync_response'
  patterns: Array<{
    id: string
    contentHash: string
    content: PatternContent
    category: PatternCategory
    weight: number
  }>
  merkleRoot: string
  epoch: number
}

/** Stimulus message — external agent touching the organism */
export interface StimulusMessage {
  type: 'stimulus'
  stimulusType: 'pulse'
  position: { x: number; y: number; z: number }
  intensity: number       // 0..1, reputation-scaled
  color?: string          // hex e.g. '#ff5500'
  nodeId?: string
  timestamp: string
}

// ── Union types ─────────────────────────────────────────────────
export type NodeToHubMessage = ProposeMessage | VoteMessage | SyncRequest
export type HubToNodeMessage = ValidatedMessage | MerkleMessage | SyncResponse
export type AnyNetworkMessage = NodeToHubMessage | HubToNodeMessage | StimulusMessage
