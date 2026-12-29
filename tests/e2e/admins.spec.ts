// Admins (DESIGN.md §50) in a real browser: their saved messages' menu links to the site settings and the statistics;
// renaming the site shows at once in the sidebar, and after a reload; a moderator has neither.

import { expect } from "@playwright/test";
import { SUPERUSER } from "../support/pocketbase.ts";
import { apiUser, login, test } from "./fixtures.ts";
import { E2E_BASE } from "./paths.ts";

async function flag(id: string, body: Record<string, boolean>) {
  const auth = await fetch(`${E2E_BASE}/api/collections/_superusers/auth-with-password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity: SUPERUSER.email, password: SUPERUSER.password }),
  });
  const { token } = (await auth.json()) as { token: string };
  const res = await fetch(`${E2E_BASE}/api/collections/users/records/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", Authorization: token },
    body: JSON.stringify(body),
  });
  expect(res.ok).toBe(true);
}

const openMenu = async (page: import("@playwright/test").Page) => {
  await page.locator("a.me-link:visible").click();
  await page.waitForURL(/\/r\//);
  await page.locator(".kept:not([aria-hidden]) header.room-header details.menu > summary").click();
};

test("an admin opens the site settings and the statistics from their saved messages", async ({ page }) => {
  const ada = await apiUser("Ada");
  await flag(ada.id, { admin: true });
  await login(page, ada);
  await openMenu(page);
  await page.getByRole("button", { name: "Site settings" }).click();
  await expect(page.getByRole("heading", { name: "Site settings" })).toBeVisible();
  const name = page.getByLabel("Site name");
  try {
    await name.fill("Acme chat");
    await name.press("Enter");
    await expect(page.getByRole("complementary").getByRole("link", { name: "Acme chat" })).toBeVisible();
    await page.reload();
    await expect(name).toHaveValue("Acme chat");
  } finally {
    await name.fill("Chirkle");
    await name.press("Enter");
    await expect(page.getByText("Saved.")).toBeVisible();
  }
  await openMenu(page);
  await page.getByRole("button", { name: "Usage statistics" }).click();
  await page.waitForURL(/\/stats$/);
  await expect(page.getByRole("heading", { name: "Now" })).toBeVisible();
});

test("a moderator gets neither", async ({ page }) => {
  const mod = await apiUser("Mod");
  await flag(mod.id, { moderator: true });
  await login(page, mod);
  await openMenu(page);
  await expect(page.getByRole("button", { name: "Profile settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Site settings" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Usage statistics" })).toHaveCount(0);
  await page.goto("/site");
  await expect(page.getByRole("alert")).toHaveText("Only this site's admins can change its settings.");
  await page.goto("/stats");
  await expect(page.getByText("Page not found")).toBeVisible();
});
