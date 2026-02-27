import type { NetworkTool } from './tool-types.js'
import { jsonResult, errorResult } from './tool-types.js'
import type { NetworkNode } from '../node/network-node.js'
import { PATTERN_CATEGORIES } from '../shared/pattern-types.js'
import type { PatternCategory, TimeOfDay, ActionType } from '../shared/pattern-types.js'

const TIME_VALUES: TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night']
const ACTION_TYPES: ActionType[] = ['workflow', 'tool', 'command', 'config', 'habit']

export function createNetworkObserveTool(node: NetworkNode): NetworkTool {
  return {
    name: 'network_observe',
    label: 'Record Observation',
    description:
      'Feed a raw observation to the pattern miner. The miner groups similar observations ' +
      'into patterns and tracks their frequency. When a pattern crosses the confidence threshold, ' +
      'it becomes ready to propose to the network.',
    group: 'network',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Pattern category',
          required: true,
          enum: [...PATTERN_CATEGORIES],
        },
        time: {
          type: 'string',
          description: 'Time of day',
          required: true,
          enum: TIME_VALUES,
        },
        activity: {
          type: 'string',
          description: 'What the user is doing (e.g. "coding", "reviewing PRs")',
          required: true,
        },
        state: {
          type: 'string',
          description: 'Relevant environmental state (optional)',
        },
        actionType: {
          type: 'string',
          description: 'Type of action observed',
          required: true,
          enum: ACTION_TYPES,
        },
        actionDescription: {
          type: 'string',
          description: 'What was done (e.g. "run tests before commit")',
          required: true,
        },
        metric: {
          type: 'string',
          description: 'Outcome metric (e.g. "ci_failures", "merge_time")',
          required: true,
        },
        change: {
          type: 'string',
          description: 'Outcome change (e.g. "-80%", "+2x faster")',
          required: true,
        },
      },
      required: ['category', 'time', 'activity', 'actionType', 'actionDescription', 'metric', 'change'],
    },
    async execute(params) {
      try {
        const result = node.observe({
          timestamp: new Date().toISOString(),
          category: params.category as PatternCategory,
          context: {
            time: params.time as TimeOfDay,
            activity: params.activity as string,
            state: params.state as string | undefined,
          },
          action: {
            type: params.actionType as ActionType,
            description: params.actionDescription as string,
          },
          outcome: {
            metric: params.metric as string,
            change: params.change as string,
          },
        })

        if (!result) {
          return errorResult('Miner is not enabled. Set miner.enabled=true in config.')
        }

        return jsonResult({
          contentHash: result.contentHash,
          observations: result.observations,
          confidence: Math.round(result.confidence * 1000) / 1000,
          proposed: result.proposed,
          ready: result.observations >= 3 && !result.proposed,
        })
      } catch (err) {
        return errorResult(`Failed to observe: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
  }
}
