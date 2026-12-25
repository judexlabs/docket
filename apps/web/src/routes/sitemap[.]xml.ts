import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleSitemapRequest } from '../server/seo/discovery.ts';
import { readDocketEnv } from '../server/read-env.ts';

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () => handleSitemapRequest(readDocketEnv(env)),
    },
  },
});
