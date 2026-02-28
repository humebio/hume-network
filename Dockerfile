FROM node:22-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@9 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/collector-sdk/package.json packages/collector-sdk/
COPY packages/collector-dev/package.json packages/collector-dev/
RUN pnpm install --frozen-lockfile

COPY tsconfig.json tsup.config.ts ./
COPY src/ src/

RUN pnpm build

# ── Production ───────────────────────────────────────────────
FROM node:22-slim

WORKDIR /app

RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@9 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/collector-sdk/package.json packages/collector-sdk/
COPY packages/collector-dev/package.json packages/collector-dev/
RUN pnpm install --frozen-lockfile --prod

COPY --from=builder /app/dist dist/

ENV NODE_ENV=production

CMD ["node", "dist/cli/hub-cli.js"]
