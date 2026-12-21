import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: {
    entry: {
      cli: 'src/index.ts',
    },
    format: ['esm'],
    dts: false,
    clean: true,
    platform: 'node',
    target: 'node22',
    fixedExtension: false,
    deps: {
      neverBundle: ['@judexlabs/docket-protocol', 'zod'],
    },
  },
});
