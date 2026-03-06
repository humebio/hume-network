#!/usr/bin/env node
/**
 * hume-network node CLI — starts a network node that connects to the hub
 * via MQTT, caches validated patterns locally, and exposes tools for the LLM.
 *
 * Usage:
 *   npx hume-network-node
 *   MQTT_URL=mqtt://hub:1883 npx hume-network-node
 *
 * Env vars:
 *   MQTT_URL           — MQTT broker URL (default: mqtt://localhost:1883)
 *   MQTT_USERNAME      — MQTT auth username
 *   MQTT_PASSWORD      — MQTT auth password
 *   NODE_KEYPAIR_PATH  — Ed25519 keypair file (default: .hume-network/keypair.json)
 *   NODE_DB_PATH       — SQLite cache path (default: .hume-network/patterns.db)
 *   NODE_CATEGORIES    — Comma-separated categories (default: all)
 *   NODE_MIN_CONFIDENCE — Min confidence to propose (default: 0.5)
 *   NODE_AUTO_PROPOSE  — Auto-propose patterns (default: false)
 *   MINER_ENABLED      — Enable the pattern miner (default: false)
 *   MINER_MIN_OBS      — Min observations before ready (default: 3)
 *   MINER_MIN_CONF     — Min confidence before ready (default: 0.5)
 *   MINER_MAX_OBS      — Max observations to cap confidence (default: 20)
 *   COLLECTORS          — Comma-separated collector IDs (e.g. "dev")
 *   COLLECTOR_INTERVAL_MS — Default collection interval in ms (default: 300000)
 */
import 'dotenv/config'
import { createNetworkConfig } from '../config/config.js'
import { NetworkNode } from '../node/network-node.js'
import pino from 'pino'

const log = pino({ name: 'hume-network-node', level: process.env.LOG_LEVEL ?? 'info' })

function buildConfigFromEnv() {
  const categories = process.env.NODE_CATEGORIES?.split(',').map((c) => c.trim()) as
    | ('productivity' | 'developer' | 'trading' | 'automation' | 'tools')[]
    | undefined

  return createNetworkConfig({
    mqtt: {
      url: process.env.MQTT_URL,
      username: process.env.MQTT_USERNAME,
      password: process.env.MQTT_PASSWORD,
    },
    node: {
      keypairPath: process.env.NODE_KEYPAIR_PATH,
      dbPath: process.env.NODE_DB_PATH,
      ...(categories ? { categories } : {}),
      ...(process.env.NODE_MIN_CONFIDENCE
        ? { minConfidence: parseFloat(process.env.NODE_MIN_CONFIDENCE) }
        : {}),
      ...(process.env.NODE_MIN_OBSERVATIONS
        ? { minObservations: parseInt(process.env.NODE_MIN_OBSERVATIONS, 10) }
        : {}),
      ...(process.env.NODE_AUTO_PROPOSE
        ? { autoPropose: process.env.NODE_AUTO_PROPOSE === 'true' }
        : {}),
    },
    miner: {
      ...(process.env.MINER_ENABLED ? { enabled: process.env.MINER_ENABLED === 'true' } : {}),
      ...(process.env.MINER_MIN_OBS
        ? { minObservations: parseInt(process.env.MINER_MIN_OBS, 10) }
        : {}),
      ...(process.env.MINER_MIN_CONF
        ? { minConfidence: parseFloat(process.env.MINER_MIN_CONF) }
        : {}),
      ...(process.env.MINER_MAX_OBS
        ? { maxObservations: parseInt(process.env.MINER_MAX_OBS, 10) }
        : {}),
    },
    collectors: {
      ...(process.env.COLLECTORS
        ? { collectors: process.env.COLLECTORS.split(',').map((c) => c.trim()).filter(Boolean) }
        : {}),
      ...(process.env.COLLECTOR_INTERVAL_MS
        ? { defaultIntervalMs: parseInt(process.env.COLLECTOR_INTERVAL_MS, 10) }
        : {}),
    },
  })
}

