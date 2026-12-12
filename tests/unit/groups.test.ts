// The groups service (web/src/groups.ts, DESIGN.md §47): saves and live changes, with a fake API.

import { describe, expect, it } from "vitest";
import type { Api } from "../../web/src/api.ts";
import { createGroups } from "../../web/src/groups.ts";
import type { RoomGroup } from "../../web/src/lib/types.ts";
import { type AppState, createStore, initialState } from "../../web/src/store.ts";

function fakeApi() {
  let live: ((groups: RoomGroup[]) => void) | null = null;
  const pending: { resolve: (g: RoomGroup[]) => void }[] = [];
  const api = {
    roomGroups: async () => [] as RoomGroup[],
    saveRoomGroups: (groups: RoomGroup[]) => new Promise<RoomGroup[]>((resolve) => pending.push({ resolve: () => resolve(groups) })),
    subscribeRoomGroups: (fn: (groups: RoomGroup[]) => void) => {
      live = fn;
      return Promise.resolve(() => {});
    },
    onConnect: () => () => {},
  };
  return { api: api as unknown as Api, pending, push: (g: RoomGroup[]) => live?.(g) };
}

const group = (name: string): RoomGroup => ({ id: name, name, rooms: [], folded: false });

describe("groups service", () => {
  it("hears live changes after a save from before a stop and start finishes (QA BUG-306)", async () => {
    const { api, pending, push } = fakeApi();
    const store = createStore<AppState>(initialState());
    const groups = createGroups({ api, store });
    groups.start();
    const out = groups.save([group("a")]);
    await new Promise((r) => setTimeout(r));
    // Logged out and in while the save is out.
    groups.stop();
    groups.start();
    pending[0]!.resolve([]);
    await out;
    push([group("from another tab")]);
    expect(store.get().groups.map((g) => g.name)).toEqual(["from another tab"]);
    groups.stop();
  });
});
