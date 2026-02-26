import Database from 'better-sqlite3'
import type { Pattern, PatternCategory, PatternContent } from '../shared/pattern-types.js'

export interface CachedPattern {
  id: string
  contentHash: string
  content: PatternContent
  category: PatternCategory
  weight: number
  syncedAt: string // ISO 8601
}

export class PatternCache {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.init()
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS patterns (
        id TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL UNIQUE,
        content TEXT NOT NULL,
        category TEXT NOT NULL,
        weight INTEGER NOT NULL DEFAULT 0,
        synced_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_patterns_category ON patterns(category);
      CREATE INDEX IF NOT EXISTS idx_patterns_hash ON patterns(content_hash);
    `)
  }

  upsert(pattern: CachedPattern): void {
    this.db
      .prepare(
        `INSERT INTO patterns (id, content_hash, content, category, weight, synced_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           content_hash = excluded.content_hash,
           content = excluded.content,
           weight = excluded.weight,
           synced_at = excluded.synced_at`,
      )
      .run(
        pattern.id,
        pattern.contentHash,
        JSON.stringify(pattern.content),
        pattern.category,
        pattern.weight,
        pattern.syncedAt,
      )
  }

  get(id: string): CachedPattern | null {
    const row = this.db
      .prepare('SELECT * FROM patterns WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined
    return row ? this.rowToPattern(row) : null
  }

  getByHash(contentHash: string): CachedPattern | null {
    const row = this.db
      .prepare('SELECT * FROM patterns WHERE content_hash = ?')
      .get(contentHash) as Record<string, unknown> | undefined
    return row ? this.rowToPattern(row) : null
  }

  list(category?: PatternCategory): CachedPattern[] {
    const query = category
      ? this.db.prepare('SELECT * FROM patterns WHERE category = ? ORDER BY weight DESC')
      : this.db.prepare('SELECT * FROM patterns ORDER BY weight DESC')
    const rows = (category ? query.all(category) : query.all()) as Array<Record<string, unknown>>
    return rows.map((r) => this.rowToPattern(r))
  }

  /** Get all content hashes (for bloom filter / sync) */
  getAllHashes(): string[] {
    const rows = this.db
      .prepare('SELECT content_hash FROM patterns')
      .all() as Array<{ content_hash: string }>
    return rows.map((r) => r.content_hash)
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM patterns').get() as { cnt: number }
    return row.cnt
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM patterns WHERE id = ?').run(id)
  }

  close(): void {
    this.db.close()
  }

  private rowToPattern(row: Record<string, unknown>): CachedPattern {
    return {
      id: row.id as string,
      contentHash: row.content_hash as string,
      content: JSON.parse(row.content as string) as PatternContent,
      category: row.category as PatternCategory,
      weight: row.weight as number,
      syncedAt: row.synced_at as string,
    }
  }
}
