// Voice messages (§48): the recorder the composer's "Record audio" opens, a modal dialog with Start / Pause / Resume,
// Send and Cancel. A lazy chunk with a stylesheet of its own (web/styles/voice.css). It records with MediaRecorder and
// draws the sound level from an AnalyserNode; Send hands the recording to the composer as an audio file, which is sent
// as any attachment is. Improvement 34 of the redesign replica.

import { h } from "../../dom.ts";
import * as S from "../../strings/room-voice.ts";

declare const VOICE_CSS: string;

let sheet: Promise<void> | null = null;
/** Links voice.css once; resolves when it has loaded (or failed, to be tried again next time). */
function loadStylesheet(): Promise<void> {
  sheet ??= new Promise((resolve) => {
    const failed = () => {
      link.remove();
      sheet = null;
      resolve();
    };
    const link = h("link", { rel: "stylesheet", href: VOICE_CSS, on: { load: () => resolve(), error: failed } });
    document.head.append(link);
  });
  return sheet;
}

/** The longest recording, in seconds: 10 minutes, about 2.4 MB at 32 kbit/s, far under the 20 MB per file. */
export const MAX_SECONDS = 600;
/** Seconds of sound per level bar. */
const TICK = 0.1;
/** Level bars shown: the newest on the right. */
const BARS = 56;
/** Under this, Send stays disabled (a tap on Start and Send at once sends nothing). */
const MIN_SECONDS = 1;

/** "m:ss". */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * The recording's container and its file's name: the first type the browser records, Opus where it can. WebM is named
 * ".weba", not ".webm", which the app would show as a video (lib/files.ts).
 */
export function pickFormat(supported: (type: string) => boolean): { type: string; name: string } {
  const formats = [
    { type: "audio/webm;codecs=opus", name: `${S.VOICE_MESSAGE}.weba` },
    { type: "audio/ogg;codecs=opus", name: `${S.VOICE_MESSAGE}.ogg` },
    { type: "audio/mp4", name: `${S.VOICE_MESSAGE}.m4a` },
  ];
  return formats.find((f) => supported(f.type)) ?? { type: "", name: `${S.VOICE_MESSAGE}.weba` };
}

/** The file name for what the recorder actually made (it may differ from what was asked). */
export function nameFor(mime: string): string {
  if (mime.startsWith("audio/ogg")) return `${S.VOICE_MESSAGE}.ogg`;
  if (mime.startsWith("audio/mp4") || mime.startsWith("audio/aac")) return `${S.VOICE_MESSAGE}.m4a`;
  return `${S.VOICE_MESSAGE}.weba`;
}

/** The loudness of time-domain samples (-1…1), as 0–1 with quiet speech still visible. */
export function levelOf(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += (samples[i] ?? 0) ** 2;
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return Math.min(1, Math.sqrt(rms) * 1.6);
}

// ---- WebM duration (EBML) ----
// A browser's MediaRecorder writes a WebM without a Duration (it is still recording when the header goes out), so a
// player can't show the length until it has played the whole file. setWebmDuration writes it into Segment › Info.

/** An EBML variable-length integer at `at`: its length in bytes and value (marker bit removed); null if malformed. */
function readVint(b: Uint8Array, at: number): { len: number; value: number; unknown: boolean } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const len = Math.clz32(first) - 23;
  if (at + len > b.length) return null;
  let value = first & (0xff >> len);
  let ones = value === 0xff >> len;
  for (let i = 1; i < len; i++) {
    const byte = b[at + i] ?? 0;
    value = value * 256 + byte;
    ones &&= byte === 0xff;
  }
  return { len, value, unknown: ones };
}

/** An element ID at `at` (marker bits kept, as IDs are written) and its length. */
function readId(b: Uint8Array, at: number): { len: number; id: number } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const len = Math.clz32(first) - 23;
  if (len > 4 || at + len > b.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + (b[at + i] ?? 0);
  return { len, id };
}

/** `value` as an EBML size of `len` bytes, or null if it doesn't fit. */
function sizeBytes(value: number, len: number): Uint8Array | null {
  if (value >= 2 ** (7 * len) - 1) return null;
  const out = new Uint8Array(len);
  let v = value;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] = (out[0] ?? 0) | (0x80 >> (len - 1));
  return out;
}

const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const DURATION = 0x4489;
const TIMECODE_SCALE = 0x2ad7b1;

