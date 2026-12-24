import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleRobotsRequest } from '../server/seo/discovery.ts';
import type { DocketEnv } from '../server/env.ts';

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: () => handleRobotsRequest(env as unknown as DocketEnv),
    },
  },
});
