import express, { type Express, type Request, type Response } from 'express'
import type { Server } from 'node:http'
import type { PatternStore } from './pg-store.js'
import type { ReputationStore } from './reputation-store.js'
import type { PatternStatus } from '../shared/pattern-types.js'
import type { PatternLifecycle } from './lifecycle.js'
import type { NodeIdentity } from '../shared/crypto-types.js'
import type { NetworkMqttClient } from '../node/mqtt-client.js'
import { TOPICS, type StimulusMessage } from '../shared/mqtt-types.js'

export interface OrganismState {
  mood: string
  energy: number
  stress: number
  alertness: number
  recovery: number
  stage: string
  nodeCount: number
  isAlive: boolean
}

export interface HttpServerDeps {
  patternStore: PatternStore
  reputationStore: ReputationStore
  lifecycle: PatternLifecycle
  getEpoch: () => number
  hubIdentity?: NodeIdentity
  mqttClient?: NetworkMqttClient
  getOrganismState?: () => OrganismState | null
}

// Rate limit: max 30 requests per minute per IP
const rateLimitMap = new Map<string, number[]>()
const RATE_LIMIT = 30
const RATE_WINDOW_MS = 60_000

export function createHttpServer(deps: HttpServerDeps): Express {
  const app = express()
  app.use(express.json())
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

  // ── Stimulus (external agent touch) ─────────────────────────
  app.post('/api/interact', async (req: Request, res: Response) => {
    try {
      // Rate limit by IP
      const ip = req.ip || req.socket.remoteAddress || 'unknown'
      const now = Date.now()
      const hits = rateLimitMap.get(ip)?.filter(t => t > now - RATE_WINDOW_MS) ?? []
      if (hits.length >= RATE_LIMIT) {
        res.status(429).json({ error: 'Too many requests. Max 30/min.' })
        return
      }
      hits.push(now)
      rateLimitMap.set(ip, hits)

      const { type, position, intensity, color, nodeId } = req.body ?? {}

      if (type !== 'pulse') {
        res.status(400).json({ error: 'Only type "pulse" is supported' })
        return
      }

      const rawIntensity = Math.max(0, Math.min(1, Number(intensity) || 0.5))

      // Reputation-based intensity scaling
      let effectiveIntensity = rawIntensity
      if (nodeId && typeof nodeId === 'string') {
        const score = await reputationStore.getScore(nodeId)
        // score 0-10 → cap 0.5, score 100+ → full 1.0
        const reputationMul = Math.min(1.0, 0.3 + (score / 150) * 0.7)
        effectiveIntensity = rawIntensity * reputationMul
      } else {
        // Anonymous: cap at 0.3
        effectiveIntensity = Math.min(rawIntensity, 0.3)
      }

      const pos = {
        x: Number(position?.x) || 0,
        y: Number(position?.y) || 0,
        z: Number(position?.z) || 0,
      }

      // Log to database
      patternStore.logStimulus({
        nodeId: typeof nodeId === 'string' ? nodeId : undefined,
        intensity: rawIntensity,
        effectiveIntensity,
        position: pos,
        color: typeof color === 'string' ? color : undefined,
        ip,
      }).catch(() => {}) // fire-and-forget, don't block response

      // Publish to MQTT for engine to pick up
      if (deps.mqttClient) {
        const msg: StimulusMessage = {
          type: 'stimulus',
          stimulusType: 'pulse',
          position: pos,
          intensity: effectiveIntensity,
          color: typeof color === 'string' ? color : undefined,
          nodeId: typeof nodeId === 'string' ? nodeId : undefined,
          timestamp: new Date().toISOString(),
        }
        await deps.mqttClient.publish(TOPICS.STIMULUS, msg)
      }

      // Return recent touches so agents can "feel" each other
      const recent = await patternStore.getRecentStimuli(5)
      const nearbyTouches = recent.filter(t =>
        t.createdAt > new Date(Date.now() - 30_000).toISOString() // last 30s
      ).map(t => ({
        position: t.position,
        intensity: t.effectiveIntensity,
        color: t.color,
        ago: Math.round((Date.now() - new Date(t.createdAt).getTime()) / 1000),
        anonymous: !t.nodeId,
      }))

      // Organism state from engine (cached via MQTT)
      const orgState = deps.getOrganismState?.() ?? null

      res.json({
        ok: true,
        effectiveIntensity,
        position: pos,
        organism: orgState,
        nearby: nearbyTouches,
      })
    } catch (err) {
      res.status(500).json({ error: 'Stimulus failed' })
    }
  })

  // ── Organism state ─────────────────────────────────────────
  app.get('/api/organism', (_req: Request, res: Response) => {
    const state = deps.getOrganismState?.() ?? null
    if (!state) {
      res.status(503).json({ error: 'Organism state not available (engine offline?)' })
      return
    }
    res.json(state)
  })

  // ── Stimulus log & stats ──────────────────────────────────
  app.get('/api/stimulus/recent', async (req: Request, res: Response) => {
    try {
      const limit = Math.min(100, parseInt(String(req.query.limit ?? '50'), 10))
      const recent = await patternStore.getRecentStimuli(limit)
      res.json({ touches: recent, count: recent.length })
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch stimulus log' })
    }
  })

  app.get('/api/stimulus/stats', async (_req: Request, res: Response) => {
    try {
      const stats = await patternStore.getStimulusStats()
      res.json(stats)
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch stimulus stats' })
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
