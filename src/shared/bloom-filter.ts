/**
 * Simple Bloom filter using FNV-1a hash variants.
 * Zero external dependencies, ~60 lines.
 */
export class BloomFilter {
  private bits: Uint8Array
  private readonly numHashes: number
  readonly size: number

  constructor(size = 1024, numHashes = 3) {
    this.size = size
    this.numHashes = numHashes
    this.bits = new Uint8Array(Math.ceil(size / 8))
  }

  /** FNV-1a hash with a seed to produce k independent hashes */
  private fnv1a(data: string, seed: number): number {
    let hash = 2166136261 ^ seed
    for (let i = 0; i < data.length; i++) {
      hash ^= data.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0) % this.size
  }

  add(item: string): void {
    for (let i = 0; i < this.numHashes; i++) {
      const bit = this.fnv1a(item, i)
      this.bits[bit >> 3] |= 1 << (bit & 7)
    }
  }

  /** Returns true if item might be in the set, false if definitely not */
  has(item: string): boolean {
    for (let i = 0; i < this.numHashes; i++) {
      const bit = this.fnv1a(item, i)
      if (!(this.bits[bit >> 3] & (1 << (bit & 7)))) return false
    }
    return true
  }

  /** Serialize to base64 */
  serialize(): string {
    const meta = JSON.stringify({ size: this.size, numHashes: this.numHashes })
    const data = Buffer.from(this.bits).toString('base64')
    return meta + '\n' + data
  }

  /** Deserialize from base64 */
  static deserialize(encoded: string): BloomFilter {
    const nlIdx = encoded.indexOf('\n')
    const meta = JSON.parse(encoded.slice(0, nlIdx))
    const data = Buffer.from(encoded.slice(nlIdx + 1), 'base64')
    const bf = new BloomFilter(meta.size, meta.numHashes)
    bf.bits = new Uint8Array(data)
    return bf
  }
}
