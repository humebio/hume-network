/**
 * hume-network status — local-only: show node info, cache stats, config.
 *
 * Usage:
 *   hume-network status
 */
import { existsSync } from 'node:fs'
import { buildConfigFromEnv, openCache, printJson } from './oneshot.js'
import { KeypairManager } from '../node/keypair-manager.js'
import { PATTERN_CATEGORIES } from '../shared/pattern-types.js'
import type { PatternCategory } from '../shared/pattern-types.js'

function run() {
  const config = buildConfigFromEnv()

  // Keypair info
  let nodeId: string | null = null
  const keypairExists = existsSync(config.node.keypairPath)
  if (keypairExists) {
    const kp = new KeypairManager(config.node.keypairPath)
    const identity = kp.init()
    nodeId = identity.nodeId
  }

  // Cache stats
  let totalPatterns = 0
  const categoryBreakdown: Record<string, number> = {}
  const dbExists = existsSync(config.node.dbPath)

  if (dbExists) {
    const cache = openCache(config.node.dbPath)
    try {
      totalPatterns = cache.count()
      for (const cat of PATTERN_CATEGORIES) {
        const patterns = cache.list(cat as PatternCategory)
        if (patterns.length > 0) categoryBreakdown[cat] = patterns.length
      }
    } finally {
      cache.close()
    }
  }

  printJson({
    nodeId,
    keypairPath: config.node.keypairPath,
    keypairExists,
    dbPath: config.node.dbPath,
    dbExists,
    mqttUrl: config.node ? config.mqtt.url : null,
    totalPatterns,
    categories: categoryBreakdown,
  })
}

run()
