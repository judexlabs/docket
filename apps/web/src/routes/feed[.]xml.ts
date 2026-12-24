import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleFeedRequest } from '../server/seo/discovery.ts';
import type { DocketEnv } from '../server/env.ts';

export const Route = createFileRoute('/feed.xml')({
  server: {
    handlers: {
      GET: ({ request }) => handleFeedRequest(request, env as unknown as DocketEnv),
    },
  },
});
