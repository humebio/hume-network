import { describe, it, expect } from 'vitest'
import { createNetworkConfig } from '../../config/config.js'

describe('hub-cli config from env', () => {
  it('uses defaults when no env vars set', () => {
    const config = createNetworkConfig({ hub: {} })
    expect(config.hub).toBeDefined()
    expect(config.hub!.pgUrl).toBe('postgresql://localhost:5432/hume_network')
    expect(config.hub!.minVotesForValidation).toBe(3)
    expect(config.hub!.voteThreshold).toBe(0.6)
    expect(config.hub!.proposalTtlMs).toBe(86400000)
    expect(config.hub!.merkleIntervalMs).toBe(300000)
  })

  it('respects PG_URL override', () => {
    const config = createNetworkConfig({
      hub: { pgUrl: 'postgresql://user:pass@db:5432/custom' },
    })
    expect(config.hub!.pgUrl).toBe('postgresql://user:pass@db:5432/custom')
  })

  it('respects hub config overrides', () => {
    const config = createNetworkConfig({
      hub: {
        minVotesForValidation: 5,
        voteThreshold: 0.8,
        proposalTtlMs: 3600000,
        merkleIntervalMs: 60000,
      },
    })
    expect(config.hub!.minVotesForValidation).toBe(5)
    expect(config.hub!.voteThreshold).toBe(0.8)
    expect(config.hub!.proposalTtlMs).toBe(3600000)
    expect(config.hub!.merkleIntervalMs).toBe(60000)
  })

  it('hub config is optional (node-only mode)', () => {
    const config = createNetworkConfig({})
    expect(config.hub).toBeUndefined()
  })
})
