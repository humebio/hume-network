import type { NetworkTool } from './tool-types.js'
import { textResult, errorResult } from './tool-types.js'
import type { NetworkNode } from '../node/network-node.js'

export function createNetworkVoteTool(node: NetworkNode): NetworkTool {
  return {
    name: 'network_vote',
    label: 'Vote on Pattern',
    description:
      'Vote on a network pattern. Vote "for" if you have observed similar behavior locally, ' +
      '"against" if it contradicts your observations, "abstain" if unsure.',
    group: 'network',
    parameters: {
      type: 'object',
      properties: {
        pattern_id: {
          type: 'string',
          description: 'ID of the pattern to vote on',
          required: true,
        },
        vote: {
          type: 'string',
          description: 'Your vote',
          enum: ['for', 'against', 'abstain'],
          required: true,
        },
        observations: {
          type: 'number',
          description: 'How many times you observed this pattern locally (0 if never)',
          minimum: 0,
          required: true,
        },
      },
      required: ['pattern_id', 'vote', 'observations'],
    },
    async execute(params) {
      if (!node.getIdentity()) {
        return errorResult('Network node not started')
      }

      const patternId = params.pattern_id as string
      const vote = params.vote as 'for' | 'against' | 'abstain'
      const observations = params.observations as number

      try {
        await node.vote(patternId, vote, observations)
        return textResult(`Vote "${vote}" recorded for pattern ${patternId}`)
      } catch (err) {
        return errorResult(`Failed to vote: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
  }
}
