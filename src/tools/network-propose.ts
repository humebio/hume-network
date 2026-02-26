import type { NetworkTool } from './tool-types.js'
import { textResult, errorResult } from './tool-types.js'
import type { NetworkNode } from '../node/network-node.js'
import type { PatternContent, PatternCategory } from '../shared/pattern-types.js'
import { PATTERN_CATEGORIES } from '../shared/pattern-types.js'

export function createNetworkProposeTool(node: NetworkNode): NetworkTool {
  return {
    name: 'network_propose',
    label: 'Propose Pattern',
    description:
      'Propose a pattern to the network. A pattern describes: context (when/what), action (what was done), outcome (what changed). ' +
      'Only propose patterns observed ≥3 times. Never include personal data. Abstract before proposing.',
    group: 'network',
    parameters: {
      type: 'object',
      properties: {
        time: {
          type: 'string',
          description: 'Time of day',
          enum: ['morning', 'afternoon', 'evening', 'night'],
          required: true,
        },
        activity: {
          type: 'string',
          description: 'What the user is doing (abstracted, no personal details)',
          required: true,
        },
        state: {
          type: 'string',
          description: 'Relevant environmental state (optional)',
        },
        action_type: {
          type: 'string',
          description: 'Type of action',
          enum: ['workflow', 'tool', 'command', 'config', 'habit'],
          required: true,
        },
        action_description: {
          type: 'string',
          description: 'What was done (abstracted)',
          required: true,
        },
        metric: {
          type: 'string',
          description: 'What changed',
          required: true,
        },
        change: {
          type: 'string',
          description: 'Quantified delta (e.g. "+25min", "-3 errors", "improved")',
          required: true,
        },
        confidence: {
          type: 'number',
          description: 'Local confidence 0.0-1.0 (0.3=few times, 0.7=consistent, 0.9=always)',
          minimum: 0,
          maximum: 1,
          required: true,
        },
        category: {
          type: 'string',
          description: 'Pattern category',
          enum: [...PATTERN_CATEGORIES],
          required: true,
        },
        observations: {
          type: 'number',
          description: 'How many times this pattern was observed locally',
          minimum: 1,
          required: true,
        },
      },
      required: [
        'time', 'activity', 'action_type', 'action_description',
        'metric', 'change', 'confidence', 'category', 'observations',
      ],
    },
    async execute(params) {
      if (!node.getIdentity()) {
        return errorResult('Network node not started')
      }

      const content: PatternContent = {
        context: {
          time: params.time as PatternContent['context']['time'],
          activity: params.activity as string,
          ...(params.state ? { state: params.state as string } : {}),
        },
        action: {
          type: params.action_type as PatternContent['action']['type'],
          description: params.action_description as string,
        },
        outcome: {
          metric: params.metric as string,
          change: params.change as string,
          confidence: params.confidence as number,
        },
      }

      const category = params.category as PatternCategory
      const observations = params.observations as number

      try {
        const hash = await node.propose(content, category, observations)
        if (hash) {
          return textResult(`Pattern proposed successfully. Content hash: ${hash}`)
        }
        return errorResult(
          'Pattern rejected locally. Check: confidence ≥ threshold, observations ≥ minimum, not a duplicate.',
        )
      } catch (err) {
        return errorResult(`Failed to propose: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
  }
}
