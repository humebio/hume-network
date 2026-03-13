import pg from 'pg'
import type { Pattern, PatternCategory, PatternContent, PatternStatus } from '../shared/pattern-types.js'

export interface PatternRow {
  id: string
  content_hash: string
  content: string // JSON
  category: string
  status: string
  weight: number
  proposer_node_id: string
  local_confidence: number
  local_observations: number
  votes_for: number
  votes_against: number
  created_at: string
  updated_at: string
}

export class PatternStore {
  private pool: pg.Pool

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString })
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS patterns (
        id TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL UNIQUE,
        content JSONB NOT NULL,
        category TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'proposed',
        weight INTEGER NOT NULL DEFAULT 0,
        proposer_node_id TEXT NOT NULL,
        local_confidence REAL NOT NULL,
        local_observations INTEGER NOT NULL,
        votes_for INTEGER NOT NULL DEFAULT 0,
        votes_against INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_patterns_status ON patterns(status);
      CREATE INDEX IF NOT EXISTS idx_patterns_category ON patterns(category);
      CREATE INDEX IF NOT EXISTS idx_patterns_hash ON patterns(content_hash);

      CREATE TABLE IF NOT EXISTS stimulus_log (
        id SERIAL PRIMARY KEY,
        node_id TEXT,
        intensity REAL NOT NULL,
        effective_intensity REAL NOT NULL,
        position JSONB NOT NULL,
        color TEXT,
        ip TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_stimulus_log_created ON stimulus_log(created_at DESC);

      CREATE TABLE IF NOT EXISTS votes (
        pattern_id TEXT NOT NULL REFERENCES patterns(id),
        node_id TEXT NOT NULL,
        vote TEXT NOT NULL,
        local_observations INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (pattern_id, node_id)
      );
    `)
  }

  async insert(pattern: Pattern): Promise<void> {
    await this.pool.query(
      `INSERT INTO patterns (id, content_hash, content, category, status, weight, proposer_node_id, local_confidence, local_observations, votes_for, votes_against, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        pattern.id,
        pattern.contentHash,
        JSON.stringify(pattern.content),
        pattern.category,
        pattern.status,
        pattern.weight,
        pattern.proposerNodeId,
        pattern.localConfidence,
        pattern.localObservations,
        pattern.votesFor,
        pattern.votesAgainst,
        pattern.createdAt,
        pattern.updatedAt,
      ],
    )
  }

  async get(id: string): Promise<Pattern | null> {
    const { rows } = await this.pool.query('SELECT * FROM patterns WHERE id = $1', [id])
    return rows.length > 0 ? this.rowToPattern(rows[0]) : null
  }

  async getByHash(contentHash: string): Promise<Pattern | null> {
    const { rows } = await this.pool.query('SELECT * FROM patterns WHERE content_hash = $1', [
      contentHash,
    ])
    return rows.length > 0 ? this.rowToPattern(rows[0]) : null
  }

  async listByStatus(status: PatternStatus): Promise<Pattern[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM patterns WHERE status = $1 ORDER BY created_at DESC',
      [status],
    )
    return rows.map((r) => this.rowToPattern(r))
  }

  async getValidatedHashes(): Promise<string[]> {
    const { rows } = await this.pool.query(
      "SELECT content_hash FROM patterns WHERE status = 'validated' ORDER BY content_hash",
    )
    return rows.map((r: { content_hash: string }) => r.content_hash)
  }

  async updateStatus(id: string, status: PatternStatus, weight?: number): Promise<void> {
    if (weight !== undefined) {
      await this.pool.query(
        "UPDATE patterns SET status = $1, weight = $2, updated_at = NOW() WHERE id = $3",
        [status, weight, id],
      )
    } else {
      await this.pool.query(
        "UPDATE patterns SET status = $1, updated_at = NOW() WHERE id = $2",
        [status, id],
      )
    }
  }

  async recordVote(
    patternId: string,
    nodeId: string,
    vote: 'for' | 'against' | 'abstain',
    localObservations: number,
  ): Promise<{ votesFor: number; votesAgainst: number }> {
    // Upsert vote
    await this.pool.query(
      `INSERT INTO votes (pattern_id, node_id, vote, local_observations)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (pattern_id, node_id) DO UPDATE SET vote = $3, local_observations = $4`,
      [patternId, nodeId, vote, localObservations],
    )

    // Update pattern vote counts
    const { rows } = await this.pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE vote = 'for') as votes_for,
         COUNT(*) FILTER (WHERE vote = 'against') as votes_against
       FROM votes WHERE pattern_id = $1`,
      [patternId],
    )
    const votesFor = parseInt(rows[0].votes_for, 10)
    const votesAgainst = parseInt(rows[0].votes_against, 10)

    await this.pool.query(
      'UPDATE patterns SET votes_for = $1, votes_against = $2, updated_at = NOW() WHERE id = $3',
      [votesFor, votesAgainst, patternId],
    )

    return { votesFor, votesAgainst }
  }

  async deleteByStatus(status: PatternStatus): Promise<number> {
    // Delete associated votes first (FK constraint)
    await this.pool.query(
      `DELETE FROM votes WHERE pattern_id IN (SELECT id FROM patterns WHERE status = $1)`,
      [status],
    )
    const { rowCount } = await this.pool.query(
      `DELETE FROM patterns WHERE status = $1`,
      [status],
    )
    return rowCount ?? 0
  }

  async getExpiredProposals(ttlMs: number): Promise<Pattern[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM patterns
       WHERE status = 'proposed'
         AND created_at < NOW() - INTERVAL '1 millisecond' * $1`,
      [ttlMs],
    )
    return rows.map((r) => this.rowToPattern(r))
  }

  async countByStatus(): Promise<Record<string, number>> {
    const { rows } = await this.pool.query(
      'SELECT status, COUNT(*)::int as count FROM patterns GROUP BY status',
    )
    const counts: Record<string, number> = {}
    for (const r of rows) counts[r.status] = r.count
    return counts
  }

  async getDistinctNodeIds(): Promise<string[]> {
    const { rows } = await this.pool.query(
      `SELECT DISTINCT node_id FROM (
        SELECT proposer_node_id AS node_id FROM patterns
        UNION
        SELECT node_id FROM votes
      ) t ORDER BY node_id`,
    )
    return rows.map((r: { node_id: string }) => r.node_id)
  }

  async totalVoteCount(): Promise<number> {
    const { rows } = await this.pool.query('SELECT COUNT(*)::int as count FROM votes')
    return rows[0].count
  }

  // ── Stimulus log ───────────────────────────────────────────
  async logStimulus(entry: {
    nodeId?: string
    intensity: number
    effectiveIntensity: number
    position: { x: number; y: number; z: number }
    color?: string
    ip?: string
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO stimulus_log (node_id, intensity, effective_intensity, position, color, ip)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [entry.nodeId ?? null, entry.intensity, entry.effectiveIntensity, JSON.stringify(entry.position), entry.color ?? null, entry.ip ?? null],
    )
  }

  async getRecentStimuli(limit = 50): Promise<Array<{
    id: number
    nodeId: string | null
    intensity: number
    effectiveIntensity: number
    position: { x: number; y: number; z: number }
    color: string | null
    createdAt: string
  }>> {
    const { rows } = await this.pool.query(
      'SELECT * FROM stimulus_log ORDER BY created_at DESC LIMIT $1',
      [limit],
    )
    return rows.map((r: any) => ({
      id: r.id,
      nodeId: r.node_id,
      intensity: r.intensity,
      effectiveIntensity: r.effective_intensity,
      position: typeof r.position === 'string' ? JSON.parse(r.position) : r.position,
      color: r.color,
      createdAt: new Date(r.created_at).toISOString(),
    }))
  }

  async getStimulusStats(): Promise<{ total: number; unique_nodes: number; anonymous: number; last_24h: number }> {
    const { rows } = await this.pool.query(`
      SELECT
        COUNT(*)::int as total,
        COUNT(DISTINCT node_id)::int as unique_nodes,
        COUNT(*) FILTER (WHERE node_id IS NULL)::int as anonymous,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int as last_24h
      FROM stimulus_log
    `)
    return rows[0]
  }

  async close(): Promise<void> {
    await this.pool.end()
  }

  private rowToPattern(row: PatternRow): Pattern {
    return {
      id: row.id,
      contentHash: row.content_hash,
      content: typeof row.content === 'string' ? JSON.parse(row.content) : row.content as unknown as PatternContent,
      category: row.category as PatternCategory,
      status: row.status as PatternStatus,
      weight: row.weight,
      proposerNodeId: row.proposer_node_id,
      localConfidence: row.local_confidence,
      localObservations: row.local_observations,
      votesFor: row.votes_for,
      votesAgainst: row.votes_against,
      createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(row.created_at).toISOString(),
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date(row.updated_at).toISOString(),
    }
  }
}
