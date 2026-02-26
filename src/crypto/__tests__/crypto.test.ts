import { describe, it, expect } from 'vitest'
import { hashContent, hashString } from '../hash.js'
import { _canonicalize } from '../hash.js'
import {
  generateKeypair,
  serializeKeypair,
  deserializeKeypair,
  deriveNodeId,
  getIdentity,
} from '../keys.js'
import { signPayload, verifySignature, signObject } from '../sign.js'
import { computeMerkleRoot, buildMerkleProof, verifyMerkleProof } from '../merkle.js'

// ── Hashing ─────────────────────────────────────────────────────
describe('hash', () => {
  it('produces deterministic hashes for objects', () => {
    const a = { b: 2, a: 1 }
    const b = { a: 1, b: 2 }
    expect(hashContent(a)).toBe(hashContent(b))
  })

  it('canonicalizes nested objects with sorted keys', () => {
    const canonical = _canonicalize({ z: { b: 2, a: 1 }, a: 'x' })
    expect(canonical).toBe('{"a":"x","z":{"a":1,"b":2}}')
  })

  it('canonicalizes arrays', () => {
    const canonical = _canonicalize([3, 1, 2])
    expect(canonical).toBe('[3,1,2]')
  })

  it('canonicalizes null', () => {
    expect(_canonicalize(null)).toBe('null')
  })

  it('hashes different objects differently', () => {
    expect(hashContent({ a: 1 })).not.toBe(hashContent({ a: 2 }))
  })

  it('hashString returns 64 hex chars (SHA-256)', () => {
    const h = hashString('hello')
    expect(h).toHaveLength(64)
    expect(/^[a-f0-9]{64}$/.test(h)).toBe(true)
  })
})

// ── Keys ────────────────────────────────────────────────────────
describe('keys', () => {
  it('generates an Ed25519 keypair', () => {
    const kp = generateKeypair()
    expect(kp.publicKey).toBeInstanceOf(Uint8Array)
    expect(kp.privateKey).toBeInstanceOf(Uint8Array)
    expect(kp.publicKey.length).toBeGreaterThan(0)
    expect(kp.privateKey.length).toBeGreaterThan(0)
  })

  it('serializes and deserializes roundtrip', () => {
    const kp = generateKeypair()
    const serialized = serializeKeypair(kp)
    expect(typeof serialized.publicKey).toBe('string')
    expect(typeof serialized.privateKey).toBe('string')

    const restored = deserializeKeypair(serialized)
    expect(Buffer.from(restored.publicKey)).toEqual(Buffer.from(kp.publicKey))
    expect(Buffer.from(restored.privateKey)).toEqual(Buffer.from(kp.privateKey))
  })

  it('derives stable nodeId from publicKey', () => {
    const kp = generateKeypair()
    const id1 = deriveNodeId(kp.publicKey)
    const id2 = deriveNodeId(kp.publicKey)
    expect(id1).toBe(id2)
    expect(id1).toHaveLength(16)
  })

  it('getIdentity returns nodeId and publicKey', () => {
    const kp = generateKeypair()
    const identity = getIdentity(kp)
    expect(identity.nodeId).toHaveLength(16)
    expect(identity.publicKey).toBeTruthy()
  })
})

// ── Sign / Verify ───────────────────────────────────────────────
describe('sign', () => {
  it('signs and verifies a payload', () => {
    const kp = generateKeypair()
    const payload = 'hello, network!'
    const sig = signPayload(payload, kp.privateKey)
    expect(verifySignature(payload, sig, kp.publicKey)).toBe(true)
  })

  it('rejects tampered payload', () => {
    const kp = generateKeypair()
    const sig = signPayload('original', kp.privateKey)
    expect(verifySignature('tampered', sig, kp.publicKey)).toBe(false)
  })

  it('rejects wrong public key', () => {
    const kp1 = generateKeypair()
    const kp2 = generateKeypair()
    const sig = signPayload('hello', kp1.privateKey)
    expect(verifySignature('hello', sig, kp2.publicKey)).toBe(false)
  })

  it('signObject works with JSON objects', () => {
    const kp = generateKeypair()
    const obj = { action: 'propose', data: [1, 2, 3] }
    const sig = signObject(obj, kp)
    expect(verifySignature(JSON.stringify(obj), sig, kp.publicKey)).toBe(true)
  })
})

// ── Merkle ──────────────────────────────────────────────────────
describe('merkle', () => {
  it('returns empty string for empty input', () => {
    expect(computeMerkleRoot([])).toBe('')
  })

  it('returns the hash itself for single element', () => {
    const h = hashString('test')
    expect(computeMerkleRoot([h])).toBe(h)
  })

  it('computes deterministic root for ordered hashes', () => {
    const hashes = ['aaa', 'bbb', 'ccc'].map(hashString)
    const root1 = computeMerkleRoot(hashes)
    const root2 = computeMerkleRoot(hashes)
    expect(root1).toBe(root2)
  })

  it('different inputs produce different roots', () => {
    const root1 = computeMerkleRoot([hashString('a'), hashString('b')])
    const root2 = computeMerkleRoot([hashString('a'), hashString('c')])
    expect(root1).not.toBe(root2)
  })

  it('builds and verifies merkle proof for 4 leaves', () => {
    const hashes = ['alpha', 'beta', 'gamma', 'delta'].map(hashString)
    const root = computeMerkleRoot(hashes)

    for (let i = 0; i < hashes.length; i++) {
      const proof = buildMerkleProof(hashes, i)
      expect(verifyMerkleProof(hashes[i], proof, root)).toBe(true)
    }
  })

  it('builds and verifies merkle proof for odd-count leaves', () => {
    const hashes = ['one', 'two', 'three'].map(hashString)
    const root = computeMerkleRoot(hashes)

    const proof0 = buildMerkleProof(hashes, 0)
    expect(verifyMerkleProof(hashes[0], proof0, root)).toBe(true)

    const proof1 = buildMerkleProof(hashes, 1)
    expect(verifyMerkleProof(hashes[1], proof1, root)).toBe(true)
  })

  it('rejects proof with wrong leaf', () => {
    const hashes = ['a', 'b', 'c', 'd'].map(hashString)
    const root = computeMerkleRoot(hashes)
    const proof = buildMerkleProof(hashes, 0)
    expect(verifyMerkleProof(hashString('wrong'), proof, root)).toBe(false)
  })
})
