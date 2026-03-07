import express, { type Express, type Request, type Response } from 'express'
import type { Server } from 'node:http'
import type { PatternStore } from './pg-store.js'
import type { ReputationStore } from './reputation-store.js'
import type { PatternStatus } from '../shared/pattern-types.js'
import type { PatternLifecycle } from './lifecycle.js'
import type { NodeIdentity } from '../shared/crypto-types.js'

export interface HttpServerDeps {
  patternStore: PatternStore
  reputationStore: ReputationStore
  lifecycle: PatternLifecycle
  getEpoch: () => number
  hubIdentity?: NodeIdentity
}

export function createHttpServer(deps: HttpServerDeps): Express {
  const app = express()
  const { patternStore, reputationStore, lifecycle, getEpoch } = deps

  // ── Health ──────────────────────────────────────────────────
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  // ── Hub Identity (public key for signature verification) ──
  app.get('/api/hub/identity', (_req: Request, res: Response) => {
    if (!deps.hubIdentity) {
      res.status(404).json({ error: 'Hub identity not available' })
      return
    }
    res.json({
      nodeId: deps.hubIdentity.nodeId,
      publicKey: deps.hubIdentity.publicKey,
    })
  })

  // ── Patterns ────────────────────────────────────────────────
  app.get('/api/patterns', async (req: Request, res: Response) => {
    try {
      const status = (String(req.query.status ?? 'validated')) as PatternStatus
      const patterns = await patternStore.listByStatus(status)
      res.json({ patterns, count: patterns.length })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch patterns' })
    }
  })

  app.get('/api/patterns/:id', async (req: Request, res: Response) => {
    try {
      const pattern = await patternStore.get(String(req.params.id))
      if (!pattern) {
        res.status(404).json({ error: 'Pattern not found' })
        return
      }
      res.json(pattern)
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch pattern' })
    }
  })

  // ── Reputation ──────────────────────────────────────────────
  app.get('/api/reputation/:nodeId', async (req: Request, res: Response) => {
    try {
      const nodeId = String(req.params.nodeId)
      const score = await reputationStore.getScore(nodeId)
      res.json({ nodeId, score })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch reputation' })
    }
  })

  app.get('/api/reputation/:nodeId/history', async (req: Request, res: Response) => {
    try {
      const nodeId = String(req.params.nodeId)
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50
      const history = await reputationStore.getHistory(nodeId, limit)
      res.json({ nodeId, history, count: history.length })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch reputation history' })
    }
  })

  // ── Voters ──────────────────────────────────────────────────
  app.get('/api/patterns/:id/voters', async (req: Request, res: Response) => {
    try {
      const patternId = String(req.params.id)
      const voters = await reputationStore.getVotersByPattern(patternId)
      res.json({ patternId, voters, count: voters.length })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch voters' })
    }
  })

  // ── Merkle ─────────────────────────────────────────────────
  app.get('/api/merkle', async (_req: Request, res: Response) => {
    try {
      const { root, count } = await lifecycle.computeMerkleRoot()
      res.json({ root, patternCount: count, epoch: getEpoch() })
    } catch (err) {
      res.status(500).json({ error: 'Failed to compute merkle root' })
    }
  })

  // ── Nodes ─────────────────────────────────────────────────
  app.get('/api/nodes', async (_req: Request, res: Response) => {
    try {
      const nodeIds = await patternStore.getDistinctNodeIds()
      const nodes = await Promise.all(
        nodeIds.map(async (nodeId) => ({
          nodeId,
          score: await reputationStore.getScore(nodeId),
        })),
      )
      res.json({ nodes, count: nodes.length })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch nodes' })
    }
  })

  // ── Stats ─────────────────────────────────────────────────
  app.get('/api/stats', async (_req: Request, res: Response) => {
    try {
      const patternCounts = await patternStore.countByStatus()
      const totalVotes = await patternStore.totalVoteCount()
      const nodeIds = await patternStore.getDistinctNodeIds()
      res.json({
        patterns: patternCounts,
        totalVotes,
        totalNodes: nodeIds.length,
      })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch stats' })
    }
  })

  return app
}

export function startHttpServer(
  app: Express,
  port: number,
): Promise<Server> {
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      resolve(server)
    })
  })
}
