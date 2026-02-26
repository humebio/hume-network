/**
 * hume-network listen — persistent MQTT: subscribe → stream JSON lines to stdout.
 *
 * Usage:
 *   hume-network listen
 *   hume-network listen --topic validated
 *   hume-network listen --topic merkle
 *
 * Ctrl+C to stop. Each line is a JSON object (newline-delimited JSON / NDJSON).
 */
import { buildConfigFromEnv, connectOneShot, getArg } from './oneshot.js'

type TopicFilter = 'propose' | 'vote' | 'validated' | 'merkle'
const VALID_TOPICS: TopicFilter[] = ['propose', 'vote', 'validated', 'merkle']

async function run() {
  const args = process.argv.slice(3)
  const topicFilter = getArg(args, 'topic') as TopicFilter | undefined

  if (topicFilter && !VALID_TOPICS.includes(topicFilter)) {
    console.error(`Error: invalid topic "${topicFilter}". Valid: ${VALID_TOPICS.join(', ')}`)
    process.exit(1)
  }

  const config = buildConfigFromEnv()
  // Use a long timeout for persistent listening
  const { node } = await connectOneShot(config, 30_000)

  // Stream events as JSON lines
  node.on('pattern:received', (pattern) => {
    if (!topicFilter || topicFilter === 'validated') {
      console.log(JSON.stringify({ event: 'validated', ...pattern }))
    }
  })
  node.on('pattern:proposed', (hash) => {
    if (!topicFilter || topicFilter === 'propose') {
      console.log(JSON.stringify({ event: 'proposed', contentHash: hash }))
    }
  })
  node.on('merkle:updated', (root, epoch) => {
    if (!topicFilter || topicFilter === 'merkle') {
      console.log(JSON.stringify({ event: 'merkle', root, epoch }))
    }
  })
  node.on('error', (err) => {
    console.error(JSON.stringify({ event: 'error', message: err.message }))
  })

  // Graceful shutdown on SIGINT
  const shutdown = async () => {
    await node.stop()
    process.exit(0)
  }
  process.on('SIGINT', () => shutdown())
  process.on('SIGTERM', () => shutdown())

  // Keep alive — the process stays running until killed
  console.error('Listening for network events... (Ctrl+C to stop)')
}

run().catch((err) => {
  console.error('Error:', err.message ?? err)
  process.exit(1)
})
