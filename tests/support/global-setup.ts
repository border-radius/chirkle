import { availableParallelism } from "node:os";
import type { TestProject } from "vitest/node";
import { disableRateLimits, startPocketBase } from "./pocketbase.ts";
import type { TestServer } from "./server.ts";

declare module "vitest" {
  export interface ProvidedContext {
    /** One server per worker, picked by tests/support/server.ts. */
    pbServers: TestServer[];
    /** Rate limit settings exactly as the migrations left them, before the harness disabled them. */
    bootRateLimits: { enabled: boolean; rules: { label: string; audience: string; duration: number; maxRequests: number }[] };
  }
}

// One throwaway PocketBase per worker (VITEST_POOL_ID 1..maxWorkers), so test files can run in parallel without
// seeing each other's rate limits, settings or realtime events. Files in one worker still run one after another.
export default async function setup(project: TestProject) {
  // maxWorkers is left unset on CI (vitest.config.ts): Vitest then runs up to a worker per core but one (in watch
  // mode half), so one server per core is always enough.
  const count = Math.max(1, Number(project.config.maxWorkers) || Number(project.globalConfig.maxWorkers) || availableParallelism());
  const verbose = process.env.PB_VERBOSE === "1";
  const started = await Promise.allSettled(Array.from({ length: count }, () => startPocketBase({ verbose, fixtureRoute: true })));
  const servers = started.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  const stopAll = () => Promise.all(servers.map((pb) => pb.stop()));
  const failed = started.find((s) => s.status === "rejected");
  if (failed) {
    await stopAll();
    throw failed.reason;
  }

  // Record the migrated settings, then disable limits; http.test.ts re-enables them for its own test.
  const limits = await Promise.all(servers.map((pb) => disableRateLimits(pb.url)));

  project.provide(
    "pbServers",
    servers.map(({ url, dataDir, publicDir }) => ({ url, dataDir, publicDir })),
  );
  project.provide("bootRateLimits", limits[0]!);
  return stopAll;
}
