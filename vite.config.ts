import { fileURLToPath } from 'node:url';
import remandLintAll from '@judexlabs/remand-lint/oxlint/all' with { type: 'json' };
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
    extends: [remandLintAll as NonNullable<UserConfig['lint']>],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    overrides: [
      {
        files: ['packages/protocol/src/index.ts'],
        rules: {
          'remand-lint/max-exports-per-module': ['error', { max: 67 }],
        },
      },
      {
        files: ['packages/protocol/src/schemas.ts'],
        rules: {
          'remand-lint/max-exports-per-module': ['error', { max: 46 }],
        },
      },
      {
        files: ['apps/web/src/db/schema.ts'],
        rules: {
          'remand-lint/max-exports-per-module': ['error', { max: 18 }],
        },
      },
      {
        files: ['**/*.test.{ts,tsx}', '**/test-sqlite-d1.ts'],
        rules: {
          'remand-lint/no-double-type-assertion': 'off',
        },
      },
    ],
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
