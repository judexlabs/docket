import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import type { DocketEnv } from '../../../server/env.ts';
import { handleCaseExportMarkdown } from '../../../server/export-handlers.ts';

export const Route = createFileRoute('/cases_/$slug/export.md')({
  server: {
    handlers: {
      GET: ({ params }) => handleCaseExportMarkdown(params.slug, env as unknown as DocketEnv),
    },
  },
});
