import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  generateKeypair,
  serializeKeypair,
  deserializeKeypair,
  getIdentity,
} from '../crypto/keys.js'
import type { NodeKeypair, SerializedKeypair, NodeIdentity } from '../shared/crypto-types.js'

export class KeypairManager {
  private keypair: NodeKeypair | null = null
  private readonly path: string

  constructor(keypairPath: string) {
    this.path = keypairPath
  }

  /** Create from a pre-existing serialized keypair (e.g. from env variable) */
  static fromSerialized(serialized: SerializedKeypair): KeypairManager {
    const mgr = new KeypairManager(':memory:')
    mgr.keypair = deserializeKeypair(serialized)
    return mgr
  }

  /** Load existing keypair or generate a new one */
  init(): NodeIdentity {
    if (existsSync(this.path)) {
      const raw = readFileSync(this.path, 'utf-8')
      const serialized: SerializedKeypair = JSON.parse(raw)
      this.keypair = deserializeKeypair(serialized)
    } else {
      this.keypair = generateKeypair()
      this.persist()
    }
    return getIdentity(this.keypair)
  }

  /** Rotate: generate new keypair, overwrite file */
  rotate(): NodeIdentity {
    this.keypair = generateKeypair()
    this.persist()
    return getIdentity(this.keypair)
  }

  getKeypair(): NodeKeypair {
    if (!this.keypair) throw new Error('KeypairManager not initialized. Call init() first.')
    return this.keypair
  }

  getIdentity(): NodeIdentity {
    return getIdentity(this.getKeypair())
  }

  private persist(): void {
    const dir = dirname(this.path)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const serialized = serializeKeypair(this.keypair!)
    writeFileSync(this.path, JSON.stringify(serialized, null, 2), 'utf-8')
  }
}
