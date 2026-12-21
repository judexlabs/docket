import type { ExecutionContext } from '@cloudflare/workers-types';
import { RPCHandler } from '@orpc/server/fetch';
import { ResponseHeadersPlugin } from '@orpc/server/plugins';
import { createDb } from '../../db/index.ts';
import { resolveAuthActorDetailed } from '../auth-context.ts';
import type { DocketEnv } from '../env.ts';
import { appRouter } from './router.ts';

const rpcHandler = new RPCHandler(appRouter, {
  plugins: [new ResponseHeadersPlugin()],
});

function hasExplicitApiKeyHeader(request: Request) {
  if (request.headers.get('x-api-key') !== null) {
    return true;
  }

  const authHeader = request.headers.get('authorization')?.trim() ?? '';

  return /^Bearer\s+dk_\S+$/i.test(authHeader);
}

function isSameOriginRequest(request: Request) {
  const originHeader = request.headers.get('origin')?.trim();

  if (!originHeader) {
    return false;
  }

  try {
    const origin = new URL(originHeader).origin;

    const requestOrigin = new URL(request.url).origin;

    return origin === requestOrigin;
  } catch {
    return false;
  }
}

export async function handleRpcRequest(request: Request, env: DocketEnv, ctx?: ExecutionContext) {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ message: 'Method Not Allowed. Use POST.' }), {
      status: 405,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        allow: 'POST',
      },
    });
  }

  const hasCookie = Boolean(request.headers.get('cookie')?.trim());

  if (hasCookie && !hasExplicitApiKeyHeader(request) && !isSameOriginRequest(request)) {
    return Response.json(
      { message: 'Cross-origin cookie-authenticated RPC requests are rejected.' },
      { status: 403 },
    );
  }

  const authResult = await resolveAuthActorDetailed(request, env, ctx);

  const db = createDb(env.DB);

  const handled = await rpcHandler.handle(request, {
    prefix: '/api/rpc',
    context: {
      request,
      env,
      db,
      actor: authResult.actor,
      hasCredentials: authResult.hasCredentials,
      banned: authResult.banned,
      ctx,
    },
  });

  if (handled.matched) {
    return handled.response;
  }

  return new Response('Not Found', { status: 404 });
}
