import { expect } from "@playwright/test";
import { apiOpenAir, test } from "./fixtures.ts";

test("a new version (§27.4): a pill says so when index.html names another build, and Reload loads it", async ({ page }) => {
  await apiOpenAir(); // the guest home, not the login page it is without one
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  await expect(page.locator(".update-bar")).toHaveCount(0);

  // A deploy: the page the app checks now names another script. Navigations still get the real one.
  await page.route("/", async (route) => {
    if (route.request().isNavigationRequest()) return route.continue();
    const res = await route.fetch();
    const body = (await res.text()).replace(/\/assets\/app-[^"]+\.js/, "/assets/app-NEWBUILD.js");
    await route.fulfill({ response: res, body });
  });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  const bar = page.locator("#app > .update-bar");
  await expect(bar).toContainText("A new version of the app is out.");
  await expect(bar).toHaveAttribute("role", "status");
  await page.screenshot({ path: test.info().outputPath("update-bar.png") });
  await expect(bar.getByRole("button", { name: "Not now" })).toBeVisible();
  await bar.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByRole("heading", { name: "Welcome!" })).toBeVisible();
  await expect(page.locator(".update-bar")).toHaveCount(0);
});
