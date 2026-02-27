import type { NetworkTool } from './tool-types.js'
import { jsonResult, errorResult } from './tool-types.js'
import type { NetworkNode } from '../node/network-node.js'

export function createNetworkMinedTool(node: NetworkNode): NetworkTool {
  return {
    name: 'network_mined',
    label: 'List Mined Patterns',
    description:
      'List patterns discovered by the local pattern miner. ' +
      'Shows all mined patterns with their observation count, confidence, and proposal status. ' +
      'Use filter=ready to see only patterns that have met the threshold but have not been proposed yet.',
    group: 'network',
    parameters: {
      type: 'object',
      properties: {
        filter: {
          type: 'string',
          description: 'Filter patterns: "all" (default), "ready" (threshold met, not proposed)',
          enum: ['all', 'ready'],
        },
      },
      required: [],
    },
    async execute(params) {
      try {
        const miner = node.getMiner()
        if (!miner) {
          return errorResult('Miner is not enabled. Set miner.enabled=true in config.')
        }

        const filter = (params.filter as string) || 'all'
        const patterns = filter === 'ready' ? miner.getReadyPatterns() : miner.getPatterns()

        return jsonResult({
          filter,
          total: patterns.length,
          patterns: patterns.map((p) => ({
            contentHash: p.contentHash,
            category: p.category,
            observations: p.observations,
            confidence: Math.round(p.confidence * 1000) / 1000,
            proposed: p.proposed,
            firstSeen: p.firstSeen,
            lastSeen: p.lastSeen,
            context: p.content.context,
            action: p.content.action,
            outcome: p.content.outcome,
          })),
        })
      } catch (err) {
        return errorResult(`Failed to list mined patterns: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
  }
}
