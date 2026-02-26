/**
 * hume-network vote — one-shot: connect → vote on pattern → disconnect.
 *
 * Usage:
 *   hume-network vote --pattern-id pat_abc123 --vote for --observations 5
 */
import { buildConfigFromEnv, connectOneShot, getArg, printJson } from './oneshot.js'

async function run() {
  const args = process.argv.slice(3)

  const patternId = getArg(args, 'pattern-id')
  const vote = getArg(args, 'vote') as 'for' | 'against' | 'abstain' | undefined
  const observationsStr = getArg(args, 'observations')

  if (!patternId) {
    console.error('Error: --pattern-id is required')
    console.error('Usage: hume-network vote --pattern-id <id> --vote <for|against|abstain> --observations <n>')
    process.exit(1)
  }
  if (!vote || !['for', 'against', 'abstain'].includes(vote)) {
    console.error('Error: --vote must be "for", "against", or "abstain"')
    process.exit(1)
  }
  const observations = observationsStr ? parseInt(observationsStr, 10) : 1
  if (isNaN(observations) || observations < 0) {
    console.error('Error: --observations must be a non-negative integer')
    process.exit(1)
  }

  const config = buildConfigFromEnv()
  const { node } = await connectOneShot(config)
  try {
    await node.vote(patternId, vote, observations)
    printJson({ ok: true, patternId, vote, observations })
  } finally {
    await node.stop()
  }
}

run().catch((err) => {
  console.error('Error:', err.message ?? err)
  process.exit(1)
})
