import { inject } from "vitest";

export interface TestServer {
  url: string;
  dataDir: string;
  publicDir: string;
}

/** This worker's own PocketBase, started by tests/support/global-setup.ts. */
export function testServer(): TestServer {
  const servers = inject("pbServers");
  const id = Number(process.env.VITEST_POOL_ID) || 1;
  return servers[(id - 1) % servers.length]!;
}
