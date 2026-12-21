import { AsyncLocalStorage } from 'node:async_hooks';
import type { ExecutionContext } from '@cloudflare/workers-types';

const executionContextStorage = new AsyncLocalStorage<ExecutionContext>();

export function runWithExecutionContext<T>(ctx: ExecutionContext, fn: () => T) {
  return executionContextStorage.run(ctx, fn);
}

export function getExecutionContext() {
  return executionContextStorage.getStore();
}
