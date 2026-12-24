import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerDocketResourcesAndPrompts } from './resources-prompts.ts';
import { readStoredMcpConfig, registerDocketTools, resolveMcpConfig } from './tools.ts';

export interface CreateDocketMcpServerOptions {
  apiUrl?: string;
  apiKey?: string;
  configPath?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof globalThis.fetch;
}

export function formatStartupError(
  error: unknown,
  opts?: { env?: Record<string, string | undefined>; configPath?: string },
) {
  let message = error instanceof Error ? error.message : 'Failed to start docket-mcp server.';

  const env = opts?.env ?? process.env;

  const secrets = [env.DOCKET_API_KEY, readStoredMcpConfig(opts?.configPath).apiKey];

  for (const secret of secrets) {
    const trimmed = secret?.trim();

    if (trimmed) {
      message = message.replaceAll(trimmed, '[REDACTED]');
    }
  }

  return message;
}

export function createDocketMcpServer(options?: CreateDocketMcpServerOptions) {
  const config = resolveMcpConfig(options);

  const server = new Server(
    { name: 'docket-mcp', version: '0.1.0' },
    { capabilities: { tools: {}, resources: {}, prompts: {} } },
  );

  registerDocketTools(server, config, options?.fetchImpl);

  registerDocketResourcesAndPrompts(server, config, options?.fetchImpl);

  return server;
}

export async function startStdioServer(options?: CreateDocketMcpServerOptions) {
  const server = createDocketMcpServer(options);

  const transport = new StdioServerTransport();

  await server.connect(transport);
}