/**
 * `webm` with its Segment › Info › Duration set to `ms` milliseconds (replaced if there is one, added if not). Returned
 * unchanged when it isn't a WebM this understands: the file still plays, only without its length up front.
 */
export function setWebmDuration(webm: Uint8Array, ms: number): Uint8Array {
  // The EBML header, then the Segment.
  const head = readId(webm, 0);
  const headSize = head && readVint(webm, head.len);
  if (head?.id !== 0x1a45dfa3 || !headSize) return webm;
  const segAt = head.len + headSize.len + headSize.value;
  const seg = readId(webm, segAt);
  const segSize = seg && readVint(webm, segAt + seg.len);
  if (!seg || seg.id !== SEGMENT || !segSize) return webm;
  const segData = segAt + seg.len + segSize.len;
  const segEnd = segSize.unknown ? webm.length : Math.min(webm.length, segData + segSize.value);
  // Info is among the Segment's first children (after SeekHead, if any).
  for (let at = segData; at < segEnd; ) {
    const el = readId(webm, at);
    const size = el && readVint(webm, at + el.len);
    if (!el || !size || size.unknown) return webm;
    const data = at + el.len + size.len;
    const end = data + size.value;
    if (end > webm.length) return webm;
    if (el.id !== INFO) {
      at = end;
      continue;
    }
    let scale = 1_000_000;
    let durationAt = -1;
    let durationLen = 0;
    for (let c = data; c < end; ) {
      const child = readId(webm, c);
      const csize = child && readVint(webm, c + child.len);
      if (!child || !csize) return webm;
      const cdata = c + child.len + csize.len;
      if (child.id === TIMECODE_SCALE) {
        let v = 0;
        for (let i = 0; i < csize.value; i++) v = v * 256 + (webm[cdata + i] ?? 0);
        if (v > 0) scale = v;
      } else if (child.id === DURATION && (csize.value === 4 || csize.value === 8)) {
        durationAt = cdata;
        durationLen = csize.value;
      }
      c = cdata + csize.value;
    }
    const units = (ms * 1_000_000) / scale;
    if (durationAt >= 0) {
      const out = webm.slice();
      const view = new DataView(out.buffer, out.byteOffset + durationAt, durationLen);
      if (durationLen === 8) view.setFloat64(0, units);
      else view.setFloat32(0, units);
      return out;
    }
    // No Duration: add one (ID, size 8, a float64) at the end of Info, and grow Info's size (and the Segment's, if
    // it has one) in the bytes they already take.
    const added = new Uint8Array(11);
    added.set([0x44, 0x89, 0x88]);
    new DataView(added.buffer).setFloat64(3, units);
    const infoSize = sizeBytes(size.value + added.length, size.len);
    const newSegSize = segSize.unknown ? null : sizeBytes(segSize.value + added.length, segSize.len);
    if (!infoSize || (!segSize.unknown && !newSegSize)) return webm;
    const out = new Uint8Array(webm.length + added.length);
    out.set(webm.subarray(0, end));
    out.set(infoSize, at + el.len);
    if (newSegSize) out.set(newSegSize, segAt + seg.len);
    out.set(added, end);
    out.set(webm.subarray(end), end + added.length);
    return out;
  }
  return webm;
}

// ---- The dialog ----

type Mode = "idle" | "asking" | "recording" | "paused" | "full" | "stopped" | "denied";

export interface VoiceRecorderOptions {
  /** Send the recording; false if it couldn't be (it stays in the dialog). */
  send: (file: File) => boolean;
  /** Where the focus goes when the dialog closes: the message box. */
  restoreFocus: () => void;
  /** The room going away or left (parked): the recording is thrown away and the microphone let go. */
  signal: AbortSignal;
}

