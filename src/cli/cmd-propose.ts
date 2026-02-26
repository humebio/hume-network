/**
 * hume-network propose — one-shot: connect → propose pattern → disconnect.
 *
 * Usage:
 *   hume-network propose --json '{"time":"morning","activity":"...","action_type":"workflow",...}'
 *   echo '{"time":"morning",...}' | hume-network propose
 */
import { buildConfigFromEnv, connectOneShot, getArg, printJson } from './oneshot.js'
import type { PatternContent, PatternCategory, TimeOfDay, ActionType } from '../shared/pattern-types.js'

interface ProposeInput {
  time: TimeOfDay
  activity: string
  state?: string
  action_type: ActionType
  action_description: string
  metric: string
  change: string
  confidence: number
  category: PatternCategory
  observations: number
}

function mapToPattern(input: ProposeInput): {
  content: PatternContent
  category: PatternCategory
  observations: number
} {
  return {
    content: {
      context: {
        time: input.time,
        activity: input.activity,
        ...(input.state ? { state: input.state } : {}),
      },
      action: {
        type: input.action_type,
        description: input.action_description,
      },
      outcome: {
        metric: input.metric,
        change: input.change,
        confidence: input.confidence,
      },
    },
    category: input.category,
    observations: input.observations,
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf-8').trim()
}

async function run() {
  const args = process.argv.slice(3) // skip 'node', 'cli.ts', 'propose'

  // Get JSON from --json arg or stdin
  let jsonStr = getArg(args, 'json')
  if (!jsonStr) {
    if (process.stdin.isTTY) {
      console.error('Error: provide --json or pipe JSON via stdin')
      console.error('Usage: hume-network propose --json \'{"time":"morning",...}\'')
      process.exit(1)
    }
    jsonStr = await readStdin()
  }

  let input: ProposeInput
  try {
    input = JSON.parse(jsonStr)
  } catch {
    console.error('Error: invalid JSON input')
    process.exit(1)
  }

  // Validate required fields
  const required = ['time', 'activity', 'action_type', 'action_description', 'metric', 'change', 'confidence', 'category', 'observations'] as const
  for (const field of required) {
    if (input[field] === undefined) {
      console.error(`Error: missing required field "${field}"`)
      process.exit(1)
    }
  }

  const { content, category, observations } = mapToPattern(input)
  const config = buildConfigFromEnv()

  const { node } = await connectOneShot(config)
  try {
    const hash = await node.propose(content, category, observations)
    if (hash) {
      printJson({ ok: true, contentHash: hash })
    } else {
      printJson({ ok: false, error: 'Pattern rejected (low confidence, too few observations, or duplicate)' })
      process.exit(1)
    }
  } finally {
    await node.stop()
  }
}

run().catch((err) => {
  console.error('Error:', err.message ?? err)
  process.exit(1)
})
