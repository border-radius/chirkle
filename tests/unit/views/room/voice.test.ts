// The voice recorder's pure parts (§48): the format, the file's name, the levels, and the WebM duration patch.

import { describe, expect, it } from "vitest";
import { isAudio, isVideo } from "../../../../web/src/lib/files.ts";
import { clock, levelOf, nameFor, pickFormat, setWebmDuration } from "../../../../web/src/views/room/voice.ts";

/** An EBML element: id bytes, a 1-byte size (or `sizeLen` bytes), the data. */
function el(id: number[], data: number[], sizeLen = 1): number[] {
  const size: number[] = [];
  let v = data.length;
  for (let i = sizeLen - 1; i >= 0; i--) {
    size[i] = v % 256;
    v = Math.floor(v / 256);
  }
  size[0] = (size[0] ?? 0) | (0x80 >> (sizeLen - 1));
  return [...id, ...size, ...data];
}
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const header = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], [...new TextEncoder().encode("webm")]));
const timecodeScale = el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]); // 1,000,000 ns: milliseconds
const cluster = el([0x1f, 0x43, 0xb6, 0x75], [0xe7, 0x81, 0x00]);

/** Segment › Info › Duration as a number, found by its bytes (0x44 0x89, then the size). */
function durationOf(b: Uint8Array): number | null {
  for (let i = 0; i + 2 < b.length; i++)
    if (b[i] === 0x44 && b[i + 1] === 0x89) {
      const len = (b[i + 2] ?? 0) & 0x7f;
      const view = new DataView(b.buffer, b.byteOffset + i + 3, len);
      return len === 8 ? view.getFloat64(0) : view.getFloat32(0);
    }
  return null;
}

describe("voice recorder (§48)", () => {
  it("records Opus where it can, named so the app plays it as audio", () => {
    expect(pickFormat(() => true)).toEqual({ type: "audio/webm;codecs=opus", name: "Voice message.weba" });
    expect(pickFormat((t) => t.startsWith("audio/ogg")).name).toBe("Voice message.ogg");
    expect(pickFormat((t) => t === "audio/mp4").name).toBe("Voice message.m4a");
    expect(pickFormat(() => false).type).toBe("");
    for (const type of ["audio/webm;codecs=opus", "audio/ogg", "audio/mp4", "audio/aac", ""]) {
      const name = nameFor(type);
      expect(isAudio(name), name).toBe(true);
      expect(isVideo(name), name).toBe(false);
    }
  });

  it("levels: silence is 0, loud is at most 1", () => {
    expect(levelOf(new Float32Array(64))).toBe(0);
    expect(levelOf(new Float32Array(64).fill(1))).toBe(1);
    const quiet = levelOf(new Float32Array(64).fill(0.05));
    expect(quiet).toBeGreaterThan(0.2);
    expect(quiet).toBeLessThan(1);
  });

  it("clock", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(61.9)).toBe("1:01");
    expect(clock(600)).toBe("10:00");
  });

  it("adds a Duration to a WebM without one (as a browser records it), in the Segment of unknown size", () => {
    const info = el([0x15, 0x49, 0xa9, 0x66], timecodeScale, 8);
    const webm = new Uint8Array([...header, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN, ...info, ...cluster]);
    const out = setWebmDuration(webm, 12_345);
    expect(out.length).toBe(webm.length + 11);
    expect(durationOf(out)).toBe(12_345);
    // The cluster is untouched, after the grown Info.
    expect([...out.slice(-cluster.length)]).toEqual(cluster);
  });

  it("grows a Segment of known size too, and replaces a Duration that is there", () => {
    const info = el([0x15, 0x49, 0xa9, 0x66], timecodeScale, 2);
    const segment = el([0x18, 0x53, 0x80, 0x67], [...info, ...cluster], 4);
    const out = setWebmDuration(new Uint8Array([...header, ...segment]), 3000);
    expect(durationOf(out)).toBe(3000);
    const segSize = new DataView(out.buffer).getUint32(header.length + 4) & 0x0fffffff;
    expect(segSize).toBe(info.length + cluster.length + 11);

    const withDuration = el([0x15, 0x49, 0xa9, 0x66], [...timecodeScale, 0x44, 0x89, 0x84, 0, 0, 0, 0]);
    const webm = new Uint8Array([...header, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN, ...withDuration]);
    const replaced = setWebmDuration(webm, 1500);
    expect(replaced.length).toBe(webm.length);
    expect(durationOf(replaced)).toBe(1500);
  });

  it("leaves anything else as it is", () => {
    const junk = new Uint8Array([1, 2, 3, 4]);
    expect(setWebmDuration(junk, 1000)).toBe(junk);
    expect(setWebmDuration(new Uint8Array(), 1000).length).toBe(0);
  });
});
