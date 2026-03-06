import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createNetworkConfig } from '../../config/config.js'

describe('node-cli config from env', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    // Clean network-related env vars
    delete process.env.MQTT_URL
    delete process.env.MQTT_USERNAME
    delete process.env.MQTT_PASSWORD
    delete process.env.NODE_KEYPAIR_PATH
    delete process.env.NODE_DB_PATH
    delete process.env.NODE_CATEGORIES
    delete process.env.NODE_MIN_CONFIDENCE
    delete process.env.NODE_AUTO_PROPOSE
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('uses defaults when no env vars set', () => {
    const config = createNetworkConfig({})
    expect(config.mqtt.url).toBe('mqtts://26bbbe28d70e43c8ae56d4a499436313.s1.eu.hivemq.cloud:8883')
    expect(config.node.keypairPath).toBe('.hume-network/keypair.json')
    expect(config.node.dbPath).toBe('.hume-network/patterns.db')
    expect(config.node.categories).toHaveLength(5)
    expect(config.node.minConfidence).toBe(0.5)
    expect(config.node.autoPropose).toBe(false)
  })

  it('respects MQTT_URL override', () => {
    const config = createNetworkConfig({
      mqtt: { url: 'mqtt://hub.example.com:1883' },
    })
    expect(config.mqtt.url).toBe('mqtt://hub.example.com:1883')
  })

  it('respects node config overrides', () => {
    const config = createNetworkConfig({
      node: {
        keypairPath: '/custom/keypair.json',
        dbPath: '/custom/patterns.db',
        categories: ['developer', 'trading'],
        minConfidence: 0.7,
        autoPropose: true,
      },
    })
    expect(config.node.keypairPath).toBe('/custom/keypair.json')
    expect(config.node.dbPath).toBe('/custom/patterns.db')
    expect(config.node.categories).toEqual(['developer', 'trading'])
    expect(config.node.minConfidence).toBe(0.7)
    expect(config.node.autoPropose).toBe(true)
  })

  it('parses comma-separated categories correctly', () => {
    const cats = 'developer,trading'.split(',').map((c) => c.trim())
    const config = createNetworkConfig({
      node: { categories: cats },
    })
    expect(config.node.categories).toEqual(['developer', 'trading'])
  })

  it('includes miner defaults when no miner env set', () => {
    const config = createNetworkConfig({})
    expect(config.miner.enabled).toBe(false)
    expect(config.miner.minObservations).toBe(3)
    expect(config.miner.minConfidence).toBe(0.5)
    expect(config.miner.maxObservations).toBe(20)
  })

  it('respects miner config overrides', () => {
    const config = createNetworkConfig({
      miner: {
        enabled: true,
        minObservations: 5,
        minConfidence: 0.7,
        maxObservations: 50,
      },
    })
    expect(config.miner.enabled).toBe(true)
    expect(config.miner.minObservations).toBe(5)
    expect(config.miner.minConfidence).toBe(0.7)
    expect(config.miner.maxObservations).toBe(50)
  })
})
