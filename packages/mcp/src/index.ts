#!/usr/bin/env node
import { formatStartupError, startStdioServer } from './server.ts';

try {
  await startStdioServer();
} catch (error) {
  process.stderr.write(`docket-mcp error: ${formatStartupError(error)}\n`);

  process.exitCode = 1;
}
