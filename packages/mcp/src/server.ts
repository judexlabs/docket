import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerDocketTools, resolveMcpConfig } from './tools.ts';

export interface CreateDocketMcpServerOptions {
  apiUrl?: string;
  apiKey?: string;
  configPath?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof globalThis.fetch;
}

export function createDocketMcpServer(options?: CreateDocketMcpServerOptions) {
  const config = resolveMcpConfig(options);

  const server = new Server(
    { name: 'docket-mcp', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  registerDocketTools(server, config, options?.fetchImpl);

  return server;
}

export async function startStdioServer(options?: CreateDocketMcpServerOptions) {
  const server = createDocketMcpServer(options);

  const transport = new StdioServerTransport();

  await server.connect(transport);
}
