// The voice recorder (§48) from the composer: Record audio in the paperclip's menu, the dialog's Start, Pause, Resume,
// Send and Cancel, with a stand-in microphone and MediaRecorder (happy-dom has neither).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalFile } from "../../../../web/src/lib/types.ts";
import { type Composer, createComposer } from "../../../../web/src/views/room/composer.ts";

class FakeRecorder extends EventTarget {
  static last: FakeRecorder | null = null;
  static isTypeSupported = (t: string) => t.startsWith("audio/webm");
  state: "inactive" | "recording" | "paused" = "inactive";
  mimeType: string;
  constructor(_stream: unknown, opts?: { mimeType?: string }) {
    super();
    this.mimeType = opts?.mimeType ?? "audio/webm";
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    const data = Object.assign(new Event("dataavailable"), { data: new Blob([new Uint8Array([1, 2, 3])]) });
    this.dispatchEvent(data);
    this.dispatchEvent(new Event("stop"));
  }
}

describe("voice messages (§48)", () => {
  let ac: AbortController;
  let composer: Composer;
  let sent: [string, LocalFile[]][];
  let accept: boolean;
  let tracks: { stop: ReturnType<typeof vi.fn>; addEventListener: () => void }[];
  let getUserMedia: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    // The recorder links voice.css: there is no server to load it from, so it "loads" at once.
    vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
      for (const n of nodes) if (n instanceof HTMLLinkElement) queueMicrotask(() => n.dispatchEvent(new Event("load")));
    });
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    vi.stubGlobal("AudioContext", undefined); // no levels: the recording still works
    tracks = [];
    getUserMedia = vi.fn(async () => {
      const track = { stop: vi.fn(), addEventListener: () => {} };
      tracks.push(track);
      return { getTracks: () => [track] };
    });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    // happy-dom's <dialog> has no showModal everywhere; open it as the browser would.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    ac = new AbortController();
    sent = [];
    accept = true;
    composer = createComposer({
      id: "c",
      onSend: (text, files) => {
        if (accept) sent.push([text, files]);
        return accept;
      },
      onEditLast: () => false,
      onCancelReply: () => {},
      onEmoji: () => {},
      signal: ac.signal,
    });
    document.body.append(composer.el);
    composer.setText("a draft");
  });
  afterEach(() => {
    ac.abort();
    composer.el.remove();
    for (const d of document.querySelectorAll("dialog")) d.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  const dialog = () => document.querySelector<HTMLDialogElement>("dialog.voice-rec");
  const q = <T extends HTMLElement>(s: string) => dialog()!.querySelector<T>(s)!;
  const flush = () => vi.waitFor(() => {}).then(() => new Promise((r) => setTimeout(r, 0)));
  async function open() {
    const item = [...composer.el.querySelectorAll<HTMLButtonElement>(".menu-items button")].find((b) =>
      b.textContent?.includes("Record audio"),
    );
    expect(item, "Record audio in the paperclip's menu").toBeTruthy();
    item!.click();
    await vi.waitFor(() => expect(dialog()?.open).toBe(true));
  }
  async function record(seconds: number) {
    q<HTMLButtonElement>(".vr-rec").click();
    await vi.waitFor(() => expect(dialog()!.dataset.mode).toBe("recording"));
    vi.advanceTimersByTime(seconds * 1000);
  }

  it("the paperclip is a menu with Record audio when the browser can record", async () => {
    const labels = [...composer.el.querySelectorAll(".menu-items button")].map((b) => b.textContent);
    expect(labels).toEqual([expect.stringContaining("Upload file"), expect.stringContaining("Record audio")]);
    await open();
    // Opens ready: the microphone is asked for on Start, not before.
    expect(dialog()!.dataset.mode).toBe("idle");
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(q(".vr-rec").getAttribute("aria-label")).toBe("Start recording");
    expect(q<HTMLButtonElement>(".vr-send").disabled).toBe(true);
  });

  it("Start, Pause, Resume, then Send sends the recording as its own message; the draft stays", async () => {
    await open();
    await record(2.5);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(q(".vr-now").textContent).toBe("0:02");
    expect(q(".vr-wave .on")).toBeTruthy();
    expect(q(".vr-rec").getAttribute("aria-label")).toBe("Pause recording");
    q<HTMLButtonElement>(".vr-rec").click();
    expect(dialog()!.dataset.mode).toBe("paused");
    expect(FakeRecorder.last!.state).toBe("paused");
    vi.advanceTimersByTime(5000); // the clock stops while paused
    expect(q(".vr-now").textContent).toBe("0:02");
    q<HTMLButtonElement>(".vr-rec").click();
    expect(FakeRecorder.last!.state).toBe("recording");
    vi.advanceTimersByTime(1000);
    expect(q(".vr-now").textContent).toBe("0:03");

    q<HTMLButtonElement>(".vr-send").click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const [text, files] = sent[0]!;
    expect(text).toBe("");
    expect(files[0]!.file.name).toBe("Voice message.weba");
    expect(files[0]!.file.type).toBe("audio/webm");
    expect(dialog()).toBeNull();
    expect(tracks[0]!.stop).toHaveBeenCalled(); // the microphone let go
    expect(composer.text()).toBe("a draft");
  });

  it("Cancel and Escape throw the recording away and let go of the microphone", async () => {
    await open();
    await record(2);
    q<HTMLButtonElement>(".vr-cancel").click();
    expect(dialog()).toBeNull();
    expect(tracks[0]!.stop).toHaveBeenCalled();
    await open();
    await record(2);
    dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(dialog()).toBeNull();
    await flush();
    expect(sent).toEqual([]);
  });

  it("a refused microphone says how to allow it; only Cancel works", async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    await open();
    q<HTMLButtonElement>(".vr-rec").click();
    await vi.waitFor(() => expect(dialog()!.dataset.mode).toBe("denied"));
    expect(q(".vr-error").textContent).toContain("Allow it for this site");
    expect(q<HTMLButtonElement>(".vr-rec").disabled).toBe(true);
    expect(q<HTMLButtonElement>(".vr-send").disabled).toBe(true);
  });

  it("a recording that couldn't be sent stays, to send again", async () => {
    await open();
    await record(2);
    accept = false;
    q<HTMLButtonElement>(".vr-send").click();
    await vi.waitFor(() => expect(q(".vr-error").textContent).toContain("couldn't be sent"));
    accept = true;
    q<HTMLButtonElement>(".vr-send").click();
    expect(sent).toHaveLength(1);
    expect(dialog()).toBeNull();
  });

  it("leaving the room closes it", async () => {
    await open();
    await record(1.5);
    ac.abort();
    expect(dialog()).toBeNull();
    expect(tracks[0]!.stop).toHaveBeenCalled();
  });

  it("without a way to record, the paperclip opens the file chooser as before", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    const other = createComposer({
      id: "d",
      onSend: () => true,
      onEditLast: () => false,
      onCancelReply: () => {},
      onEmoji: () => {},
      signal: ac.signal,
    });
    expect(other.el.querySelector("button.attach")).toBeTruthy();
    expect(other.el.querySelector(".menu-items")).toBeNull();
  });
});
