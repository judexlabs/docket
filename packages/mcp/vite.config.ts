import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: {
    entry: {
      index: 'src/index.ts',
    },
    format: ['esm'],
    dts: false,
    clean: true,
    platform: 'node',
    target: 'node22',
    fixedExtension: false,
    deps: {
      neverBundle: ['@judexlabs/docket-protocol', /^@modelcontextprotocol\/sdk/, 'zod'],
    },
  },
});
