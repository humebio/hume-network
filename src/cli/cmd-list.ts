/**
 * hume-network list — local-only: read SQLite cache, print JSON array.
 *
 * Usage:
 *   hume-network list
 *   hume-network list --category developer
 *   hume-network list --category developer --limit 10
 */
import { openCache, getArg, printJson } from './oneshot.js'
import type { PatternCategory } from '../shared/pattern-types.js'
import { PATTERN_CATEGORIES } from '../shared/pattern-types.js'

function run() {
  const args = process.argv.slice(3)
  const category = getArg(args, 'category') as PatternCategory | undefined
  const limitStr = getArg(args, 'limit')

  if (category && !PATTERN_CATEGORIES.includes(category)) {
    console.error(`Error: invalid category "${category}". Valid: ${PATTERN_CATEGORIES.join(', ')}`)
    process.exit(1)
  }

  const limit = limitStr ? parseInt(limitStr, 10) : undefined
  if (limit !== undefined && (isNaN(limit) || limit < 1)) {
    console.error('Error: --limit must be a positive integer')
    process.exit(1)
  }

  const cache = openCache()
  try {
    let patterns = cache.list(category)
    if (limit) patterns = patterns.slice(0, limit)
    printJson(patterns)
  } finally {
    cache.close()
  }
}

run()
