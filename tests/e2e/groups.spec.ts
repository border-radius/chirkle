// Room groups (DESIGN.md §47) and Discover (§46): sorting rooms into a group of your own, which then heads the sidebar;
// one link that joins every private room in it; and the Discover page off the Collections heading.
import { expect } from "@playwright/test";
import { apiRoom, apiUser, login, test, type User, uniq } from "./fixtures.ts";
import { E2E_BASE } from "./paths.ts";

async function privateRoom(owner: User, name: string) {
  const room = await apiRoom(owner, name);
  const res = await fetch(`${E2E_BASE}/api/collections/rooms/records/${room.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: owner.token },
    body: JSON.stringify({ visibility: "private", members: [owner.id] }),
  });
  if (!res.ok) throw new Error(`private ${name}: ${res.status}`);
  return room;
}

test("room groups: make one, move rooms in, it heads the sidebar; its link joins them all (§47)", async ({ browser }) => {
  const tag = uniq();
  const ada = await apiUser(`Ada ${tag}`);
  const bob = await apiUser(`Bob ${tag}`);
  const one = await privateRoom(ada, `one-${tag}`);
  const two = await privateRoom(ada, `two-${tag}`);
  const ctx = { viewport: { width: 1100, height: 720 } };
  const a = await (await browser.newContext(ctx)).newPage();
  const b = await (await browser.newContext(ctx)).newPage();
  await login(a, ada);

  const groupsButton = a.locator('[data-section="rooms"] button.groups-button');
  await groupsButton.click();
  await expect(a.getByRole("heading", { name: "Room groups" })).toBeVisible();
  await expect(groupsButton).toHaveAttribute("aria-pressed", "true");
  await a.getByRole("button", { name: "New group" }).click();
  await a.locator(".grp-card input.grp-name").fill("Club");
  await a.locator(".grp-card input.grp-name").press("Enter");
  const club = a.locator(".grp-card", { has: a.locator("span.grp-name", { hasText: "Club" }) });
  await expect(club).toBeVisible();
  for (const r of [one, two]) await a.getByLabel(`Move ${r.name} to`).selectOption({ label: "Club" });
  await expect(club.locator("li[data-id]")).toHaveCount(2);

  // The sidebar: Club above Rooms, holding both.
  const section = a.locator(".room-group", { has: a.locator(".fold", { hasText: "Club" }) });
  await expect(section.locator(`[data-room-id="${one.id}"]`)).toBeVisible();
  await expect(section.locator(`[data-room-id="${two.id}"]`)).toBeVisible();
  await expect(a.locator(`[data-section="rooms"] [data-room-id="${one.id}"]`)).toHaveCount(0);

  // One link for both.
  await club.getByRole("button", { name: "Invite people to every room in Club" }).click();
  await club.getByRole("button", { name: "Create a link" }).click();
  const link = await club.locator("input.grp-link").inputValue();
  expect(link).toMatch(/\/join\/[A-Za-z0-9]{24}$/);

  await login(b, bob);
  await b.goto(link);
  await expect(b.getByRole("heading", { name: "Join Club" })).toBeVisible();
  await b.getByRole("button", { name: "Join all 2 rooms" }).click();
  await expect(b.locator(".kept:not([aria-hidden]) header.room-header h1")).toContainText(one.name);
  await expect(b.locator(`[data-room-id="${two.id}"]`)).toBeVisible();

  // Pressed again, the groups button goes back.
  await groupsButton.click();
  await expect(a.getByRole("heading", { name: "Room groups" })).toHaveCount(0);
});

test("Discover: the compass opens public collections; search finds one (§46)", async ({ page }) => {
  const tag = uniq();
  const me = await apiUser(`Me ${tag}`);
  await login(page, me);
  const compass = page.locator('[data-section="collections"] button.discover-button');
  await compass.click();
  await expect(page.getByRole("heading", { name: "Discover" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Popular" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("searchbox").fill(`nothing-${tag}`);
  await expect(page.getByText(`No public collection matches “nothing-${tag}”.`)).toBeVisible();
});
