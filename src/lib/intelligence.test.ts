import { describe, expect, it } from "vitest";
import {
  computeCoverage,
  coverageGaps,
  formatTimestamp,
  mergeRanges,
  selectRelevantSegments,
  transcriptionCoverage,
} from "./intelligence";
import type { TranscriptSegment } from "./types";

const segments: TranscriptSegment[] = [
  { start: 0, end: 4, text: "Welcome back to the channel." },
  { start: 4, end: 9, text: "Today we test three budget microphones." },
  { start: 9, end: 14, text: "The first microphone costs forty dollars." },
  { start: 20, end: 26, text: "The second one is the surprise winner." },
];

describe("mergeRanges", () => {
  it("merges overlapping and adjacent ranges", () => {
    expect(mergeRanges([{ start: 0, end: 5 }, { start: 4, end: 9 }, { start: 9, end: 12 }])).toEqual([
      { start: 0, end: 12 },
    ]);
  });

  it("sorts unordered input and drops empty ranges", () => {
    expect(mergeRanges([{ start: 10, end: 12 }, { start: 0, end: 2 }, { start: 5, end: 5 }])).toEqual([
      { start: 0, end: 2 },
      { start: 10, end: 12 },
    ]);
  });
});

describe("coverageGaps", () => {
  it("reports the uncovered tail of a video", () => {
    expect(coverageGaps([{ start: 0, end: 8 }], 12)).toEqual([{ start: 8, end: 12 }]);
  });

  it("ignores sub-second gaps", () => {
    expect(coverageGaps([{ start: 0, end: 4 }, { start: 4.2, end: 10 }], 10)).toEqual([]);
  });
});

describe("computeCoverage", () => {
  it("measures real analysed seconds against the duration", () => {
    const coverage = computeCoverage(segments, 30, "Whisper");
    expect(coverage.analysedSeconds).toBe(20);
    expect(coverage.totalSeconds).toBe(30);
    expect(coverage.percent).toBe(67);
    expect(coverage.method).toBe("Whisper");
    expect(coverage.gaps).toEqual([
      { start: 14, end: 20 },
      { start: 26, end: 30 },
    ]);
  });

  it("never exceeds 100% when segments run past the duration", () => {
    const coverage = computeCoverage([{ start: 0, end: 50 }], 40, "Whisper");
    expect(coverage.percent).toBe(100);
    expect(coverage.analysedSeconds).toBe(40);
  });

  it("returns zero coverage when the duration is unknown", () => {
    const coverage = computeCoverage([{ start: 0, end: 10 }], 0, "Whisper");
    expect(coverage.percent).toBe(0);
    expect(coverage.totalSeconds).toBe(0);
  });
});

describe("transcriptionCoverage", () => {
  it("falls back to the last timestamp when duration is missing and warns", () => {
    const coverage = transcriptionCoverage(segments, undefined);
    expect(coverage.totalSeconds).toBe(26);
    expect(coverage.percent).toBe(77);
    expect(coverage.warnings.length).toBeGreaterThan(0);
  });

  it("warns when the transcript ends well before the video", () => {
    const coverage = transcriptionCoverage(segments.slice(0, 2), 60, "Pasted transcript");
    expect(coverage.percent).toBe(15);
    expect(coverage.warnings.some((warning) => warning.includes("ends before"))).toBe(true);
  });
});

describe("selectRelevantSegments", () => {
  it("keeps chronological order while favouring matching segments", () => {
    const picked = selectRelevantSegments("How much does the first microphone cost?", segments, 2);
    expect(picked.map((s) => s.text)).toEqual([
      "Today we test three budget microphones.",
      "The first microphone costs forty dollars.",
    ]);
  });

  it("returns a prefix when the question has no keywords", () => {
    expect(selectRelevantSegments("what is it", segments, 2)).toHaveLength(2);
  });
});

describe("formatTimestamp", () => {
  it("formats minutes and hours", () => {
    expect(formatTimestamp(65)).toBe("01:05");
    expect(formatTimestamp(3661)).toBe("1:01:01");
  });
});
