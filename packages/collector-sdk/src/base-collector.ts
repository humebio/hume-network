import { EventEmitter } from 'node:events'
import type {
  ICollector,
  CollectorMetadata,
  CollectorConfig,
  ObservationSink,
  Observation,
} from './collector-types.js'
import { DEFAULT_COLLECTOR_CONFIG } from './collector-types.js'

export interface CollectorEvents {
  'collector:started': [metadata: CollectorMetadata]
  'collector:stopped': [metadata: CollectorMetadata]
  'collector:error': [error: Error, metadata: CollectorMetadata]
  'collector:collected': [count: number, metadata: CollectorMetadata]
}

export abstract class BaseCollector
  extends EventEmitter<CollectorEvents>
  implements ICollector
{
  readonly metadata: CollectorMetadata
  readonly config: CollectorConfig

  private sink: ObservationSink | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(metadata: CollectorMetadata, config?: Partial<CollectorConfig>) {
    super()
    this.metadata = metadata
    this.config = { ...DEFAULT_COLLECTOR_CONFIG, ...config }
  }

  /** Subclass implements: check if prerequisites are met */
  abstract checkPrerequisites(): Promise<boolean>

  /** Subclass implements: collect observations and return them */
  protected abstract doCollect(): Promise<Observation[]>

  async init(): Promise<void> {
    // Base does nothing — subclass can override
  }

  async start(sink: ObservationSink): Promise<void> {
    if (this.running) return

    const ready = await this.checkPrerequisites()
    if (!ready) {
      throw new Error(
        `Collector "${this.metadata.id}" prerequisites not met`
      )
    }

    this.sink = sink
    this.running = true

    // Initial collection
    await this.collect()

    // Periodic collection
    this.timer = setInterval(() => {
      this.collect().catch((err) => {
        this.emit('collector:error', err as Error, this.metadata)
      })
    }, this.config.intervalMs)

    this.emit('collector:started', this.metadata)
  }

  async stop(): Promise<void> {
    if (!this.running) return

    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }

    this.running = false
    this.sink = null
    this.emit('collector:stopped', this.metadata)
  }

  get isRunning(): boolean {
    return this.running
  }

  private async collect(): Promise<void> {
    try {
      const observations = await this.doCollect()

      if (this.sink && observations.length > 0) {
        for (const obs of observations) {
          this.sink(obs)
        }
      }

      this.emit('collector:collected', observations.length, this.metadata)
    } catch (err) {
      this.emit('collector:error', err as Error, this.metadata)
    }
  }
}
