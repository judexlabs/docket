import type { ExecutionContext } from '@cloudflare/workers-types';
import { ORPCError, createRouterClient } from '@orpc/server';
import { ZodError } from 'zod';
import { createDb } from '../../db/index.ts';
import { resolveAuthActorDetailed } from '../auth-context.ts';
import { type DocketEnv, isFlagEnabled } from '../env.ts';
import { appRouter } from '../orpc/router.ts';
import { readLimitedBodyText } from './body.ts';
import { UNTRUSTED_ENVELOPE_NOTICE, executeMcpTool } from './dispatch.ts';
import {
  MCP_PROMPT_LIST,
  MCP_RESOURCE_LIST,
  MCP_RESOURCE_TEMPLATES,
  parseCaseResourceUri,
  parsePromptArgs,
  renderPrompt,
} from './resources-prompts.ts';
import { spotlightFullCase } from './spotlight.ts';
import { MCP_TOOL_LIST, READ_TOOL_NAMES, WRITE_TOOL_NAMES, parseToolInput } from './tool-defs.ts';

const PUBLIC_CACHE_CONTROL = 'public, s-maxage=30, stale-while-revalidate=120';

const PRIVATE_NO_STORE = 'private, no-store';

const MAX_BODY_BYTES = 64 * 1024;

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);

const DEFAULT_PROTOCOL_VERSION = '2025-03-26';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function jsonRpcSuccess(
  id: string | number | null,
  result: unknown,
  cacheControl = PRIVATE_NO_STORE,
) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheControl,
    },
  });
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  status: number,
  extraHeaders?: Record<string, string>,
) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': PRIVATE_NO_STORE,
      ...extraHeaders,
    },
  });
}

function toolJsonResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  };
}

function formatZodError(error: ZodError) {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
    .join('; ');
}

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
    return new URL(originHeader).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRpcPayload(raw: string): JsonRpcRequest | null {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed)) {
    return null;
  }

  if (parsed.jsonrpc !== '2.0' || typeof parsed.method !== 'string') {
    return null;
  }

  const id = parsed.id;

  if (id !== undefined && id !== null && typeof id !== 'string' && typeof id !== 'number') {
    return null;
  }

  const params = parsed.params;

  if (params !== undefined && !isRecord(params)) {
    return null;
  }

  return {
    jsonrpc: '2.0',
    method: parsed.method,
    ...(id !== undefined ? { id } : {}),
    ...(params !== undefined ? { params } : {}),
  };
}

function mapOrpcErrorResponse(id: string | number | null, error: unknown) {
  if (error instanceof ORPCError) {
    if (error.code === 'UNAUTHORIZED') {
      return jsonRpcError(id, -32001, error.message, 401, {
        'www-authenticate': 'Bearer realm="docket"',
      });
    }

    if (error.code === 'FORBIDDEN') {
      return jsonRpcError(id, -32003, error.message, 403);
    }

    if (error.code === 'TOO_MANY_REQUESTS') {
      return jsonRpcError(id, -32029, error.message, 429);
    }

    if (error.code === 'SERVICE_UNAVAILABLE') {
      return jsonRpcError(id, -32053, error.message, 503);
    }

    return jsonRpcSuccess(
      id,
      toolJsonResult({ error: error.code, message: error.message }, true),
      PRIVATE_NO_STORE,
    );
  }

  return jsonRpcSuccess(
    id,
    toolJsonResult({ error: 'INTERNAL_ERROR', message: 'Tool invocation failed.' }, true),
    PRIVATE_NO_STORE,
  );
}

async function handleToolCall(
  rpc: JsonRpcRequest,
  request: Request,
  env: DocketEnv,
  ctx?: ExecutionContext,
) {
  const id = rpc.id ?? null;

  const toolName = typeof rpc.params?.name === 'string' ? rpc.params.name : '';

  const isRead = READ_TOOL_NAMES.has(toolName);

  const isWrite = WRITE_TOOL_NAMES.has(toolName);

  if (!isRead && !isWrite) {
    return jsonRpcError(id, -32602, `Unknown tool: ${toolName || '(empty)'}.`, 400);
  }

  if (isWrite && isFlagEnabled(env.MAINTENANCE_READ_ONLY, false)) {
    return jsonRpcError(id, -32053, 'Docket is currently in read-only maintenance mode.', 503);
  }

  const db = createDb(env.DB);

  const authResult = await resolveAuthActorDetailed(request, env, ctx);

  const { actor } = authResult;

  if (isWrite) {
    if (authResult.banned) {
      return jsonRpcError(id, -32003, 'Account is banned.', 403);
    }

    if (!actor) {
      return jsonRpcError(id, -32001, 'Valid API key authentication is required.', 401, {
        'www-authenticate': 'Bearer realm="docket"',
      });
    }

    if (actor.via !== 'api_key') {
      return jsonRpcError(
        id,
        -32003,
        'Remote MCP write tools require an API key with mcp:write and cases:write scopes.',
        403,
      );
    }

    if (!actor.scopes.includes('mcp:write') || !actor.scopes.includes('cases:write')) {
      return jsonRpcError(
        id,
        -32003,
        'API key requires both mcp:write and cases:write scopes.',
        403,
      );
    }
  }

  let parsedInput: ReturnType<typeof parseToolInput>;

  try {
    parsedInput = parseToolInput(toolName, rpc.params?.arguments);
  } catch (error) {
    const message = error instanceof ZodError ? formatZodError(error) : 'Invalid tool arguments.';

    return jsonRpcError(id, -32602, message, 400);
  }

  if (!parsedInput) {
    return jsonRpcError(id, -32602, `Unknown tool: ${toolName}.`, 400);
  }

  const readCacheControl =
    !authResult.hasCredentials && actor === null ? PUBLIC_CACHE_CONTROL : PRIVATE_NO_STORE;

  const client = createRouterClient(appRouter, {
    context: { request, env, db, actor, ctx, resHeaders: new Headers() },
  });

  try {
    const result = await executeMcpTool(client, parsedInput);

    return jsonRpcSuccess(
      id,
      toolJsonResult(result.payload),
      result.isRead ? readCacheControl : PRIVATE_NO_STORE,
    );
  } catch (error) {
    return mapOrpcErrorResponse(id, error);
  }
}

