import { describe, expect, it } from "vitest";
import {
  MAX_WAV_BYTES,
  TARGET_SAMPLE_RATE,
  detectSceneCuts,
  downmixAndDownsample,
  encodeWav,
  estimateWavBytes,
  frameSignature,
  maxWavSeconds,
  signatureDistance,
} from "./media";

describe("WAV budgeting", () => {
  it("estimates header + 16-bit mono payload", () => {
    expect(estimateWavBytes(1, 16_000)).toBe(44 + 32_000);
    expect(estimateWavBytes(0)).toBe(44);
  });

  it("keeps the decoded WAV inside the transcription limit", () => {
    const seconds = maxWavSeconds();
    expect(estimateWavBytes(seconds)).toBeLessThanOrEqual(MAX_WAV_BYTES);
    expect(seconds).toBeGreaterThan(600);
  });
});

describe("downmixAndDownsample", () => {
  it("averages channels", () => {
    const left = new Float32Array([1, 1, 1, 1]);
    const right = new Float32Array([-1, -1, -1, -1]);
    const mixed = downmixAndDownsample([left, right], 4, 4);
    expect(Array.from(mixed)).toEqual([0, 0, 0, 0]);
  });

  it("resamples to the requested rate", () => {
    const source = new Float32Array(48_000).fill(0.5);
    const out = downmixAndDownsample([source], 48_000, TARGET_SAMPLE_RATE);
    expect(out.length).toBe(16_000);
    expect(out[0]).toBeCloseTo(0.5, 3);
  });
});

describe("encodeWav", () => {
  it("writes a valid RIFF header", async () => {
    const blob = encodeWav(new Float32Array(8).fill(0.25), 16_000);
    const buffer = new Uint8Array(await blob.arrayBuffer());
    const text = (start: number, end: number) => String.fromCharCode(...buffer.subarray(start, end));
    expect(text(0, 4)).toBe("RIFF");
    expect(text(8, 12)).toBe("WAVE");
    expect(buffer.length).toBe(44 + 16);
    const view = new DataView(buffer.buffer);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(40, true)).toBe(16);
  });
});

describe("scene detection", () => {
  const signature = (value: number) => new Array(16).fill(value);

  it("computes normalised histograms", () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
    const sig = frameSignature(data);
    expect(sig.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    expect(sig[0]).toBeCloseTo(0.5, 5);
  });

  it("measures distance between histograms", () => {
    expect(signatureDistance(signature(0.1), signature(0.1))).toBe(0);
    expect(signatureDistance([1, 0], [0, 1])).toBe(1);
    expect(signatureDistance([], [1])).toBe(1);
  });

  it("finds cuts where the frame changes sharply", () => {
    const cuts = detectSceneCuts([
      { time: 0, signature: signature(0.1) },
      { time: 2, signature: signature(0.1) },
      { time: 4, signature: signature(0.9) },
      { time: 6, signature: signature(0.9) },
    ]);
    expect(cuts).toHaveLength(2);
    expect(cuts[0].start).toBe(0);
    expect(cuts[1].start).toBe(4);
    expect(cuts[1].label).toBe("Scene 2");
  });

  it("returns nothing for a single frame", () => {
    expect(detectSceneCuts([{ time: 0, signature: signature(0.1) }])).toEqual([]);
  });
});
