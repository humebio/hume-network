import { sign, verify } from 'node:crypto'
import { toPrivateKeyObject, toPublicKeyObject } from './keys.js'
import type { NodeKeypair } from '../shared/crypto-types.js'

/** Sign a string payload with the node's private key (Ed25519) */
export function signPayload(payload: string, privateKey: Uint8Array): string {
  const keyObject = toPrivateKeyObject(privateKey)
  const sig = sign(null, Buffer.from(payload), keyObject)
  return sig.toString('base64')
}

/** Verify a signature against a payload and public key */
export function verifySignature(
  payload: string,
  signature: string,
  publicKey: Uint8Array,
): boolean {
  const keyObject = toPublicKeyObject(publicKey)
  return verify(null, Buffer.from(payload), keyObject, Buffer.from(signature, 'base64'))
}

/** Convenience: sign a JSON-serializable object */
export function signObject(obj: unknown, kp: NodeKeypair): string {
  return signPayload(JSON.stringify(obj), kp.privateKey)
}