async function main() {
  const config = buildConfigFromEnv()
  log.info({ mqtt: config.mqtt.url }, 'Starting network node...')

  const node = new NetworkNode(config.node, config.mqtt, config.miner)

  // Wire events
  node.on('started', (identity) => {
    log.info({ nodeId: identity.nodeId }, 'Node connected to network')
  })
  node.on('pattern:received', (pattern) => {
    log.info({ id: pattern.id, category: pattern.category, weight: pattern.weight }, 'Pattern received')
  })
  node.on('pattern:proposed', (hash) => {
    log.info({ contentHash: hash }, 'Pattern proposed')
  })
  node.on('pattern:mined', (pattern) => {
    log.info(
      { hash: pattern.contentHash, category: pattern.category, observations: pattern.observations },
      'Pattern mined',
    )
  })
  node.on('pattern:ready', (pattern) => {
    log.info(
      { hash: pattern.contentHash, confidence: pattern.confidence, observations: pattern.observations },
      'Pattern ready to propose',
    )
  })
  node.on('merkle:updated', (root, epoch) => {
    log.debug({ root: root.slice(0, 16), epoch }, 'Merkle root updated')
  })
  node.on('error', (err) => {
    log.error({ err }, 'Node error')
  })

  // Start
  const identity = await node.start()
  const minerStatus = config.miner.enabled ? 'enabled' : 'disabled'
  log.info(
    { nodeId: identity.nodeId, categories: config.node.categories, miner: minerStatus },
    'Node ready — listening for patterns',
  )

  // ── Load collectors ───────────────────────────────────────────
  const collectors: Array<{ stop(): Promise<void> }> = []

  if (config.collectors.collectors.length > 0) {
    if (!config.miner.enabled) {
      log.warn('Collectors configured but miner is disabled — observations will be dropped')
    }

    for (const id of config.collectors.collectors) {
      try {
        const collector = await loadCollector(id, config)
        collector.on('collector:started', (meta: { id: string }) => {
          log.info({ collector: meta.id }, 'Collector started')
        })
        collector.on('collector:collected', (count: number, meta: { id: string }) => {
          log.debug({ collector: meta.id, observations: count }, 'Collector tick')
        })
        collector.on('collector:error', (err: Error, meta: { id: string }) => {
          log.error({ collector: meta.id, err }, 'Collector error')
        })

        await collector.start((obs: import('../miner/miner-types.js').Observation) => {
          const result = node.observe(obs)
          if (result) {
            log.debug(
              { hash: result.contentHash, observations: result.observations },
              'Observation ingested',
            )
          }
        })
        collectors.push(collector)
      } catch (err) {
        log.warn({ collector: id, err }, 'Failed to load collector — skipping')
      }
    }
  }

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    log.info({ signal }, 'Shutting down...')
    for (const c of collectors) {
      await c.stop().catch(() => {})
    }
    await node.stop()
    log.info('Node stopped')
    process.exit(0)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

/** Dynamic-import a collector by ID */
async function loadCollector(id: string, config: ReturnType<typeof buildConfigFromEnv>) {
  const packageMap: Record<string, [string, string]> = {
    dev: ['@humebio/collector-dev', '../../packages/collector-dev/src/index.ts'],
    system: ['@humebio/collector-system', '../../packages/collector-system/src/index.ts'],
  }

  const entry = packageMap[id]
  if (!entry) {
    throw new Error(`Unknown collector: "${id}". Available: ${Object.keys(packageMap).join(', ')}`)
  }

  // Try package name first, fallback to relative path (for tsx/dev mode)
  let mod: any
  try {
    mod = await import(entry[0])
  } catch {
    mod = await import(entry[1])
  }

  // Convention: PascalCase collector class = DevCollector, etc.
  const className = `${id.charAt(0).toUpperCase()}${id.slice(1)}Collector`
  const CollectorClass = mod[className] ?? mod.default

  if (!CollectorClass) {
    throw new Error(`Collector package "${entry[0]}" has no "${className}" or default export`)
  }

  const options = config.collectors.collectorOptions[id] ?? {}

  return new CollectorClass(
    { intervalMs: config.collectors.defaultIntervalMs },
    options,
  )
}

main().catch((err) => {
  log.fatal({ err }, 'Failed to start node')
  process.exit(1)
})