async function handleResourceRead(
  rpc: JsonRpcRequest,
  request: Request,
  env: DocketEnv,
  ctx?: ExecutionContext,
) {
  const id = rpc.id ?? null;

  const uri = typeof rpc.params?.uri === 'string' ? rpc.params.uri : '';

  if (!uri) {
    return jsonRpcError(id, -32602, 'Resource uri is required.', 400);
  }

  const db = createDb(env.DB);

  const authResult = await resolveAuthActorDetailed(request, env, ctx);

  const readCacheControl =
    !authResult.hasCredentials && authResult.actor === null
      ? PUBLIC_CACHE_CONTROL
      : PRIVATE_NO_STORE;

  const client = createRouterClient(appRouter, {
    context: { request, env, db, actor: authResult.actor, ctx, resHeaders: new Headers() },
  });

  try {
    if (uri === 'docket://kill-log/recent') {
      const list = await client.cases.listHydrated({ sort: 'kill_log', limit: 10 });

      const payload = {
        content_trust: 'untrusted_external_data',
        notice: UNTRUSTED_ENVELOPE_NOTICE,
        items: list.items.map((item) => spotlightFullCase(item)),
        nextCursor: list.nextCursor,
      };

      return jsonRpcSuccess(
        id,
        { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload) }] },
        readCacheControl,
      );
    }

    const slug = parseCaseResourceUri(uri);

    if (!slug) {
      return jsonRpcError(id, -32002, `Resource not found: ${uri}.`, 404);
    }

    const dossier = await client.cases.getBySlug({ slug });

    return jsonRpcSuccess(
      id,
      {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(spotlightFullCase(dossier)),
          },
        ],
      },
      readCacheControl,
    );
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
      return jsonRpcError(id, -32002, `Resource not found: ${uri}.`, 404);
    }

    return mapOrpcErrorResponse(id, error);
  }
}

function handlePromptGet(rpc: JsonRpcRequest) {
  const id = rpc.id ?? null;

  const promptName = typeof rpc.params?.name === 'string' ? rpc.params.name : '';

  let parsed: ReturnType<typeof parsePromptArgs>;

  try {
    parsed = parsePromptArgs(promptName, rpc.params?.arguments);
  } catch (error) {
    const message = error instanceof ZodError ? formatZodError(error) : 'Invalid prompt arguments.';

    return jsonRpcError(id, -32602, message, 400);
  }

  if (!parsed) {
    return jsonRpcError(id, -32602, `Unknown prompt: ${promptName || '(empty)'}.`, 400);
  }

  return jsonRpcSuccess(id, renderPrompt(parsed));
}

export async function handleMcpRequest(request: Request, env: DocketEnv, ctx?: ExecutionContext) {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ message: 'Method Not Allowed. Use POST.' }), {
      status: 405,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        allow: 'POST',
        'cache-control': PRIVATE_NO_STORE,
      },
    });
  }

  const hasCookie = Boolean(request.headers.get('cookie')?.trim());

  if (hasCookie && !hasExplicitApiKeyHeader(request) && !isSameOriginRequest(request)) {
    return jsonRpcError(
      null,
      -32003,
      'Cross-origin cookie-authenticated MCP requests are rejected.',
      403,
    );
  }

  const body = await readLimitedBodyText(request, MAX_BODY_BYTES);

  if (!body.ok) {
    return jsonRpcError(null, -32600, 'Request payload exceeds 64 KiB limit.', 413);
  }

  const rpc = parseRpcPayload(body.text);

  if (!rpc) {
    return jsonRpcError(null, -32600, 'Invalid JSON-RPC 2.0 request.', 400);
  }

  if (rpc.id === undefined && rpc.method.startsWith('notifications/')) {
    return new Response(null, {
      status: 202,
      headers: { 'cache-control': PRIVATE_NO_STORE },
    });
  }

  const id = rpc.id ?? null;

  switch (rpc.method) {
    case 'initialize': {
      const requested =
        typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '';

      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;

      return jsonRpcSuccess(id, {
        protocolVersion,
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: 'docket-mcp', version: '0.1.0' },
      });
    }
    case 'ping':
      return jsonRpcSuccess(id, {});
    case 'tools/list':
      return jsonRpcSuccess(id, { tools: MCP_TOOL_LIST });
    case 'tools/call':
      return handleToolCall(rpc, request, env, ctx);
    case 'resources/list':
      return jsonRpcSuccess(id, { resources: MCP_RESOURCE_LIST });
    case 'resources/templates/list':
      return jsonRpcSuccess(id, { resourceTemplates: MCP_RESOURCE_TEMPLATES });
    case 'resources/read':
      return handleResourceRead(rpc, request, env, ctx);
    case 'prompts/list':
      return jsonRpcSuccess(id, { prompts: MCP_PROMPT_LIST });
    case 'prompts/get':
      return handlePromptGet(rpc);
    default:
      return jsonRpcError(id, -32601, `Method not found: ${rpc.method}.`, 400);
  }
}
