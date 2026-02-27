# Contributing to hume-network

## Development Setup

```bash
# Clone the repo
git clone https://github.com/humebio/hume-network.git
cd hume-network

# Install dependencies
pnpm install

# Build
pnpm build

# Run tests
pnpm test -- --run

# Typecheck
pnpm typecheck
```

## Branch Naming

- `feat/` — New features
- `fix/` — Bug fixes
- `chore/` — Maintenance, dependencies, CI
- `docs/` — Documentation only
- `refactor/` — Code restructuring without behavior change
- `test/` — Adding or updating tests

## Commit Messages

Follow conventional commits format:

```
type(scope): description
```

**Types:** `feat`, `fix`, `chore`, `docs`, `test`, `refactor`

**Examples:**
```
feat(node): add pattern deduplication
fix(hub): handle MQTT reconnection on timeout
chore: update dependencies
docs: add hub deployment guide
```

## Pull Request Process

1. Create a branch from `main` using the naming convention above
2. Make your changes
3. Ensure all checks pass:
   - `pnpm typecheck`
   - `pnpm test -- --run`
   - `pnpm build`
4. Open a PR against `main`
5. Fill in the PR template

## Code Standards

- **ESM only** — `"type": "module"` in package.json
- **Strict TypeScript** — `strict: true` in tsconfig
- **Testing** — Vitest with v8 coverage
- **Build** — tsup for bundling
- **Formatting** — See `.editorconfig` for basic rules

## Adding a Changeset

When your PR includes user-facing changes, add a changeset:

```bash
pnpm changeset
```

Follow the prompts to describe the change and its semver impact (patch/minor/major).
