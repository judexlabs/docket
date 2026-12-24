import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleLlmsTxtRequest } from '../server/seo/discovery.ts';
import type { DocketEnv } from '../server/env.ts';

export const Route = createFileRoute('/llms.txt')({
  server: {
    handlers: {
      GET: () => handleLlmsTxtRequest(env as unknown as DocketEnv),
    },
  },
});
