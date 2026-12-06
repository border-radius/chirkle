import { inject } from "vitest";

export interface TestServer {
  url: string;
  dataDir: string;
  publicDir: string;
}

/**
 * This worker's own PocketBase, started by tests/support/global-setup.ts. Never another worker's: two files running
 * at once against one server see each other's rate limits and site settings.
 */
export function testServer(): TestServer {
  const servers = inject("pbServers");
  const id = Number(process.env.VITEST_POOL_ID) || 1;
  const server = servers[id - 1];
  if (!server) throw new Error(`worker ${id} has no server of its own: global-setup started ${servers.length}`);
  return server;
}
