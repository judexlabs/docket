import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import type { DocketEnv } from '../../../server/env.ts';
import { handleCaseExportJson } from '../../../server/export-handlers.ts';

export const Route = createFileRoute('/cases_/$slug/export.json')({
  server: {
    handlers: {
      GET: ({ params }) => handleCaseExportJson(params.slug, env as unknown as DocketEnv),
    },
  },
});
