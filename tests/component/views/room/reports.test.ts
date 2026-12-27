// Reporting a message (§49): someone else's message has Report, which asks why; the moderators hear of it. Your own
// message has none.

import { describe, expect, it, vi } from "vitest";
import { newId } from "../../../../web/src/lib/id.ts";
import { signedUp } from "../../../support/api.ts";
import { button, key, me, mount, msgEl, newRoom, root, useRoomView } from "./harness.ts";

describe("reporting a message (§49)", () => {
  useRoomView();

  it("Report asks why, sends it and says so; Cancel and Escape take the question back", async () => {
    const other = await signedUp("Other");
    const room = await newRoom(other);
    const theirs = await other.api.send({ id: newId(), room: room.id, text: "buy followers" });
    const mine = await me.api.send({ id: newId(), room: room.id, text: "mine" });
    await mount(room);
    expect(button(msgEl(mine.id), "Report")).toBeNull();

    button(msgEl(theirs.id), "Report")!.click();
    expect(msgEl(theirs.id)!.querySelector(".report-why")!.textContent).toContain("Report this message to the moderators?");
    button(msgEl(theirs.id), "Cancel")!.click();
    expect(msgEl(theirs.id)!.querySelector(".report-why")).toBeNull();

    button(msgEl(theirs.id), "Report")!.click();
    key(button(msgEl(theirs.id), "Spam")!, "Escape");
    expect(msgEl(theirs.id)!.querySelector(".report-why")).toBeNull();

    const sent = vi.spyOn(me.api, "report");
    button(msgEl(theirs.id), "Report")!.click();
    button(msgEl(theirs.id), "Spam")!.click();
    expect(sent).toHaveBeenCalledWith(theirs.id, "spam");
    await vi.waitFor(() => expect(root.textContent).toContain("Reported. The moderators will take a look."));
    expect(msgEl(theirs.id)!.querySelector(".report-why")).toBeNull();
  });
});
