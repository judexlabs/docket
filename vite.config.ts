import { fileURLToPath } from 'node:url';
import landminesAll from '@interfere/landmines/configs/all.json' with { type: 'json' };
import { defineConfig, type UserConfig } from 'vite-plus';

const ignorePatterns = ['dist/**', '**/routeTree.gen.ts'];

export default defineConfig({
  fmt: {
    singleQuote: true,
    semi: true,
    sortPackageJson: true,
    ignorePatterns: [...ignorePatterns, 'docs/superpowers/**'],
  },
  lint: {
    extends: [landminesAll as NonNullable<UserConfig['lint']>],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      'landmines/max-exports-per-module': [
        'warn',
        {
          allow: {
            'packages/protocol/src/index.ts': 67,
            'packages/protocol/src/schemas.ts': 46,
            'apps/web/src/db/schema.ts': 19,
          },
        },
      ],
      'landmines/package-scripts': ['warn', { names: ['check'] }],
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    ignorePatterns,
  },
  staged: {
    '*.{ts,tsx,js,jsx,mjs,json}': 'vp check --fix',
  },
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'protocol',
          environment: 'node',
          include: ['packages/protocol/**/*.test.ts'],
        },
      },
      {
        resolve: {
          alias: {
            '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)),
          },
        },
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['apps/web/**/*.test.{ts,tsx}'],
        },
      },
      {
        test: {
          name: 'cli',
          environment: 'node',
          include: ['packages/cli/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'mcp',
          environment: 'node',
          include: ['packages/mcp/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'tools',
          environment: 'node',
          include: ['tools/**/*.test.ts'],
        },
      },
    ],
    coverage: {
      reporter: ['text', 'html'],
    },
  },
});
