import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleLlmsTxtRequest } from '../server/seo/discovery.ts';
import { readDocketEnv } from '../server/read-env.ts';

export const Route = createFileRoute('/llms.txt')({
  server: {
    handlers: {
      GET: () => handleLlmsTxtRequest(readDocketEnv(env)),
    },
  },
});
