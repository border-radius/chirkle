import { expect, type Page } from "@playwright/test";
import { apiRoom, apiUser, messages, openRoom, test } from "./fixtures.ts";

// Voice messages (§48): recorded in a real browser's MediaRecorder. The microphone is a stand-in, a tone from Web
// Audio, so the run needs no device or permission prompt (and works the same in Firefox and WebKit on CI).

/**
 * Replace the microphone with a 440 Hz tone, then reload so the app starts with it. Playwright's Linux WebKit has no
 * MediaRecorder (and maybe no `navigator.mediaDevices`): there the paperclip must not offer Record audio, which is
 * checked, and the test stops. Returns whether the browser can record.
 */
async function fakeMicrophone(page: Page): Promise<boolean> {
  await page.context().addInitScript(() => {
    const getUserMedia = async () => {
      const ctx = new AudioContext();
      const tone = ctx.createOscillator();
      const out = ctx.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      return out.stream;
    };
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = getUserMedia;
    else Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  });
  await page.reload();
  await expect(page.locator(".kept:not([aria-hidden]) ol.messages")).toHaveAttribute("aria-busy", "false");
  if (await page.evaluate(() => typeof MediaRecorder === "function")) return true;
  await page.locator(".kept:not([aria-hidden]) form.composer summary.attach").click();
  await expect(page.getByRole("button", { name: /^Upload file/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Record audio/ })).toHaveCount(0);
  return false;
}

const NO_RECORDER = "this browser has no MediaRecorder (Playwright's Linux WebKit): Record audio is rightly not offered";

test("voice messages: record, pause, resume and send; others get a player named Voice message (§48)", async ({ browser }) => {
  const ada = await apiUser("Ada");
  const bob = await apiUser("Bob");
  const room = await apiRoom(ada);
  const a = await openRoom(browser, ada, room);
  const b = await openRoom(browser, bob, room);
  test.skip(!(await fakeMicrophone(a)), NO_RECORDER);

  await a.locator(".kept:not([aria-hidden]) form.composer textarea").fill("half a thought");
  await a.locator(".kept:not([aria-hidden]) form.composer summary.attach").click();
  await a.getByRole("button", { name: /^Record audio/ }).click();
  const dialog = a.getByRole("dialog", { name: "Voice message" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Ready to record")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Send voice message" })).toBeDisabled();

  await dialog.getByRole("button", { name: "Start recording" }).click();
  await expect(dialog.getByText("Recording", { exact: true })).toBeVisible();
  await expect(dialog.locator(".vr-now")).toHaveText("0:01", { timeout: 5000 });
  // The tone shows in the levels.
  await expect(dialog.locator(".vr-wave i.on").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Pause recording" }).click();
  await expect(dialog.getByText("Paused")).toBeVisible();
  const paused = await dialog.locator(".vr-now").textContent();
  await a.waitForTimeout(1200);
  await expect(dialog.locator(".vr-now")).toHaveText(paused ?? "");
  await dialog.getByRole("button", { name: "Resume recording" }).click();
  await expect(dialog.locator(".vr-now")).toHaveText("0:02", { timeout: 5000 });
  await dialog.getByRole("button", { name: "Send voice message" }).click();
  await expect(dialog).toBeHidden();

  // Its own message; the text typed stays in the composer.
  await expect(a.locator(".kept:not([aria-hidden]) form.composer textarea")).toHaveValue("half a thought");
  const theirs = messages(b)
    .filter({ has: b.locator(".voice-player") })
    .last();
  await expect(theirs.locator(".vp-name")).toHaveText("Voice message");
  await expect(theirs.getByRole("button", { name: "Play Voice message" })).toBeVisible();
  const download = theirs.getByRole("link", { name: "Download Voice message" });
  await expect(download).toHaveAttribute("download", /^Voice message\.(weba|ogg|m4a)$/);
  // The length is known before it is played (the WebM's Duration, written before upload).
  await expect
    .poll(() => theirs.locator("audio").evaluate((el: HTMLAudioElement) => el.duration), { timeout: 10_000 })
    .toBeGreaterThan(1.5);
  await expect(theirs.locator(".vp-time")).toHaveText(/^0:0[2-4]$/);
  await a.close();
  await b.close();
});

