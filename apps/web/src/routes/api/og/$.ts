import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { readDocketEnv } from '../../../server/read-env.ts';
import { handleOgImageRequest } from '../../../server/seo/og-image.ts';

export const Route = createFileRoute('/api/og/$')({
  server: {
    handlers: {
      GET: ({ params }) => handleOgImageRequest(params._splat ?? '', readDocketEnv(env)),
    },
  },
});
