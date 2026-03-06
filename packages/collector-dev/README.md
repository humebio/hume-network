# @humebio/collector-dev

Developer pattern collector for [Hume Network](https://github.com/humebio/hume-network) — observes git activity and file edits to mine coding patterns.

## Install

```bash
npm install @humebio/collector-dev
```

## Usage

```typescript
import { DevCollector } from '@humebio/collector-dev'

const collector = new DevCollector({
  repoPath: '/path/to/repo',       // default: cwd
  gitHistoryHours: 24,              // default: 24
  watchExtensions: ['.ts', '.py'],  // default: common code extensions
  scanDirs: ['/path/to/projects'],  // default: [cwd]
})

await collector.start(sink)
```

## What It Observes

### Git Observer
- **Commit frequency** — how often you commit (productivity pattern)
- **Commit size** — small/medium/large (workflow pattern)
- **Peak coding hour** — when you're most active (habit pattern)

### File Observer
- **Language preference** — which file types you edit most
- **Editing style** — focused (few extensions) vs scattered (many)

## Privacy

No file names, commit messages, paths, or code content ever leaves your machine. Only aggregated metrics (counts, distributions, categories) are shared as patterns.

## License

[MIT](../../LICENSE)