/** Open the recorder. It opens ready, not recording: the microphone is asked for on Start. */
export async function openVoiceRecorder(opts: VoiceRecorderOptions): Promise<void> {
  await loadStylesheet();
  if (opts.signal.aborted) return;
  const ac = new AbortController();
  const signal = ac.signal;
  const st = { mode: "idle" as Mode, seconds: 0, levels: [] as number[], error: "" };
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let audio: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let chunks: Blob[] = [];
  let timer = 0;
  /** A recording that couldn't be sent, kept to send again. */
  let unsent: File | null = null;
  /** performance.now() when the clock last ran, while recording. */
  let since = 0;

  const label = h("span", { class: "vr-label" });
  const now = h("span", { class: "vr-now" }, "0:00");
  const bars = Array.from({ length: BARS }, () => h("i"));
  const error = h("p", { class: "vr-error", role: "alert" });
  const rec = h("button", { type: "button", class: "vr-rec", on: { click: () => void toggle() }, signal });
  const recCap = h("span", { class: "vr-cap", "aria-hidden": "true" });
  const send = h("button", {
    type: "button",
    class: "vr-send ic i-send",
    "aria-label": S.SEND_VOICE_MESSAGE,
    title: S.SEND_VOICE_MESSAGE,
    disabled: true,
    on: { click: () => void finish() },
    signal,
  });
  const cancel = h("button", {
    type: "button",
    class: "vr-cancel ic i-trash",
    "aria-label": S.CANCEL,
    title: S.CANCEL,
    on: { click: () => close() },
    signal,
  });
  const title = h("h2", { id: "vr-title" }, S.VOICE_MESSAGE);
  const dialog = h("dialog", { class: "voice-rec", "aria-labelledby": "vr-title", "data-mode": "idle" }, [
    h("header", { class: "vr-head" }, [
      title,
      h("button", {
        type: "button",
        class: "icon-button ic i-x vr-close",
        "aria-label": S.CANCEL_VOICE_MESSAGE,
        title: S.CANCEL_VOICE_MESSAGE,
        on: { click: () => close() },
        signal,
      }),
    ]),
    h("div", { class: "vr-stage" }, [
      h("p", { class: "vr-state", "aria-live": "polite" }, [h("span", { class: "vr-dot", "aria-hidden": "true" }), label]),
      h("p", { class: "vr-time" }, [now, h("span", { class: "vr-max" }, S.outOf(clock(MAX_SECONDS)))]),
      h("div", { class: "vr-wave", "aria-hidden": "true" }, bars),
    ]),
    error,
    h("div", { class: "vr-controls" }, [
      h("div", { class: "vr-ctl" }, [cancel, h("span", { class: "vr-cap", "aria-hidden": "true" }, S.CANCEL)]),
      h("div", { class: "vr-ctl" }, [rec, recCap]),
      h("div", { class: "vr-ctl" }, [send, h("span", { class: "vr-cap", "aria-hidden": "true" }, S.SEND)]),
    ]),
  ]);

  function paint() {
    dialog.dataset.mode = st.mode;
    label.textContent = {
      idle: S.READY_TO_RECORD,
      asking: S.WAITING_FOR_THE_MICROPHONE,
      recording: S.RECORDING,
      paused: S.PAUSED,
      full: S.limitReached(MAX_SECONDS / 60),
      stopped: S.MICROPHONE_STOPPED,
      denied: S.NO_MICROPHONE,
    }[st.mode];
    now.textContent = clock(st.seconds);
    const [aria, cap] =
      st.mode === "recording"
        ? [S.PAUSE_RECORDING, S.PAUSE]
        : st.mode === "idle" || st.mode === "asking" || st.mode === "denied"
          ? [S.START_RECORDING, S.START]
          : [S.RESUME_RECORDING, S.RESUME];
    rec.setAttribute("aria-label", aria);
    rec.title = aria;
    recCap.textContent = cap;
    rec.disabled = st.mode === "asking" || st.mode === "full" || st.mode === "stopped" || st.mode === "denied";
    send.disabled = st.seconds < MIN_SECONDS || st.mode === "asking";
    error.textContent = st.error;
    const shown = st.levels.slice(-BARS);
    const empty = BARS - shown.length;
    bars.forEach((bar, i) => {
      const v = i < empty ? undefined : shown[i - empty];
      bar.className = v === undefined ? "" : "on";
      bar.style.setProperty("--l", v === undefined ? "0" : v.toFixed(3));
    });
  }

  function tick() {
    const t = performance.now();
    st.seconds = Math.min(MAX_SECONDS, st.seconds + (t - since) / 1000);
    since = t;
    if (analyser) {
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      st.levels.push(levelOf(samples));
    } else st.levels.push(0);
    if (st.levels.length > BARS * 4) st.levels.splice(0, st.levels.length - BARS);
    if (st.seconds >= MAX_SECONDS) {
      pauseRecording();
      st.mode = "full";
    }
    paint();
  }

  function runClock() {
    since = performance.now();
    clearInterval(timer);
    timer = window.setInterval(tick, TICK * 1000);
  }

  function pauseRecording() {
    clearInterval(timer);
    timer = 0;
    if (recorder?.state === "recording") recorder.pause();
    st.mode = "paused";
  }

  /** Let go of the microphone and the audio graph. */
  function release() {
    clearInterval(timer);
    timer = 0;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    void audio?.close().catch(() => {});
    audio = null;
    analyser = null;
  }

  async function start() {
    st.mode = "asking";
    st.error = "";
    paint();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      st.mode = "denied";
      st.error =
        name === "NotAllowedError" || name === "SecurityError"
          ? S.MICROPHONE_BLOCKED
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? S.MICROPHONE_NOT_FOUND
            : S.MICROPHONE_FAILED;
      paint();
      cancel.focus();
      return;
    }
    if (signal.aborted) return release();
    const format = pickFormat((t) => MediaRecorder.isTypeSupported(t));
    try {
      recorder = new MediaRecorder(stream, { ...(format.type ? { mimeType: format.type } : {}), audioBitsPerSecond: 32_000 });
    } catch {
      recorder = new MediaRecorder(stream);
    }
    chunks = [];
    recorder.addEventListener("dataavailable", (e) => {
      if (e.data.size) chunks.push(e.data);
    });
    try {
      audio = new AudioContext();
      analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
    } catch {
      analyser = null; // no levels, the recording still works
    }
    // The microphone taken away (unplugged, or the permission revoked): what was recorded can still be sent.
    for (const track of stream.getTracks())
      track.addEventListener("ended", () => {
        if (st.mode !== "recording" && st.mode !== "paused") return;
        clearInterval(timer);
        st.mode = "stopped";
        paint();
      });
    recorder.start(1000);
    st.mode = "recording";
    runClock();
    paint();
  }

  async function toggle() {
    if (st.mode === "idle") return start();
    if (st.mode === "recording") pauseRecording();
    else if (st.mode === "paused" && recorder) {
      if (recorder.state === "paused") recorder.resume();
      st.mode = "recording";
      runClock();
    }
    paint();
  }

  /** Stop recording and resolve with everything recorded. */
  function stopRecorder(): Promise<Blob> {
    const r = recorder;
    if (!r) return Promise.resolve(new Blob());
    const type = r.mimeType || "audio/webm";
    if (r.state === "inactive") return Promise.resolve(new Blob(chunks, { type }));
    return new Promise((resolve) => {
      r.addEventListener("stop", () => resolve(new Blob(chunks, { type })), { once: true });
      r.stop();
    });
  }

  async function finish() {
    if (unsent) {
      if (opts.send(unsent)) close();
      return;
    }
    if (st.seconds < MIN_SECONDS) return;
    if (timer) tick(); // the last fraction of a second
    clearInterval(timer);
    timer = 0;
    send.disabled = true;
    rec.disabled = true;
    const blob = await stopRecorder();
    release();
    if (signal.aborted) return;
    const type = blob.type || "audio/webm";
    let body: Blob = blob;
    if (type.startsWith("audio/webm") || type.startsWith("video/webm")) {
      const fixed = setWebmDuration(new Uint8Array(await blob.arrayBuffer()), st.seconds * 1000);
      body = new Blob([fixed as Uint8Array<ArrayBuffer>], { type });
    }
    // The type without its codecs, as the server and other clients expect a file's.
    const file = new File([body], nameFor(type), { type: type.split(";")[0] ?? type });
    if (opts.send(file)) return close();
    // Not sent: the recording is still here, to try again.
    recorder = null;
    st.mode = "stopped";
    st.error = S.COULDNT_SEND;
    paint();
    send.disabled = false;
    unsent = file;
  }

  /** Close the dialog: whatever is still recording is thrown away. */
  function close() {
    if (signal.aborted) return;
    ac.abort();
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // already stopped
      }
    }
    release();
    dialog.close();
    dialog.remove();
    opts.restoreFocus();
  }

  // Escape (the dialog's cancel) and a click on the backdrop throw it away too, as Cancel does.
  dialog.addEventListener(
    "cancel",
    (e) => {
      e.preventDefault();
      close();
    },
    { signal },
  );
  dialog.addEventListener(
    "click",
    (e) => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    },
    { signal },
  );
  opts.signal.addEventListener("abort", close, { signal });

  paint();
  document.body.append(dialog);
  dialog.showModal();
  // The big button has the focus: Space or Enter starts, pauses and resumes.
  rec.focus();
}
