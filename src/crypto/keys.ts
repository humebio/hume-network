import { generateKeyPairSync, createPublicKey, createPrivateKey } from 'node:crypto'
import { hashString } from './hash.js'
import type { NodeKeypair, SerializedKeypair, NodeIdentity } from '../shared/crypto-types.js'

/** Generate a new Ed25519 keypair */
export function generateKeypair(): NodeKeypair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }),
  }
}

/** Serialize keypair to base64 for storage */
export function serializeKeypair(kp: NodeKeypair): SerializedKeypair {
  return {
    publicKey: Buffer.from(kp.publicKey).toString('base64'),
    privateKey: Buffer.from(kp.privateKey).toString('base64'),
  }
}

/** Deserialize keypair from base64 */
export function deserializeKeypair(skp: SerializedKeypair): NodeKeypair {
  return {
    publicKey: new Uint8Array(Buffer.from(skp.publicKey, 'base64')),
    privateKey: new Uint8Array(Buffer.from(skp.privateKey, 'base64')),
  }
}

/** Derive a short node ID from the public key (first 16 hex chars of SHA-256) */
export function deriveNodeId(publicKey: Uint8Array): string {
  return hashString(Buffer.from(publicKey).toString('base64')).slice(0, 16)
}

/** Get the public identity from a keypair */
export function getIdentity(kp: NodeKeypair): NodeIdentity {
  return {
    nodeId: deriveNodeId(kp.publicKey),
    publicKey: Buffer.from(kp.publicKey).toString('base64'),
  }
}

/** Create a Node.js crypto KeyObject from raw public key bytes */
export function toPublicKeyObject(publicKey: Uint8Array) {
  return createPublicKey({ key: Buffer.from(publicKey), format: 'der', type: 'spki' })
}

/** Create a Node.js crypto KeyObject from raw private key bytes */
export function toPrivateKeyObject(privateKey: Uint8Array) {
  return createPrivateKey({ key: Buffer.from(privateKey), format: 'der', type: 'pkcs8' })
}
