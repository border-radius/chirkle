import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { apiRoom, apiSend, apiUser, message, openRoom, seed, test } from "./fixtures.ts";
import { E2E_BASE } from "./paths.ts";

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
}

test("pinned messages (§45): pin from the toolbar, the bar walks them, others see it live, unpin", async ({ browser }) => {
  const ada = await apiUser("Ada");
  const bob = await apiUser("Bob");
  const room = await apiRoom(ada);
  await apiSend(ada, room, "house rules: be kind");
  await apiSend(bob, room, "lunch at noon?");
  const a = await openRoom(browser, ada, room);
  const b = await openRoom(browser, bob, room);
  const barA = a.getByRole("region", { name: "Pinned messages" });
  const barB = b.getByRole("region", { name: "Pinned messages" });
  await expect(barA).toBeHidden();

  // Bob, who didn't make the room, has no Pin.
  await message(b, "lunch at noon?").hover();
  await expect(message(b, "lunch at noon?").getByRole("button", { name: "Pin" })).toHaveCount(0);

  // Ada pins the rules, then Bob's message: the newest pin is the one shown.
  await message(a, "house rules").hover();
  await message(a, "house rules").getByRole("button", { name: "Pin" }).click();
  await expect(barA).toContainText("house rules: be kind");
  await expect(barB).toContainText("house rules: be kind");
  await message(a, "lunch at noon?").hover();
  await message(a, "lunch at noon?").getByRole("button", { name: "Pin" }).click();
  await expect(barA).toContainText("Pinned message 1 of 2");
  await expect(barA).toContainText("lunch at noon?");
  await expect(barB).toContainText("of 2");

  // Clicking walks on to the older one; the list shows both.
  await barA.locator(".pin-main").click();
  await expect(barA).toContainText("Pinned message 2 of 2");
  await expect(barA).toContainText("house rules");
  await barA.getByRole("button", { name: "All pinned messages" }).click();
  // The list is a card under the header pill, not in the bar: the chevron says which (aria-controls).
  const listA = a.locator(`#${await barA.getByRole("button", { name: "All pinned messages" }).getAttribute("aria-controls")}`);
  await expect(listA.getByRole("button")).toHaveCount(2);
  await a.keyboard.press("Escape");

  // Unpin with ×: one left, for Bob too; Bob sees no ×.
  await expect(barB.getByRole("button", { name: "Unpin" })).toBeHidden();
  await barA.getByRole("button", { name: "Unpin" }).click();
  await expect(barA).toContainText("Pinned message");
  await expect(barA).not.toContainText("of 2");
  await expect(barB).not.toContainText("of 2");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`pinned messages (§45), ${colorScheme}: the bar goes to a pin far back, and is accessible`, async ({ browser }) => {
    const ada = await apiUser("Ada");
    const room = await apiRoom(ada);
    seed(room, ada, 200);
    const filter = encodeURIComponent(`room="${room.id}" && text="history 1"`);
    const res = await fetch(`${E2E_BASE}/api/collections/messages/records?filter=${filter}&fields=id`, {
      headers: { authorization: ada.token },
    });
    const [first] = ((await res.json()) as { items: { id: string }[] }).items;
    const pinned = await fetch(`${E2E_BASE}/api/chat/pins`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: ada.token },
      body: JSON.stringify({ message: first!.id, pin: true }),
    });
    expect(pinned.status).toBe(200);

    const a = await openRoom(browser, ada, room);
    await a.emulateMedia({ colorScheme });
    const bar = a.getByRole("region", { name: "Pinned messages" });
    await expect(bar).toContainText("history 1");
    await expect(message(a, /^history 1$/)).toHaveCount(0);
    await expect(a.locator("li.new-line")).toHaveCount(0, { timeout: 10_000 });
    expect(await seriousViolations(a)).toEqual([]);

    await bar.locator(".pin-main").click();
    await expect(message(a, /^history 1$/)).toBeVisible();
    await expect(message(a, /^history 1$/)).toHaveClass(/pinned/);
    // Not hidden under the frosted header and bar.
    const msgTop = (await message(a, /^history 1$/).boundingBox())!.y;
    const barBottom = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(msgTop).toBeGreaterThanOrEqual(barBottom - 1);
  });
}
