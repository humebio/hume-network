import pg from 'pg'

// ── Types ───────────────────────────────────────────────────────
export interface ReputationRow {
  node_id: string
  score: number
  proposals_validated: number
  proposals_rejected: number
  votes_correct: number
  votes_incorrect: number
  updated_at: string
}

export interface ReputationEvent {
  id: number
  nodeId: string
  delta: number
  reason: string
  patternId: string | null
  newScore: number
  createdAt: string
}

export interface ReputationEventRow {
  id: number
  node_id: string
  delta: number
  reason: string
  pattern_id: string | null
  new_score: number
  created_at: string
}

export interface VoterRecord {
  nodeId: string
  vote: 'for' | 'against' | 'abstain'
}

// ── Score deltas ────────────────────────────────────────────────
export const REPUTATION_DELTAS = {
  PROPOSE_VALIDATED: 0.1,
  PROPOSE_REJECTED: -0.2,
  VOTE_CORRECT: 0.05,
  VOTE_INCORRECT: -0.05,
} as const

export const DEFAULT_SCORE = 1.0
export const SCORE_FLOOR = 0.1

// ── Store ───────────────────────────────────────────────────────
export class ReputationStore {
  private pool: pg.Pool

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString })
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS node_reputation (
        node_id TEXT PRIMARY KEY,
        score REAL NOT NULL DEFAULT ${DEFAULT_SCORE},
        proposals_validated INTEGER NOT NULL DEFAULT 0,
        proposals_rejected INTEGER NOT NULL DEFAULT 0,
        votes_correct INTEGER NOT NULL DEFAULT 0,
        votes_incorrect INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS reputation_history (
        id SERIAL PRIMARY KEY,
        node_id TEXT NOT NULL,
        delta REAL NOT NULL,
        reason TEXT NOT NULL,
        pattern_id TEXT,
        new_score REAL NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_rep_history_node ON reputation_history(node_id);
    `)
  }

  async getScore(nodeId: string): Promise<number> {
    const { rows } = await this.pool.query(
      'SELECT score FROM node_reputation WHERE node_id = $1',
      [nodeId],
    )
    return rows.length > 0 ? rows[0].score : DEFAULT_SCORE
  }

  async adjustScore(
    nodeId: string,
    delta: number,
    reason: string,
    patternId?: string,
  ): Promise<number> {
    // Determine which counter to increment
    let counterUpdate = ''
    if (reason === 'propose_validated') counterUpdate = ', proposals_validated = node_reputation.proposals_validated + 1'
    else if (reason === 'propose_rejected') counterUpdate = ', proposals_rejected = node_reputation.proposals_rejected + 1'
    else if (reason === 'vote_correct') counterUpdate = ', votes_correct = node_reputation.votes_correct + 1'
    else if (reason === 'vote_incorrect') counterUpdate = ', votes_incorrect = node_reputation.votes_incorrect + 1'

    // UPSERT with floor
    const { rows } = await this.pool.query(
      `INSERT INTO node_reputation (node_id, score, updated_at)
       VALUES ($1, GREATEST(${SCORE_FLOOR}::real, ${DEFAULT_SCORE}::real + $2::real), NOW())
       ON CONFLICT (node_id) DO UPDATE SET
         score = GREATEST(${SCORE_FLOOR}::real, node_reputation.score + $2::real)${counterUpdate},
         updated_at = NOW()
       RETURNING score`,
      [nodeId, delta],
    )
    const newScore: number = rows[0].score

    // Record history
    await this.pool.query(
      `INSERT INTO reputation_history (node_id, delta, reason, pattern_id, new_score)
       VALUES ($1, $2, $3, $4, $5)`,
      [nodeId, delta, reason, patternId ?? null, newScore],
    )

    return newScore
  }

  async getHistory(nodeId: string, limit = 50): Promise<ReputationEvent[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM reputation_history
       WHERE node_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [nodeId, limit],
    )
    return rows.map((r: ReputationEventRow) => ({
      id: r.id,
      nodeId: r.node_id,
      delta: r.delta,
      reason: r.reason,
      patternId: r.pattern_id,
      newScore: r.new_score,
      createdAt: typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at).toISOString(),
    }))
  }

  async getVotersByPattern(patternId: string): Promise<VoterRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT node_id, vote FROM votes WHERE pattern_id = $1',
      [patternId],
    )
    return rows.map((r: { node_id: string; vote: string }) => ({
      nodeId: r.node_id,
      vote: r.vote as VoterRecord['vote'],
    }))
  }

  async getAllScores(): Promise<Array<{ nodeId: string; score: number }>> {
    const { rows } = await this.pool.query(
      'SELECT node_id, score FROM node_reputation ORDER BY score DESC',
    )
    return rows.map((r: { node_id: string; score: number }) => ({
      nodeId: r.node_id,
      score: r.score,
    }))
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
