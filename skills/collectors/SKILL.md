---
name: collectors
description: Automated pattern collectors for hume-network. Collectors observe real-world activity (git commits, file edits) and feed privacy-safe observations into the pattern mining pipeline.
metadata: {"openclaw":{"always":false,"emoji":"📡","anyBins":["git"]}}
---

# Collectors

Collectors are automated observation sources that feed the hume-network pattern mining pipeline. They observe real-world activity and produce privacy-safe `Observation` objects.

## Architecture

```
Collector → Observation → node.observe() → PatternMiner → propose → network
```

Collectors run as plugins loaded via dynamic import. They follow a common lifecycle managed by `BaseCollector`:

1. `checkPrerequisites()` — verify dependencies (e.g. git installed)
2. `start(sink)` — begin periodic collection, send observations to sink
3. `doCollect()` — subclass implements actual data gathering
4. `stop()` — clean shutdown

## Available Collectors

### `dev` — Developer Collector (`@humebio/collector-dev`)

Observes developer workflow patterns from git and file activity.

**Prerequisites:** `git` CLI available, running inside a git repository.

**What it observes (privacy-safe, no file names or repo names):**

| Pattern | Source | Example Observation |
|---------|--------|---------------------|
| Commit frequency | `git log` | "5 commits in 24h" |
| Commit size | `git log --shortstat` | "avg 40+ 10- (medium commits)" |
| Peak coding hour | hour distribution | "most active at 10:00" |
| Language preference | file extensions | "primary: .ts" |
| Editing style | extension diversity | "focused (2 extensions)" |

**Privacy guarantees:**
- NO file names, paths, or repo names collected
- NO commit messages read
- NO author names or emails used
- Only aggregated metrics (counts, averages, distributions)

## Configuration

### Environment Variables

```bash
# Enable collectors (comma-separated IDs)
COLLECTORS=dev

# Collection interval (default: 300000 = 5 min)
COLLECTOR_INTERVAL_MS=300000

# Miner MUST be enabled for collectors to work
MINER_ENABLED=true
```

### Programmatic

```typescript
import { DevCollector } from '@humebio/collector-dev'

const collector = new DevCollector(
  { intervalMs: 60_000 },           // collect every minute
  { repoPath: '/path/to/repo' }    // options
)

await collector.start((observation) => {
  node.observe(observation)
})
```

## Writing a Custom Collector

Use `@humebio/collector-sdk` to build your own:

```typescript
import { BaseCollector, observe } from '@humebio/collector-sdk'
import type { Observation } from '@humebio/collector-sdk'

class MyCollector extends BaseCollector {
  constructor() {
    super({
      id: 'my-collector',
      name: 'My Collector',
      version: '0.1.0',
      description: 'Collects something useful',
      category: 'productivity',
    })
  }

  async checkPrerequisites(): Promise<boolean> {
    return true // check your deps
  }

  protected async doCollect(): Promise<Observation[]> {
    return [
      observe()
        .category('productivity')
        .autoTime()
        .activity('my activity')
        .action('habit', 'my pattern description')
        .outcome('metric_name', '+10%')
        .build()
    ]
  }
}
```

### SDK Helpers

- `observe()` — Fluent observation builder
- `detectTimeOfDay(date)` — morning/afternoon/evening/night
- `computeConfidence(observations, max)` — logarithmic confidence (mirrors PatternMiner)
- `BaseCollector` — Timer lifecycle, error handling, events

## Observation Format

Every collector produces `Observation` objects:

```yaml
timestamp: "2025-06-15T10:30:00Z"
category: "developer"
context:
  time: "morning"
  activity: "coding"
  state: "focused"          # optional
action:
  type: "workflow"
  description: "commit frequency"
  params:                   # optional
    commitsPerDay: 5
outcome:
  metric: "productivity"
  change: "5 commits in 24h"
```

These are identical to the `Observation` type consumed by `PatternMiner.ingest()`.
