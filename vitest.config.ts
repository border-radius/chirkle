import { defineConfig } from "vitest/config";
import { LOCAL, localWorkers } from "./tests/support/low-priority.ts";

// unit: no server. component (the client against the server, in happy-dom) and integration (the server's API and hooks)
// run against real, throwaway PocketBases (temp data dirs), one per worker, started by tests/support/global-setup.ts.
const globalSetup = ["tests/support/global-setup.ts"];
// What the build defines (scripts/lib/build-utils.mjs).
const define = {
  VIEWER_CSS: JSON.stringify("/assets/viewer.css"),
  MEDIA_CSS: JSON.stringify("/assets/media.css"),
  COLLECTIONS_CSS: JSON.stringify("/assets/collections.css"),
  ACCESS_CSS: JSON.stringify("/assets/access.css"),
  EMOJI_CSS: JSON.stringify("/assets/emoji.css"),
  INBOX_CSS: JSON.stringify("/assets/inbox.css"),
  ACCOUNT_CSS: JSON.stringify("/assets/account.css"),
  FORMS_CSS: JSON.stringify("/assets/sidebar-forms.css"),
  PINS_CSS: JSON.stringify("/assets/pins.css"),
  SEARCH_CSS: JSON.stringify("/assets/search.css"),
  SELECTION_CSS: JSON.stringify("/assets/selection.css"),
  DISCOVER_CSS: JSON.stringify("/assets/discover.css"),
  VOICE_CSS: JSON.stringify("/assets/voice.css"),
};

export default defineConfig({
  test: {
    // Locally half the cores, at low priority (tests/support/low-priority.ts); CI keeps Vitest's default.
    ...(LOCAL ? { maxWorkers: localWorkers(0.5) } : {}),
    coverage: {
      provider: "v8",
      include: ["web/src/**/*.ts"],
      reporter: ["text-summary", "text"],
    },
    projects: [
      {
        define,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "happy-dom",
          env: { TZ: "UTC" },
        },
      },
      {
        define,
        test: {
          name: "component",
          include: ["tests/component/**/*.test.ts"],
          environment: "happy-dom",
          globalSetup,
          // Node's built-in EventSource doesn't work under happy-dom; install a fetch-based one for the SDK.
          setupFiles: ["tests/support/eventsource.ts", "tests/support/cleanup.ts"],
          // Deterministic time formatting.
          env: { TZ: "UTC" },
          testTimeout: 15_000,
        },
      },
      {
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          globalSetup,
          // Each answer of an /api/chat/* route checked against shared/schema/answers.json (docs/REFACTOR.md item 54).
          setupFiles: ["tests/support/answers-setup.ts"],
          // Files run in parallel, each worker against its own server (tests/support/global-setup.ts), so rate-limit and
          // realtime tests don't interfere with each other.
          // Node 22 ships EventSource behind a flag; the PocketBase SDK needs it for realtime.
          execArgv: ["--experimental-eventsource", "--no-warnings=ExperimentalWarning"],
          testTimeout: 15_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
