/**
 * hume-network sync — one-shot: connect → sync request → wait for response → disconnect.
 *
 * Usage:
 *   hume-network sync
 *   hume-network sync --timeout 30000
 */
import { buildConfigFromEnv, connectOneShot, getArg, printJson } from './oneshot.js'

async function run() {
  const args = process.argv.slice(3)
  const timeoutStr = getArg(args, 'timeout')
  const timeoutMs = timeoutStr ? parseInt(timeoutStr, 10) : 15_000

  const config = buildConfigFromEnv()
  const { node } = await connectOneShot(config)

  try {
    // Wait for sync response
    const result = await new Promise<{ receivedCount: number; timedOut: boolean }>((resolve) => {
      const timer = setTimeout(() => {
        resolve({ receivedCount: 0, timedOut: true })
      }, timeoutMs)

      node.on('sync:completed', (receivedCount) => {
        clearTimeout(timer)
        resolve({ receivedCount, timedOut: false })
      })

      // Trigger one-shot sync
      node.requestSync().catch((err) => {
        clearTimeout(timer)
        console.error('Sync request failed:', err.message)
        process.exit(1)
      })
    })

    if (result.timedOut) {
      printJson({ ok: true, synced: 0, note: 'No response from hub (timeout)' })
    } else {
      printJson({ ok: true, synced: result.receivedCount })
    }
  } finally {
    await node.stop()
  }
}

run().catch((err) => {
  console.error('Error:', err.message ?? err)
  process.exit(1)
})
