import { formatCaseExportMarkdown } from '@judexlabs/docket-protocol';
import { ORPCError, createRouterClient } from '@orpc/server';
import { createDb } from '../db/index.ts';
import type { DocketEnv } from './env.ts';
import { dossierReadProcedures } from './orpc/dossier-read.ts';

const PUBLIC_EXPORT_CACHE_CONTROL = 'public, s-maxage=60, stale-while-revalidate=300';

const MAX_SLUG_LENGTH = 200;

async function loadPublicCaseExport(slug: string, env: DocketEnv) {
  const normalizedSlug = slug.trim();

  if (normalizedSlug.length === 0 || normalizedSlug.length > MAX_SLUG_LENGTH) {
    return null;
  }

  const client = createRouterClient(dossierReadProcedures, {
    context: {
      request: new Request('https://docket.internal/export'),
      env,
      db: createDb(env.DB),
      actor: null,
      hasCredentials: false,
    },
  });

  try {
    return await client.export({ slug: normalizedSlug });
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
      return null;
    }

    throw error;
  }
}

export async function handleCaseExportJson(slug: string, env: DocketEnv) {
  const exported = await loadPublicCaseExport(slug, env);

  if (!exported) {
    return new Response(JSON.stringify({ message: 'Case not found.' }), {
      status: 404,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  }

  return new Response(JSON.stringify(exported, null, 2), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': PUBLIC_EXPORT_CACHE_CONTROL,
    },
  });
}

export async function handleCaseExportMarkdown(slug: string, env: DocketEnv) {
  const exported = await loadPublicCaseExport(slug, env);

  if (!exported) {
    return new Response('Case not found.\n', {
      status: 404,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  }

  const markdown = formatCaseExportMarkdown(exported);

  return new Response(markdown, {
    status: 200,
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': PUBLIC_EXPORT_CACHE_CONTROL,
    },
  });
}
