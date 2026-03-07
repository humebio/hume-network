#!/usr/bin/env node
/**
 * hume-network hub CLI — starts the pattern hub that receives proposals,
 * tallies votes, promotes/rejects patterns, and publishes merkle roots.
 *
 * Usage:
 *   npx hume-network-hub
 *   PG_URL=postgresql://user:pass@db:5432/hume_network npx hume-network-hub
 *
 * Env vars:
 *   MQTT_URL              — MQTT broker URL (default: mqtt://localhost:1883)
 *   MQTT_USERNAME         — MQTT auth username
 *   MQTT_PASSWORD         — MQTT auth password
 *   PG_URL                — PostgreSQL connection string (default: postgresql://localhost:5432/hume_network)
 *   HUB_KEYPAIR_PATH      — Hub Ed25519 keypair file (default: .hume-network/hub-keypair.json)
 *   HUB_MIN_VOTES         — Min votes for validation (default: 3)
 *   HUB_VOTE_THRESHOLD    — Vote threshold ratio 0-1 (default: 0.6)
 *   HUB_PROPOSAL_TTL_MS   — Proposal expiry ms (default: 86400000 / 24h)
 *   HUB_MERKLE_INTERVAL_MS — Merkle publish interval ms (default: 300000 / 5min)
 */
import 'dotenv/config'
import { createNetworkConfig } from '../config/config.js'
import { KeypairManager } from '../node/keypair-manager.js'
import { HubService } from '../hub/hub-service.js'
import pino from 'pino'

const log = pino({ name: 'hume-network-hub', level: process.env.LOG_LEVEL ?? 'info' })

function buildConfigFromEnv() {
  return createNetworkConfig({
    mqtt: {
      url: process.env.MQTT_URL,
      username: process.env.MQTT_USERNAME,
      password: process.env.MQTT_PASSWORD,
    },
    hub: {
      ...(process.env.PG_URL ? { pgUrl: process.env.PG_URL } : {}),
      ...(process.env.HUB_MIN_VOTES
        ? { minVotesForValidation: parseInt(process.env.HUB_MIN_VOTES, 10) }
        : {}),
      ...(process.env.HUB_VOTE_THRESHOLD
        ? { voteThreshold: parseFloat(process.env.HUB_VOTE_THRESHOLD) }
        : {}),
      ...(process.env.HUB_PROPOSAL_TTL_MS
        ? { proposalTtlMs: parseInt(process.env.HUB_PROPOSAL_TTL_MS, 10) }
        : {}),
      ...(process.env.HUB_MERKLE_INTERVAL_MS
        ? { merkleIntervalMs: parseInt(process.env.HUB_MERKLE_INTERVAL_MS, 10) }
        : {}),
      ...(process.env.PORT || process.env.HUB_HTTP_PORT
        ? { httpPort: parseInt(process.env.PORT || process.env.HUB_HTTP_PORT!, 10) }
        : {}),
    },
  })
}

async function main() {
  const config = buildConfigFromEnv()
  const hubConfig = config.hub!
  log.info({ mqtt: config.mqtt.url, pg: hubConfig.pgUrl }, 'Starting network hub...')

  // Hub needs its own keypair for signing validated messages + merkle roots
  // Prefer HUB_KEYPAIR_JSON env (for stateless deployments like Railway)
  let keypairMgr: KeypairManager
  if (process.env.HUB_KEYPAIR_JSON) {
    const serialized = JSON.parse(process.env.HUB_KEYPAIR_JSON)
    keypairMgr = KeypairManager.fromSerialized(serialized)
  } else {
    const keypairPath = process.env.HUB_KEYPAIR_PATH ?? '.hume-network/hub-keypair.json'
    keypairMgr = new KeypairManager(keypairPath)
    keypairMgr.init()
  }
  const identity = keypairMgr.getIdentity()
  log.info({ nodeId: identity.nodeId, publicKey: identity.publicKey }, 'Hub identity loaded')

  const hub = new HubService(hubConfig, config.mqtt, identity, keypairMgr.getKeypair())

  // Wire events
  hub.on('started', () => {
    log.info(
      { nodeId: identity.nodeId, httpPort: hubConfig.httpPort },
      'Hub online — listening for proposals and votes',
    )
  })
  hub.on('proposal:received', (patternId, duplicate) => {
    log.info({ patternId, duplicate }, duplicate ? 'Duplicate proposal' : 'New proposal received')
  })
  hub.on('vote:received', (patternId, promoted, rejected) => {
    if (promoted) log.info({ patternId }, 'Pattern promoted to validated')
    else if (rejected) log.info({ patternId }, 'Pattern rejected')
    else log.debug({ patternId }, 'Vote recorded')
  })
  hub.on('merkle:published', (root, epoch) => {
    log.info({ root: root.slice(0, 16), epoch }, 'Merkle root published')
  })
  hub.on('error', (err) => {
    log.error({ err: err.message, stack: err.stack }, 'Hub error')
  })

  // Start
  await hub.start()

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    log.info({ signal }, 'Shutting down...')
    await hub.stop()
    log.info('Hub stopped')
    process.exit(0)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((err) => {
  log.fatal({ err }, 'Failed to start hub')
  process.exit(1)
})
