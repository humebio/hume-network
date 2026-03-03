import { BaseCollector } from '@humebio/collector-sdk'
import type { Observation, CollectorConfig } from '@humebio/collector-sdk'
import { AppUsageObserver } from './app-usage-observer.js'
import { ShellObserver } from './shell-observer.js'
import { SystemStateObserver } from './system-state-observer.js'
import type { SystemCollectorOptions } from './system-types.js'

export class SystemCollector extends BaseCollector {
  private readonly appUsage: AppUsageObserver
  private readonly shell: ShellObserver
  private readonly systemState: SystemStateObserver

  constructor(config?: Partial<CollectorConfig>, options?: SystemCollectorOptions) {
    super(
      {
        id: 'system',
        name: 'System Collector',
        version: '0.1.0',
        description: 'Observes macOS system patterns: app usage, shell history, system state',
        category: 'productivity',
      },
      config
    )

    this.appUsage = new AppUsageObserver()
    this.shell = new ShellObserver(options?.historyPath, options?.historyLimit)
    this.systemState = new SystemStateObserver()
  }

  async checkPrerequisites(): Promise<boolean> {
    return process.platform === 'darwin'
  }

  protected async doCollect(): Promise<Observation[]> {
    // Take fresh samples
    this.appUsage.takeSample()
    this.systemState.takeSnapshot()

    // Collect observations from all 3 observers
    const appObs = this.appUsage.collect()
    const shellObs = this.shell.collect()
    const stateObs = this.systemState.collect()

    return [...appObs, ...shellObs, ...stateObs]
  }
}
