import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleRobotsRequest } from '../server/seo/discovery.ts';
import { readDocketEnv } from '../server/read-env.ts';

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: () => handleRobotsRequest(readDocketEnv(env)),
    },
  },
});
