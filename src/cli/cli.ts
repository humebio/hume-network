#!/usr/bin/env node
/**
 * hume-network — unified CLI for the Hume Network.
 *
 * One-shot commands (connect → act → disconnect):
 *   hume-network propose   — Propose a pattern to the network
 *   hume-network vote      — Vote on a pattern
 *   hume-network sync      — Request sync from hub (bloom filter gossip)
 *
 * Local-only commands (no MQTT needed):
 *   hume-network list      — List cached patterns
 *   hume-network status    — Show node status
 *
 * Persistent commands:
 *   hume-network listen    — Stream network events as JSON lines
 *   hume-network node      — Start the node daemon
 *   hume-network hub       — Start the hub daemon
 */

const USAGE = `Usage: hume-network <command> [options]

Commands:
  propose   Propose a pattern to the network
  vote      Vote on a pattern
  sync      Request sync from hub (bloom filter gossip)
  observe   Feed an observation to the pattern miner
  list      List cached patterns (local, no MQTT)
  status    Show node status (local, no MQTT)
  listen    Stream network events (JSON lines)
  node      Start the node daemon (long-lived)
  hub       Start the hub daemon (long-lived)

Options:
  --help    Show this help message

Environment:
  MQTT_URL           MQTT broker URL (default: mqtt://localhost:1883)
  MQTT_USERNAME      MQTT auth username
  MQTT_PASSWORD      MQTT auth password
  NODE_KEYPAIR_PATH  Ed25519 keypair path (default: .hume-network/keypair.json)
  NODE_DB_PATH       SQLite cache path (default: .hume-network/patterns.db)
`

async function main() {
  const cmd = process.argv[2]

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(USAGE)
    process.exit(cmd ? 0 : 1)
  }

  switch (cmd) {
    case 'propose':
      await import('./cmd-propose.js')
      break
    case 'vote':
      await import('./cmd-vote.js')
      break
    case 'sync':
      await import('./cmd-sync.js')
      break
    case 'observe':
      await import('./cmd-observe.js')
      break
    case 'list':
      await import('./cmd-list.js')
      break
    case 'status':
      await import('./cmd-status.js')
      break
    case 'listen':
      await import('./cmd-listen.js')
      break
    case 'node':
      await import('./node-cli.js')
      break
    case 'hub':
      await import('./hub-cli.js')
      break
    default:
      console.error(`Unknown command: ${cmd}\n`)
      console.log(USAGE)
      process.exit(1)
  }
}

main().catch((err) => {
  console.error('Fatal:', err.message ?? err)
  process.exit(1)
})
