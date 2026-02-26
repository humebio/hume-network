import type { NetworkTool } from './tool-types.js'
import { jsonResult, errorResult } from './tool-types.js'
import type { NetworkNode } from '../node/network-node.js'

export function createNetworkStatusTool(node: NetworkNode): NetworkTool {
  return {
    name: 'network_status',
    label: 'Network Status',
    description: 'Get the current status of the network node: identity, connection, cached pattern count.',
    group: 'network',
    parameters: {
      type: 'object',
      properties: {},
    },
    async execute() {
      const identity = node.getIdentity()
      const patterns = node.getPatterns()

      return jsonResult({
        connected: !!identity,
        nodeId: identity?.nodeId ?? null,
        cachedPatterns: patterns.length,
        byCategory: {
          productivity: patterns.filter((p) => p.category === 'productivity').length,
          developer: patterns.filter((p) => p.category === 'developer').length,
          trading: patterns.filter((p) => p.category === 'trading').length,
          automation: patterns.filter((p) => p.category === 'automation').length,
          tools: patterns.filter((p) => p.category === 'tools').length,
        },
      })
    },
  }
}
