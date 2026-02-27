/**
 * hume-network observe — one-shot: connect → feed observation to miner → disconnect.
 *
 * Usage:
 *   hume-network observe --json '{"category":"developer","time":"morning",...}'
 *   echo '{"category":"developer",...}' | hume-network observe
 */
import { buildConfigFromEnv, getArg, printJson } from './oneshot.js'
import { NetworkNode } from '../node/network-node.js'
import type { PatternCategory, TimeOfDay, ActionType } from '../shared/pattern-types.js'

interface ObserveInput {
  category: PatternCategory
  time: TimeOfDay
  activity: string
  state?: string
  actionType: ActionType
  actionDescription: string
  metric: string
  change: string
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf-8').trim()
}

async function run() {
  const args = process.argv.slice(3)

  let jsonStr = getArg(args, 'json')
  if (!jsonStr) {
    if (process.stdin.isTTY) {
      console.error('Error: provide --json or pipe JSON via stdin')
      console.error(
        'Usage: hume-network observe --json \'{"category":"developer","time":"morning","activity":"coding","actionType":"workflow","actionDescription":"run tests","metric":"ci_failures","change":"-80%"}\'',
      )
      process.exit(1)
    }
    jsonStr = await readStdin()
  }

  let input: ObserveInput
  try {
    input = JSON.parse(jsonStr)
  } catch {
    console.error('Error: invalid JSON input')
    process.exit(1)
  }

  const required = [
    'category',
    'time',
    'activity',
    'actionType',
    'actionDescription',
    'metric',
    'change',
  ] as const
  for (const field of required) {
    if (input[field] === undefined) {
      console.error(`Error: missing required field "${field}"`)
      process.exit(1)
    }
  }

  const config = buildConfigFromEnv()

  // Force miner enabled for observe command
  const minerConfig = { ...config.miner, enabled: true }

  const node = new NetworkNode(config.node, config.mqtt, minerConfig)

  const timer = setTimeout(() => {
    node.stop().catch(() => {})
    console.error('Connection timed out')
    process.exit(1)
  }, 10_000)

  await node.start()
  clearTimeout(timer)

  try {
    const result = node.observe({
      timestamp: new Date().toISOString(),
      category: input.category,
      context: {
        time: input.time,
        activity: input.activity,
        state: input.state,
      },
      action: {
        type: input.actionType,
        description: input.actionDescription,
      },
      outcome: {
        metric: input.metric,
        change: input.change,
      },
    })

    if (result) {
      printJson({
        ok: true,
        contentHash: result.contentHash,
        observations: result.observations,
        confidence: Math.round(result.confidence * 1000) / 1000,
        category: result.category,
        proposed: result.proposed,
      })
    } else {
      printJson({ ok: false, error: 'Miner returned null' })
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
