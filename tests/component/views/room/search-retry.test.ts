import { describe, expect, it, vi } from "vitest";
import type { Message } from "../../../../web/src/lib/types.ts";
import { createSearch } from "../../../../web/src/views/room/search.ts";

const message = (id: string, text: string) => ({ id, room: "r", author: "u", text, created: "2026-01-01 00:00:00.000Z" }) as Message;

describe("message search (§29)", () => {
  it("a new search that fails takes the last one's results away, and Enter tries it again (QA BUG-323)", async () => {
    const page = vi.fn(async (q: { q?: string }) => {
      if (q.q === "two" && page.mock.calls.length === 2) throw new Error("offline");
      return [message(q.q!, q.q!)];
    });
    const s = createSearch({
      room: "r",
      label: "#r",
      pageSize: 50,
      page,
      onPick: () => {},
      onClose: () => {},
      avatar: () => document.createElement("span"),
      when: () => "",
      signal: new AbortController().signal,
    } as unknown as Parameters<typeof createSearch>[0]);
    const input = s.el.querySelector("input")!;
    const enter = (text: string) => {
      input.value = text;
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    };
    enter("one");
    await vi.waitFor(() => expect(s.results.textContent).toContain("one"));
    enter("two");
    await vi.waitFor(() => expect(s.el.querySelector(".search-status")!.textContent).toMatch(/Couldn't search/));
    expect(s.results.hidden).toBe(true);
    enter("two");
    await vi.waitFor(() => expect(s.results.textContent).toContain("two"));
    expect(s.results.hidden).toBe(false);
  });
});
