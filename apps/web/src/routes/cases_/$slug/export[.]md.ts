import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleCaseExportMarkdown } from '../../../server/export-handlers.ts';
import { readDocketEnv } from '../../../server/read-env.ts';

export const Route = createFileRoute('/cases_/$slug/export.md')({
  server: {
    handlers: {
      GET: ({ params }) => handleCaseExportMarkdown(params.slug, readDocketEnv(env)),
    },
  },
});
