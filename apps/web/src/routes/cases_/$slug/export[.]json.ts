import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleCaseExportJson } from '../../../server/export-handlers.ts';
import { readDocketEnv } from '../../../server/read-env.ts';

export const Route = createFileRoute('/cases_/$slug/export.json')({
  server: {
    handlers: {
      GET: ({ params }) => handleCaseExportJson(params.slug, readDocketEnv(env)),
    },
  },
});
