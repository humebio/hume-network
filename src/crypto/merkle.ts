import { hashString } from './hash.js'

/**
 * Compute a Merkle root from a list of content hashes.
 * Uses SHA-256 to combine pairs. If odd count, last hash is carried up.
 * Returns empty string for empty input.
 */
export function computeMerkleRoot(hashes: string[]): string {
  if (hashes.length === 0) return ''
  if (hashes.length === 1) return hashes[0]

  let level = [...hashes]
  while (level.length > 1) {
    const next: string[] = []
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(hashString(level[i] + level[i + 1]))
      } else {
        // Odd element: carry up
        next.push(level[i])
      }
    }
    level = next
  }
  return level[0]
}

/**
 * Build a Merkle proof (list of sibling hashes + side indicators)
 * for a given leaf index.
 */
export function buildMerkleProof(
  hashes: string[],
  leafIndex: number,
): Array<{ hash: string; side: 'left' | 'right' }> {
  if (hashes.length <= 1 || leafIndex < 0 || leafIndex >= hashes.length) return []

  const proof: Array<{ hash: string; side: 'left' | 'right' }> = []
  let level = [...hashes]
  let idx = leafIndex

  while (level.length > 1) {
    const next: string[] = []
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(hashString(level[i] + level[i + 1]))
        if (i === idx || i + 1 === idx) {
          const siblingIdx = i === idx ? i + 1 : i
          proof.push({
            hash: level[siblingIdx],
            side: i === idx ? 'right' : 'left',
          })
        }
      } else {
        next.push(level[i])
      }
    }
    idx = Math.floor(idx / 2)
    level = next
  }
  return proof
}

/**
 * Verify a Merkle proof: re-compute root from leaf + proof.
 */
export function verifyMerkleProof(
  leafHash: string,
  proof: Array<{ hash: string; side: 'left' | 'right' }>,
  expectedRoot: string,
): boolean {
  let current = leafHash
  for (const step of proof) {
    if (step.side === 'right') {
      current = hashString(current + step.hash)
    } else {
      current = hashString(step.hash + current)
    }
  }
  return current === expectedRoot
}
