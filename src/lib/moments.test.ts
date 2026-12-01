import { describe, expect, it } from "vitest";
import {
  buildClipWindow,
  detectTranscriptMoments,
  mergeMoments,
  momentLabel,
  scoreSegmentText,
} from "./moments";
import type { TranscriptSegment, ViralMoment } from "./types";

const segment = (start: number, end: number, text: string): TranscriptSegment => ({ start, end, text });

describe("scoreSegmentText", () => {
  it("treats the first segment as a hook", () => {
    const result = scoreSegmentText("Here is how it works.", 0, 5);
    expect(result.kinds).toContain("hook");
    expect(result.score).toBeGreaterThan(30);
  });

  it("detects questions, surprises and conclusions", () => {
    expect(scoreSegmentText("But why does that happen?", 1, 5).kinds).toContain("question");
    expect(scoreSegmentText("It turns out the answer was simple.", 1, 5).kinds).toContain("surprise");
    expect(scoreSegmentText("The lesson is to start small.", 2, 5).kinds).toContain("conclusion");
  });

  it("stays within 0-100", () => {
    const result = scoreSegmentText("Why did this surprise you? It turns out 90% of people fail.", 0, 3);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });
});

describe("detectTranscriptMoments", () => {
  const segments = [
    segment(0, 4, "Most people get this wrong every single time."),
    segment(4, 9, "But here is the part nobody tells you."),
    segment(9, 14, "Why does that matter for your channel?"),
    segment(14, 20, "It turns out the first three seconds decide everything."),
    segment(20, 26, "So the takeaway is simple: cut the intro."),
  ];

  it("produces timestamped, scored moments with a source", () => {
    const moments = detectTranscriptMoments(segments);
    expect(moments.length).toBeGreaterThan(2);
    for (const moment of moments) {
      expect(moment.end).toBeGreaterThan(moment.start);
      expect(moment.quote.length).toBeGreaterThan(0);
      expect(moment.source).toBe("transcript");
      expect(moment.score).toBeGreaterThanOrEqual(0);
    }
  });

  it("does not duplicate overlapping beats", () => {
    const moments = detectTranscriptMoments(segments);
    for (let i = 0; i < moments.length; i += 1) {
      for (let j = i + 1; j < moments.length; j += 1) {
        if (moments[i].kind !== "clip" && moments[j].kind !== "clip") {
          expect(Math.abs(moments[i].start - moments[j].start)).toBeGreaterThanOrEqual(6);
        }
      }
    }
  });

  it("returns nothing without a transcript", () => {
    expect(detectTranscriptMoments([])).toEqual([]);
  });
});

describe("buildClipWindow", () => {
  it("finds a self-contained window near the target length", () => {
    const segments = Array.from({ length: 12 }, (_, i) =>
      segment(i * 5, i * 5 + 5, `Sentence number ${i} with a few words in it.`),
    );
    const window = buildClipWindow(segments, 30, 45);
    expect(window).toBeDefined();
    expect(window!.end - window!.start).toBeGreaterThanOrEqual(10);
    expect(window!.end - window!.start).toBeLessThanOrEqual(45);
  });

  it("needs at least two segments", () => {
    expect(buildClipWindow([segment(0, 5, "Only one.")])).toBeUndefined();
  });
});

describe("mergeMoments", () => {
  const aiMoment: ViralMoment = {
    id: "ai-1",
    start: 4,
    end: 9,
    kind: "surprise",
    quote: "But here is the part nobody tells you.",
    why: "Reveal setup.",
    source: "ai",
    score: 70,
  };

  it("merges overlapping transcript moments into the AI moment", () => {
    const transcriptMoment: ViralMoment = {
      id: "tr-1",
      start: 5,
      end: 10,
      kind: "statement",
      quote: "part nobody tells you",
      why: "Curiosity trigger.",
      source: "transcript",
      score: 55,
    };
    const merged = mergeMoments([transcriptMoment], [aiMoment]);
    expect(merged).toHaveLength(1);
    expect(merged[0].why).toContain("Reveal setup.");
    expect(merged[0].why).toContain("Curiosity trigger.");
  });

  it("keeps non-overlapping moments sorted by start", () => {
    const late: ViralMoment = { ...aiMoment, id: "ai-2", start: 40, end: 45 };
    const merged = mergeMoments([], [late, aiMoment]);
    expect(merged.map((moment) => moment.start)).toEqual([4, 40]);
  });

  it("caps the merged list", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...aiMoment, id: `m${i}`, start: i * 10, end: i * 10 + 5 }));
    expect(mergeMoments([], many)).toHaveLength(18);
  });
});

describe("momentLabel", () => {
  it("labels each kind", () => {
    expect(momentLabel("hook")).toBe("Hook");
    expect(momentLabel("clip")).toBe("Clip candidate");
  });
});
