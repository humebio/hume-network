import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHttpServer, startHttpServer } from '../http-server.js'
import type { Server } from 'node:http'

function makeMockPatternStore() {
  return {
    get: vi.fn(),
    listByStatus: vi.fn().mockResolvedValue([]),
  } as any
}

function makeMockReputationStore() {
  return {
    getScore: vi.fn().mockResolvedValue(1.0),
    getHistory: vi.fn().mockResolvedValue([]),
    getVotersByPattern: vi.fn().mockResolvedValue([]),
  } as any
}

describe('HTTP Server', () => {
  let server: Server
  let patternStore: ReturnType<typeof makeMockPatternStore>
  let reputationStore: ReturnType<typeof makeMockReputationStore>
  let baseUrl: string

  beforeEach(async () => {
    patternStore = makeMockPatternStore()
    reputationStore = makeMockReputationStore()
    const app = createHttpServer({ patternStore, reputationStore })
    server = await startHttpServer(app, 0) // random port
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    baseUrl = `http://localhost:${port}`
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  // ── Health ────────────────────────────────────────────────────
  it('GET /health returns ok', async () => {
    const res = await fetch(`${baseUrl}/health`)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.status).toBe('ok')
    expect(body.timestamp).toBeTruthy()
  })

  // ── Patterns ──────────────────────────────────────────────────
  it('GET /api/patterns returns list with default status=validated', async () => {
    const mockPatterns = [{ id: 'p1', status: 'validated' }]
    patternStore.listByStatus.mockResolvedValue(mockPatterns)

    const res = await fetch(`${baseUrl}/api/patterns`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.patterns).toEqual(mockPatterns)
    expect(body.count).toBe(1)
    expect(patternStore.listByStatus).toHaveBeenCalledWith('validated')
  })

  it('GET /api/patterns?status=proposed filters by status', async () => {
    patternStore.listByStatus.mockResolvedValue([])

    await fetch(`${baseUrl}/api/patterns?status=proposed`)

    expect(patternStore.listByStatus).toHaveBeenCalledWith('proposed')
  })

  it('GET /api/patterns/:id returns pattern', async () => {
    const mockPattern = { id: 'p1', status: 'validated', weight: 3 }
    patternStore.get.mockResolvedValue(mockPattern)

    const res = await fetch(`${baseUrl}/api/patterns/p1`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual(mockPattern)
  })

  it('GET /api/patterns/:id returns 404 when not found', async () => {
    patternStore.get.mockResolvedValue(null)

    const res = await fetch(`${baseUrl}/api/patterns/nonexistent`)

    expect(res.status).toBe(404)
  })

  // ── Reputation ────────────────────────────────────────────────
  it('GET /api/reputation/:nodeId returns score', async () => {
    reputationStore.getScore.mockResolvedValue(1.35)

    const res = await fetch(`${baseUrl}/api/reputation/node_1`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.nodeId).toBe('node_1')
    expect(body.score).toBe(1.35)
  })

  it('GET /api/reputation/:nodeId/history returns events', async () => {
    const mockHistory = [{ id: 1, delta: 0.1, reason: 'propose_validated' }]
    reputationStore.getHistory.mockResolvedValue(mockHistory)

    const res = await fetch(`${baseUrl}/api/reputation/node_1/history`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.nodeId).toBe('node_1')
    expect(body.history).toEqual(mockHistory)
    expect(body.count).toBe(1)
  })

  it('GET /api/reputation/:nodeId/history?limit=10 passes limit', async () => {
    reputationStore.getHistory.mockResolvedValue([])

    await fetch(`${baseUrl}/api/reputation/node_1/history?limit=10`)

    expect(reputationStore.getHistory).toHaveBeenCalledWith('node_1', 10)
  })

  // ── Voters ────────────────────────────────────────────────────
  it('GET /api/patterns/:id/voters returns voter list', async () => {
    const mockVoters = [
      { nodeId: 'n1', vote: 'for' },
      { nodeId: 'n2', vote: 'against' },
    ]
    reputationStore.getVotersByPattern.mockResolvedValue(mockVoters)

    const res = await fetch(`${baseUrl}/api/patterns/pat_1/voters`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.patternId).toBe('pat_1')
    expect(body.voters).toEqual(mockVoters)
    expect(body.count).toBe(2)
  })

  // ── Error handling ────────────────────────────────────────────
  it('returns 500 when store throws', async () => {
    patternStore.listByStatus.mockRejectedValue(new Error('db down'))

    const res = await fetch(`${baseUrl}/api/patterns`)

    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBeTruthy()
  })
})
