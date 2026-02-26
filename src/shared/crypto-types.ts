// ── Ed25519 keypair ─────────────────────────────────────────────
export interface NodeKeypair {
  publicKey: Uint8Array
  privateKey: Uint8Array
}

/** Base64-encoded keys for persistence */
export interface SerializedKeypair {
  publicKey: string
  privateKey: string
}

/** Public identity of a node */
export interface NodeIdentity {
  nodeId: string       // SHA-256 of publicKey (hex, first 16 chars)
  publicKey: string    // base64-encoded Ed25519 public key
}
