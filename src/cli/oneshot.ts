/**
 * Shared helpers for one-shot CLI commands (propose, vote, list, status).
 * Reuses config parsing from node-cli.ts pattern.
 */
import { createNetworkConfig } from '../config/config.js'
import type { NetworkConfig } from '../config/config.js'
import { PatternCache } from '../node/cache.js'
import { NetworkNode } from '../node/network-node.js'
import type { NodeIdentity } from '../shared/crypto-types.js'

/** Build NetworkConfig from environment variables (same pattern as node-cli.ts) */
export function buildConfigFromEnv(): NetworkConfig {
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
    },
  })
}

/** Connect a NetworkNode for one-shot use. Returns { node, identity }. Caller must call node.stop(). */
export async function connectOneShot(
  config: NetworkConfig,
  timeoutMs = 10_000,
): Promise<{ node: NetworkNode; identity: NodeIdentity }> {
  const node = new NetworkNode(config.node, config.mqtt)

  // Set a timeout to prevent hanging
  const timer = setTimeout(() => {
    node.stop().catch(() => {})
    console.error('Connection timed out')
    process.exit(1)
  }, timeoutMs)

  const identity = await node.start()
  clearTimeout(timer)

  return { node, identity }
}

/** Open PatternCache read-only (local-only, no MQTT needed) */
export function openCache(dbPath?: string): PatternCache {
  const config = buildConfigFromEnv()
  const path = dbPath ?? config.node.dbPath
  return new PatternCache(path)
}

/** Print data as formatted JSON to stdout */
export function printJson(data: unknown): void {
  console.log(JSON.stringify(data, null, 2))
}

/** Parse a CLI argument value: --key value or --key=value */
export function getArg(args: string[], name: string): string | undefined {
  const prefix = `--${name}=`
  for (let i = 0; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1]
    if (args[i]!.startsWith(prefix)) return args[i]!.slice(prefix.length)
  }
  return undefined
}
