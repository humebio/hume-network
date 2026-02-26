/**
 * ToolFactory adapters — OpenClaw compatible.
 *
 * OpenClaw ToolFactory pattern: (ctx: ToolContext) => Tool | null
 * Our NetworkTool has the same shape minus the ctx param in execute.
 *
 * Usage in consumer (start.ts):
 *   import { createNetworkToolFactories } from '@humebio/hume-network'
 *   const networkFactories = createNetworkToolFactories(node)
 *   registry.registerFromFactories([...ALL_TOOL_FACTORIES, ...networkFactories], ctx)
 */
import type { NetworkNode } from '../node/network-node.js'
import { createNetworkTools } from './index.js'

/**
 * Wraps the 4 network tools into OpenClaw ToolFactory format.
 * Each factory closes over the NetworkNode instance and ignores ToolContext
 * (network tools get their deps from the node, not from ctx).
 */
export function createNetworkToolFactories(node: NetworkNode) {
  return createNetworkTools(node).map((tool) => {
    // ToolFactory = (ctx) => HumeCoreTool | null
    return (_ctx?: unknown) => ({
      name: tool.name,
      label: tool.label,
      description: tool.description,
      group: tool.group,
      parameters: tool.parameters,
      execute: (params: Record<string, unknown>, _toolCtx?: unknown) => tool.execute(params),
    })
  })
}
