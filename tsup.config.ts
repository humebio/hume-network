import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/node/index.ts', 'src/hub/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'node22',
  splitting: false,
})
