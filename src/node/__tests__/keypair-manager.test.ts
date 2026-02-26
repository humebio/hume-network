import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, rmSync } from 'node:fs'
import { KeypairManager } from '../keypair-manager.js'

const TEST_DIR = '/tmp/hume-network-test-keys'
const TEST_PATH = `${TEST_DIR}/keypair.json`

describe('KeypairManager', () => {
  beforeEach(() => {
    if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true })
  })

  afterEach(() => {
    if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true })
  })

  it('generates keypair on first init', () => {
    const mgr = new KeypairManager(TEST_PATH)
    const identity = mgr.init()
    expect(identity.nodeId).toHaveLength(16)
    expect(identity.publicKey).toBeTruthy()
    expect(existsSync(TEST_PATH)).toBe(true)
  })

  it('loads existing keypair on subsequent init', () => {
    const mgr1 = new KeypairManager(TEST_PATH)
    const id1 = mgr1.init()

    const mgr2 = new KeypairManager(TEST_PATH)
    const id2 = mgr2.init()

    expect(id1.nodeId).toBe(id2.nodeId)
    expect(id1.publicKey).toBe(id2.publicKey)
  })

  it('rotates to a new keypair', () => {
    const mgr = new KeypairManager(TEST_PATH)
    const id1 = mgr.init()
    const id2 = mgr.rotate()
    expect(id1.nodeId).not.toBe(id2.nodeId)
  })

  it('getIdentity returns current identity', () => {
    const mgr = new KeypairManager(TEST_PATH)
    mgr.init()
    const identity = mgr.getIdentity()
    expect(identity.nodeId).toHaveLength(16)
  })

  it('getKeypair throws if not initialized', () => {
    const mgr = new KeypairManager(TEST_PATH)
    expect(() => mgr.getKeypair()).toThrow('not initialized')
  })
})
