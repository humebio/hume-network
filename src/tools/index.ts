import type { NetworkNode } from '../node/network-node.js'
import type { NetworkTool } from './tool-types.js'
import { createNetworkProposeTool } from './network-propose.js'
import { createNetworkVoteTool } from './network-vote.js'
import { createNetworkPatternsTool } from './network-patterns.js'
import { createNetworkStatusTool } from './network-status.js'
import { createNetworkObserveTool } from './network-observe.js'
import { createNetworkMinedTool } from './network-mined.js'

export type { NetworkTool, ToolResult, ToolResultContent, ToolParamSchema } from './tool-types.js'
export { textResult, errorResult, jsonResult } from './tool-types.js'
export { createNetworkProposeTool } from './network-propose.js'
export { createNetworkVoteTool } from './network-vote.js'
export { createNetworkPatternsTool } from './network-patterns.js'
export { createNetworkStatusTool } from './network-status.js'
export { createNetworkObserveTool } from './network-observe.js'
export { createNetworkMinedTool } from './network-mined.js'
export { createNetworkToolFactories } from './factories.js'

/** Create all 6 network tools for a given node */
export function createNetworkTools(node: NetworkNode): NetworkTool[] {
  return [
    createNetworkProposeTool(node),
    createNetworkVoteTool(node),
    createNetworkPatternsTool(node),
    createNetworkStatusTool(node),
    createNetworkObserveTool(node),
    createNetworkMinedTool(node),
  ]
}
