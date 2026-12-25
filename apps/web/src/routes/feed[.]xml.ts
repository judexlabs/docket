import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleFeedRequest } from '../server/seo/discovery.ts';
import { readDocketEnv } from '../server/read-env.ts';

export const Route = createFileRoute('/feed.xml')({
  server: {
    handlers: {
      GET: ({ request }) => handleFeedRequest(request, readDocketEnv(env)),
    },
  },
});
