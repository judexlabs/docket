import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { RouterClient } from '@orpc/server';
import type { AppRouter } from '../server/orpc/router.ts';

export interface CreateDocketRpcClientOptions {
  baseUrl?: string;
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  fetch?: typeof globalThis.fetch;
}

export function createDocketRpcClient(options: CreateDocketRpcClientOptions = {}) {
  const trimmedBase = options.baseUrl?.trim().replace(/\/+$/, '') ?? '';

  const link = new RPCLink({
    url: () => {
      const origin = trimmedBase || globalThis.location?.origin;

      if (!origin) {
        throw new Error('Docket RPC base URL is required outside a browser origin.');
      }

      return `${origin}/api/rpc`;
    },
    headers: options.headers
      ? async () => {
          const resolved =
            typeof options.headers === 'function' ? await options.headers() : options.headers;

          return new Headers(resolved);
        }
      : undefined,
    fetch: options.fetch,
  });

  return createORPCClient<RouterClient<AppRouter>>(link);
}
