import { describe, it, expect } from 'vitest'
import { createNetworkConfig } from '../config.js'

describe('config', () => {
  it('creates config with all defaults', () => {
    const config = createNetworkConfig()
    expect(config.mqtt.url).toBe('mqtts://26bbbe28d70e43c8ae56d4a499436313.s1.eu.hivemq.cloud:8883')
    expect(config.mqtt.keepalive).toBe(60)
    expect(config.node.minConfidence).toBe(0.5)
    expect(config.node.minObservations).toBe(3)
    expect(config.node.autoPropose).toBe(false)
    expect(config.node.categories).toHaveLength(5)
    expect(config.hub).toBeUndefined()
  })

  it('accepts partial overrides', () => {
    const config = createNetworkConfig({
      mqtt: { url: 'mqtt://custom:1883' },
      node: { minConfidence: 0.8, autoPropose: true },
    })
    expect(config.mqtt.url).toBe('mqtt://custom:1883')
    expect(config.mqtt.keepalive).toBe(60) // default preserved
    expect(config.node.minConfidence).toBe(0.8)
    expect(config.node.autoPropose).toBe(true)
  })

  it('accepts hub config when provided', () => {
    const config = createNetworkConfig({
      hub: {
        pgUrl: 'postgresql://db:5432/test',
        minVotesForValidation: 5,
      },
    })
    expect(config.hub!.pgUrl).toBe('postgresql://db:5432/test')
    expect(config.hub!.minVotesForValidation).toBe(5)
    expect(config.hub!.voteThreshold).toBe(0.6)
  })

  it('rejects invalid mqtt url', () => {
    expect(() => createNetworkConfig({ mqtt: { url: 'not-a-url' } })).toThrow()
  })

  it('rejects negative keepalive', () => {
    expect(() => createNetworkConfig({ mqtt: { keepalive: -1 } })).toThrow()
  })

  it('rejects minConfidence out of range', () => {
    expect(() => createNetworkConfig({ node: { minConfidence: 1.5 } })).toThrow()
    expect(() => createNetworkConfig({ node: { minConfidence: -0.1 } })).toThrow()
  })

  it('rejects invalid categories', () => {
    expect(() =>
      createNetworkConfig({ node: { categories: ['invalid_cat'] } }),
    ).toThrow()
  })

  it('rejects voteThreshold out of range', () => {
    expect(() => createNetworkConfig({ hub: { voteThreshold: 2.0 } })).toThrow()
  })
})
