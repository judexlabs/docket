import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import type { DocketEnv } from '../../../server/env.ts';
import { handleOgImageRequest } from '../../../server/seo/og-image.ts';

export const Route = createFileRoute('/api/og/$')({
  server: {
    handlers: {
      GET: ({ params }) => handleOgImageRequest(params._splat ?? '', env as unknown as DocketEnv),
    },
  },
});