test("voice messages: Cancel and Escape send nothing (§48)", async ({ browser }) => {
  const ada = await apiUser("Ada");
  const room = await apiRoom(ada);
  const a = await openRoom(browser, ada, room);
  test.skip(!(await fakeMicrophone(a)), NO_RECORDER);
  const before = await messages(a).count();
  const dialog = a.getByRole("dialog", { name: "Voice message" });
  for (const how of ["Cancel", "Escape"]) {
    await a.locator(".kept:not([aria-hidden]) form.composer summary.attach").click();
    await a.getByRole("button", { name: /^Record audio/ }).click();
    await dialog.getByRole("button", { name: "Start recording" }).click();
    await expect(dialog.locator(".vr-now")).toHaveText("0:01", { timeout: 5000 });
    if (how === "Cancel") await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    else await a.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // The focus goes back to the message box.
    await expect(a.locator(".kept:not([aria-hidden]) form.composer textarea")).toBeFocused();
  }
  await a.waitForTimeout(500);
  expect(await messages(a).count()).toBe(before);
  await a.close();
});

test("voice messages: leaving the room with Back while recording closes the recorder and sends nothing (QA BUG-328)", async ({
  browser,
}) => {
  const ada = await apiUser("Ada");
  const here = await apiRoom(ada);
  const there = await apiRoom(ada);
  const a = await openRoom(browser, ada, there);
  test.skip(!(await fakeMicrophone(a)), NO_RECORDER);
  // In the app: Back then goes to the other room, which is kept, not loaded again.
  await a.locator(`a[href="/r/${here.id}"]`).click();
  await expect(a.locator(".kept:not([aria-hidden]) ol.messages")).toHaveAttribute("aria-busy", "false");
  await a.locator(".kept:not([aria-hidden]) form.composer summary.attach").click();
  await a.getByRole("button", { name: /^Record audio/ }).click();
  const dialog = a.getByRole("dialog", { name: "Voice message" });
  await dialog.getByRole("button", { name: "Start recording" }).click();
  await expect(dialog.locator(".vr-now")).toHaveText("0:01", { timeout: 5000 });
  await a.goBack();
  await expect(a).toHaveURL(new RegExp(`/r/${there.id}$`));
  // Before, the recorder stayed open (and recording) over the other room, and Send posted to the room left.
  await expect(dialog).toBeHidden();
  await a.waitForTimeout(500);
  const sent = await a.evaluate(
    async ([id, token]) =>
      (await (await fetch(`/api/chat/rooms/${id}/messages?kind=latest`, { headers: { Authorization: token } })).json()).length,
    [here.id, ada.token] as const,
  );
  expect(sent).toBe(0);
  await a.close();
});

test("voice messages: the recorder opens once the connection is back, after failing offline (QA BUG-327)", async ({ browser }) => {
  const ada = await apiUser("Ada");
  const room = await apiRoom(ada);
  const a = await openRoom(browser, ada, room);
  test.skip(!(await fakeMicrophone(a)), NO_RECORDER);
  const composer = a.locator(".kept:not([aria-hidden]) form.composer");
  await a.context().setOffline(true);
  await composer.locator("summary.attach").click();
  await a.getByRole("button", { name: /^Record audio/ }).click();
  await expect(composer.getByText("The recorder couldn't be opened.")).toBeVisible();
  await a.context().setOffline(false);
  // Before, the browser's failed import of the chunk stood until a reload: the same error, every time.
  await composer.locator("summary.attach").click();
  await a.getByRole("button", { name: /^Record audio/ }).click();
  await expect(a.getByRole("dialog", { name: "Voice message" })).toBeVisible();
  await expect(composer.getByText("The recorder couldn't be opened.")).toHaveCount(0);
  await a.close();
});
