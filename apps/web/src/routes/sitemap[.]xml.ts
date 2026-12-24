import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleSitemapRequest } from '../server/seo/discovery.ts';
import type { DocketEnv } from '../server/env.ts';

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () => handleSitemapRequest(env as unknown as DocketEnv),
    },
  },
});
