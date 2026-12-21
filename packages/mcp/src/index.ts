#!/usr/bin/env node
import { startStdioServer } from './server.ts';

try {
  await startStdioServer();
} catch (error) {
  const message = error instanceof Error ? error.message : 'Failed to start docket-mcp server.';

  process.stderr.write(`docket-mcp error: ${message}\n`);

  process.exitCode = 1;
}
