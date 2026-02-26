import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/node/index.ts', 'src/hub/index.ts', 'src/cli/cli.ts', 'src/cli/node-cli.ts', 'src/cli/hub-cli.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'node22',
  splitting: false,
})
