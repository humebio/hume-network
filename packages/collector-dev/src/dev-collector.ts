import { BaseCollector } from '@humebio/collector-sdk'
import type { Observation, CollectorConfig } from '@humebio/collector-sdk'
import { GitObserver } from './git-observer.js'
import { FileObserver } from './file-observer.js'
import type { DevCollectorOptions } from './dev-types.js'

export class DevCollector extends BaseCollector {
  private readonly git: GitObserver
  private readonly file: FileObserver

  constructor(config?: Partial<CollectorConfig>, options?: DevCollectorOptions) {
    super(
      {
        id: 'dev',
        name: 'Developer Collector',
        version: '0.1.0',
        description: 'Observes developer patterns from git activity and file edits',
        category: 'developer',
      },
      config
    )

    this.git = new GitObserver(options?.repoPath, options?.gitHistoryHours)
    this.file = new FileObserver({
      scanDirs: options?.scanDirs,
      watchExtensions: options?.watchExtensions,
    })
  }

  async checkPrerequisites(): Promise<boolean> {
    return this.git.isAvailable()
  }

  protected async doCollect(): Promise<Observation[]> {
    const gitObs = this.git.collect()
    const fileObs = this.file.collect()
    return [...gitObs, ...fileObs]
  }
}
