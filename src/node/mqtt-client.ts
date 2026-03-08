import { EventEmitter } from 'node:events'
import mqtt from 'mqtt'
import type { MqttClient, IClientOptions } from 'mqtt'
import type { MqttConfig } from '../config/config.js'
import type { AnyNetworkMessage } from '../shared/mqtt-types.js'

export interface NetworkMqttEvents {
  connected: []
  disconnected: []
  error: [error: Error]
  message: [topic: string, payload: AnyNetworkMessage]
}

export class NetworkMqttClient extends EventEmitter<NetworkMqttEvents> {
  private client: MqttClient | null = null
  private readonly config: MqttConfig

  constructor(config: MqttConfig) {
    super()
    this.config = config
  }

  async connect(clientId?: string): Promise<void> {
    const opts: IClientOptions = {
      clientId: clientId ?? `${this.config.clientIdPrefix}-${Date.now()}`,
      keepalive: this.config.keepalive,
      reconnectPeriod: this.config.reconnectPeriod,
      username: this.config.username,
      password: this.config.password,
    }

    return new Promise((resolve, reject) => {
      this.client = mqtt.connect(this.config.url, opts)
      let resolved = false

      this.client.on('connect', () => {
        resolved = true
        this.emit('connected')
        resolve()
      })

      this.client.on('error', (err) => {
        if (!resolved) {
          // First connect failed — reject the promise
          resolved = true
          reject(err)
          return
        }
        // After initial connect, emit error safely (don't crash if no listener)
        if (this.listenerCount('error') > 0) {
          this.emit('error', err)
        }
      })

      this.client.on('reconnect', () => {
        this.emit('connected')
      })

      this.client.on('close', () => {
        this.emit('disconnected')
      })

      this.client.on('message', (topic, payload) => {
        try {
          const msg = JSON.parse(payload.toString()) as AnyNetworkMessage
          this.emit('message', topic, msg)
        } catch {
          // Ignore malformed messages
        }
      })
    })
  }

  async subscribe(topic: string | string[]): Promise<void> {
    if (!this.client) throw new Error('Not connected')
    return new Promise((resolve, reject) => {
      this.client!.subscribe(topic, (err) => {
        if (err) reject(err)
        else resolve()
      })
    })
  }

  async publish(topic: string, message: AnyNetworkMessage): Promise<void> {
    if (!this.client) throw new Error('Not connected')
    return new Promise((resolve, reject) => {
      this.client!.publish(topic, JSON.stringify(message), { qos: 1 }, (err) => {
        if (err) reject(err)
        else resolve()
      })
    })
  }

  async disconnect(): Promise<void> {
    if (!this.client) return
    return new Promise((resolve) => {
      this.client!.end(false, () => resolve())
    })
  }

  get connected(): boolean {
    return this.client?.connected ?? false
  }
}
