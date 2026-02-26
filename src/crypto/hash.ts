import { createHash } from 'node:crypto'

/**
 * Canonical JSON: sorted keys, no whitespace.
 * Ensures identical content always produces the same hash.
 */
function canonicalize(obj: unknown): string {
  if (obj === null || obj === undefined) return 'null'
  if (typeof obj !== 'object') return JSON.stringify(obj)
  if (Array.isArray(obj)) {
    return '[' + obj.map(canonicalize).join(',') + ']'
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort()
  const pairs = keys.map(
    (k) => JSON.stringify(k) + ':' + canonicalize((obj as Record<string, unknown>)[k]),
  )
  return '{' + pairs.join(',') + '}'
}

/** SHA-256 hash of canonical JSON representation */
export function hashContent(content: unknown): string {
  const canonical = canonicalize(content)
  return createHash('sha256').update(canonical).digest('hex')
}

/** SHA-256 hash of a plain string */
export function hashString(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

export { canonicalize as _canonicalize }
