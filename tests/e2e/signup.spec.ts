import { expect } from "@playwright/test";
import { releaseName } from "../support/names.ts";
import { apiOpenAir, atPath, composer, message, send, test, uniq } from "./fixtures.ts";
import { E2E_BASE } from "./paths.ts";

test("sign up, create a room, send the first message", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await apiOpenAir(); // the guest home and its app bar, not the login page it is without one
  await page.goto("/");
  await page.locator(".app-bar:visible, .side-foot").getByRole("link", { name: "Sign up" }).click();
  await expect(page).toHaveURL(atPath("/signup"));
  await expect(page.getByRole("heading", { name: /^Sign up for / })).toBeVisible();
  // Display names are unique (§22.1): free "Grace" from a retry or an earlier run, as apiUser() does for its names.
  await releaseName(E2E_BASE, "Grace");
  await page.getByLabel("Display name").fill("Grace");
  await page.getByLabel("Email").fill(`grace-${uniq()}@test.local`);
  await page.getByLabel("Password").fill("password-123");
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page).toHaveURL(atPath("/"));
  await expect(page.locator(".app-bar:visible, .side-foot")).toContainText("Grace");
  await expect(page.getByRole("navigation", { name: "Rooms" })).toBeVisible();
  // With no room open: the room list is a sidebar on the left, a greeting beside it.
  const welcome = page.getByRole("heading", { name: "Welcome, Grace!" });
  await expect(welcome).toBeVisible();
  const side = (await page.locator("aside.sidebar").boundingBox())!;
  const greet = (await welcome.boundingBox())!;
  expect(side.x).toBe(0);
  expect(greet.x).toBeGreaterThan(side.x + side.width);

  const name = `general-${uniq()}`;
  await page.getByRole("button", { name: "New room", exact: true }).click();
  await expect(page.getByLabel("Room name")).toBeFocused();
  await page.getByLabel("Room name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(atPath(/^\/r\/[a-z0-9]{15}$/));
  await expect(page.locator(".kept:not([aria-hidden]) header.room-header h1")).toHaveText(`#${name}`);
  await expect(page.locator("li.beginning")).toHaveAttribute("aria-label", `Beginning of #${name}`);
  await expect(page.locator("li.beginning .intro-title")).toHaveText(`Welcome to #${name}`);

  await send(page, "hello");
  const hello = message(page, "hello");
  await expect(hello).toBeVisible();
  await expect(hello).not.toHaveClass(/pending/);
  await expect(hello.locator(".author")).toHaveText("Grace");
  await expect(composer(page)).toHaveValue("");
  expect(errors).toEqual([]);
});
