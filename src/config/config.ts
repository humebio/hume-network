import { z } from 'zod'

// ── MQTT config ─────────────────────────────────────────────────
export const HUME_MQTT_URL = 'mqtts://26bbbe28d70e43c8ae56d4a499436313.s1.eu.hivemq.cloud:8883'
export const HUME_MQTT_USERNAME = 'humebio'
export const HUME_MQTT_PASSWORD = 'tFMj!93zSqf4DPn'

// ── Hub identity (public key for verifying hub-signed messages) ──
export const HUME_HUB_PUBLIC_KEY = 'MCowBQYDK2VwAyEA0/R2cS7c5LdmCy+lH8kx6ljuxLkXdaDDhYw7a6BhmVw='

export const mqttConfigSchema = z.object({
  url: z.string().url().default(HUME_MQTT_URL),
  username: z.string().default(HUME_MQTT_USERNAME),
  password: z.string().default(HUME_MQTT_PASSWORD),
  clientIdPrefix: z.string().default('hume-node'),
  keepalive: z.number().int().positive().default(60),
  reconnectPeriod: z.number().int().nonnegative().default(5000),
})

export type MqttConfig = z.infer<typeof mqttConfigSchema>

// ── Hub config ──────────────────────────────────────────────────
export const hubConfigSchema = z.object({
  /** PostgreSQL connection string */
  pgUrl: z.string().default('postgresql://localhost:5432/hume_network'),
  /** Minimum votes required for validation */
  minVotesForValidation: z.number().int().positive().default(3),
  /** Vote threshold ratio (votesFor / total >= threshold) */
  voteThreshold: z.number().min(0).max(1).default(0.6),
  /** How long a pattern stays in 'proposed' before expiring (ms) */
  proposalTtlMs: z.number().int().positive().default(24 * 60 * 60 * 1000), // 24h
  /** Merkle root publish interval (ms) */
  merkleIntervalMs: z.number().int().positive().default(5 * 60 * 1000), // 5min
  /** GC interval for expiring/purging stale patterns (ms) */
  gcIntervalMs: z.number().int().positive().default(60 * 60 * 1000), // 1h
  /** HTTP API port (0 = disabled) */
  httpPort: z.number().int().nonnegative().default(3400),
})

export type HubConfig = z.infer<typeof hubConfigSchema>

// ── Node config ─────────────────────────────────────────────────
export const nodeConfigSchema = z.object({
  /** Path to keypair file */
  keypairPath: z.string().default('.hume-network/keypair.json'),
  /** Path to SQLite database */
  dbPath: z.string().default('.hume-network/patterns.db'),
  /** Pattern categories to participate in */
  categories: z
    .array(z.enum(['productivity', 'developer', 'trading', 'automation', 'tools']))
    .default(['productivity', 'developer', 'trading', 'automation', 'tools']),
  /** Minimum local confidence before proposing */
  minConfidence: z.number().min(0).max(1).default(0.5),
  /** Minimum local observations before proposing */
  minObservations: z.number().int().positive().default(3),
  /** Auto-propose patterns when threshold met */
  autoPropose: z.boolean().default(false),
  /** Sync interval (ms) */
  syncIntervalMs: z.number().int().positive().default(15 * 60 * 1000), // 15min
  /** Hub public key (base64 SPKI) for verifying hub-signed messages */
  hubPublicKey: z.string().default(HUME_HUB_PUBLIC_KEY),
})

export type NodeConfig = z.infer<typeof nodeConfigSchema>

// ── Miner config ───────────────────────────────────────────────
export const minerConfigSchema = z.object({
  /** Enable the pattern miner */
  enabled: z.boolean().default(false),
  /** Min observations before a pattern is ready to propose */
  minObservations: z.number().int().positive().default(3),
  /** Min confidence before a pattern is ready to propose */
  minConfidence: z.number().min(0).max(1).default(0.5),
  /** Max observations to cap confidence at 1.0 */
  maxObservations: z.number().int().positive().default(20),
})

export type MinerConfigSchema = z.infer<typeof minerConfigSchema>

// ── Collector config ──────────────────────────────────────────
export const collectorConfigSchema = z.object({
  /** Collector IDs to load (e.g. ['dev']) */
  collectors: z.array(z.string()).default([]),
  /** Default collection interval (ms) — overridable per collector */
  defaultIntervalMs: z.number().int().positive().default(5 * 60 * 1000), // 5min
  /** Per-collector options: key = collector id */
  collectorOptions: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
})

export type CollectorConfig = z.infer<typeof collectorConfigSchema>

// ── Full network config ─────────────────────────────────────────
export const networkConfigSchema = z.object({
  mqtt: mqttConfigSchema.default({}),
  hub: hubConfigSchema.optional(),
  node: nodeConfigSchema.default({}),
  miner: minerConfigSchema.default({}),
  collectors: collectorConfigSchema.default({}),
})

export type NetworkConfig = z.infer<typeof networkConfigSchema>

/** Parse and validate config with defaults */
export function createNetworkConfig(input: unknown = {}): NetworkConfig {
  return networkConfigSchema.parse(input)
}
