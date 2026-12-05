import { AsyncLocalStorage } from 'node:async_hooks';

export const workspaceContext = new AsyncLocalStorage<string | undefined>();

export function getActiveWorkspaceId(): string | undefined {
  return workspaceContext.getStore();
}
