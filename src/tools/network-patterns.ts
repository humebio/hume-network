import type { NetworkTool } from './tool-types.js'
import { jsonResult, errorResult } from './tool-types.js'
import type { NetworkNode } from '../node/network-node.js'
import { PATTERN_CATEGORIES } from '../shared/pattern-types.js'
import type { PatternCategory } from '../shared/pattern-types.js'

export function createNetworkPatternsTool(node: NetworkNode): NetworkTool {
  return {
    name: 'network_patterns',
    label: 'List Network Patterns',
    description:
      'List validated patterns from the network. Optionally filter by category. ' +
      'Use this to learn what the network has discovered.',
    group: 'network',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Filter by category (optional)',
          enum: [...PATTERN_CATEGORIES],
        },
        limit: {
          type: 'number',
          description: 'Max patterns to return (default: 20)',
          minimum: 1,
          maximum: 100,
          default: 20,
        },
      },
    },
    async execute(params) {
      const category = params.category as PatternCategory | undefined
      const limit = (params.limit as number) || 20

      try {
        const patterns = node.getPatterns(category).slice(0, limit)
        return jsonResult({
          count: patterns.length,
          category: category ?? 'all',
          patterns: patterns.map((p) => ({
            id: p.id,
            category: p.category,
            weight: p.weight,
            context: p.content.context,
            action: p.content.action,
            outcome: p.content.outcome,
          })),
        })
      } catch (err) {
        return errorResult(`Failed to list patterns: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
  }
}
