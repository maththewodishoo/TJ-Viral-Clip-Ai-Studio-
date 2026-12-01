import { describe, expect, it } from "vitest";
import {
  BATTLE_DIMENSIONS,
  buildPackageText,
  buildScoreSheet,
  compareScoreSheets,
  countWords,
  estimateSeconds,
  formatImagePrompt,
  formatVideoPrompt,
  normaliseScores,
  weightedBattleScore,
  wordsForDuration,
} from "./content";
import type { BattleScores, ContentPackage, ImagePromptParts, VideoPromptParts } from "./types";

const scores: BattleScores = {
  hook: 80,
  retention: 70,
  storytelling: 60,
  clarity: 90,
  emotion: 50,
  information: 40,
  pacing: 75,
  shareability: 55,
  ending: 65,
};

describe("speaking-time maths", () => {
  it("counts words and ignores punctuation-only tokens", () => {
    expect(countWords("Watch any video — understand everything.")).toBe(5);
  });

  it("budgets words for a target duration at 155 wpm", () => {
    expect(wordsForDuration(30)).toBe(78);
    expect(wordsForDuration(45)).toBe(116);
  });

  it("estimates narration length", () => {
    expect(estimateSeconds(Array(155).fill("word").join(" "))).toBe(60);
  });
});

describe("battle scoring", () => {
  it("weights every dimension to a 0-100 total", () => {
    const weightSum = BATTLE_DIMENSIONS.reduce((sum, dimension) => sum + dimension.weight, 0);
    expect(weightSum).toBeCloseTo(1, 5);
    expect(weightedBattleScore(scores)).toBe(
      Math.round(BATTLE_DIMENSIONS.reduce((sum, dimension) => sum + scores[dimension.key] * dimension.weight, 0)),
    );
  });

  it("clamps out-of-range model output", () => {
    const normalised = normaliseScores({ hook: 400, retention: -20, clarity: "not a number" as unknown as number });
    expect(normalised.hook).toBe(100);
    expect(normalised.retention).toBe(0);
    expect(normalised.clarity).toBe(0);
  });

  it("declares a winner only outside a 2-point tie band", () => {
    const base = buildScoreSheet(scores);
    const better = buildScoreSheet({ ...scores, hook: 100, retention: 95 });
    const nearEqual = buildScoreSheet({ ...scores, hook: 81 });
    expect(compareScoreSheets(base, better)).toBe("improved");
    expect(compareScoreSheets(base, nearEqual)).toBe("tie");
    expect(compareScoreSheets(better, base)).toBe("original");
  });
});

describe("prompt formatting", () => {
  const image: ImagePromptParts = {
    subject: "a solo traveller on a ridge",
    environment: "alpine sunrise",
    lighting: "warm rim light",
    camera: "24mm, low angle",
    composition: "centre-framed, negative space top",
    cinematic: "anamorphic, teal and orange",
    consistency: "same jacket and grade in every scene",
    aspect: "9:16",
    negative: "text, watermark",
    text: "",
  };
  const video: VideoPromptParts = {
    subjectMovement: "steps forward slowly",
    cameraMovement: "slow push in",
    transitions: "cut on the beat",
    motionIntensity: "moderate",
    duration: "4s",
    continuity: "keep wardrobe consistent",
    text: "",
  };

  it("includes every required image field", () => {
    const text = formatImagePrompt(image);
    expect(text).toContain("Subject: a solo traveller");
    expect(text).toContain("Aspect ratio: 9:16");
    expect(text).toContain("Negative prompt: text, watermark");
  });

  it("includes every required video field", () => {
    const text = formatVideoPrompt(video);
    expect(text).toContain("Camera movement: slow push in");
    expect(text).toContain("Duration: 4s");
    expect(text).toContain("Continuity:");
  });
});

describe("buildPackageText", () => {
  const pkg: ContentPackage = {
    id: "pkg_1",
    title: "Test video",
    transcript: "[00:00] hello",
    originalScript: "[00:00] hello",
    improvedScript: {
      title: "Test video",
      audience: "creators",
      originalWeaknesses: ["slow opening"],
      removedIntro: "hey guys",
      hook: "Stop editing like this.",
      beats: [{ timecode: "0-3s", narration: "Hook line" }],
      ending: "Land the point.",
      cta: "Follow for more.",
      fullText: "HOOK — Stop editing like this.",
    },
    hooks: [{ hook: "Hook one", why: "curiosity", score: 80 }],
    timed: [],
    battle: {
      original: { scores, total: 68 },
      improved: { scores, total: 82 },
      winner: "improved",
      reasons: ["stronger hook"],
      disclaimer: "Estimates only.",
    },
    scenes: [],
    voiceoverNotes: "Speak at 155 wpm.",
    captions: "Line one",
    hashtags: ["#video"],
    description: "A description.",
    cta: "Follow for more.",
    createdAt: 0,
  };

  it("numbers every deliverable section in order", () => {
    const text = buildPackageText(pkg);
    expect(text).toContain("1. ORIGINAL TRANSCRIPT");
    expect(text).toContain("2. ORIGINAL SCRIPT");
    expect(text).toContain("3. IMPROVED SCRIPT");
    const numbers = [...text.matchAll(/\n(\d+)\. [A-Z][A-Z ’'&()\-]+\n/g)].map((match) => Number(match[1]));
    expect(numbers).toEqual(numbers.map((_, index) => index + 1));
    expect(text).toContain("Original score: 68/100");
    expect(text).toContain("AI-improved score: 82/100");
    expect(text).toContain("Stronger version: AI-improved script");
    expect(text).toContain("CALL TO ACTION");
  });

  it("includes timed scripts, moments and platform descriptions when present", () => {
    const rich: ContentPackage = {
      ...pkg,
      moments: [
        {
          id: "m1",
          start: 12,
          end: 20,
          kind: "hook",
          quote: "Most people get this wrong.",
          why: "Curiosity trigger.",
          source: "transcript",
          score: 80,
        },
      ],
      platformDescriptions: { tiktok: "Punchy TikTok copy #video", instagram: "Instagram copy" },
      timed: [15, 30, 45, 60, 90].map((seconds) => ({
        seconds,
        hook: `${seconds}s hook`,
        narration: "Short narration.",
        scenes: [],
        ending: "End.",
        cta: "Follow.",
        wordCount: 3,
        estimatedSeconds: 1,
        fullText: `${seconds}-SECOND SCRIPT`,
      })),
    };
    const text = buildPackageText(rich);
    expect(text).toContain("15-SECOND SCRIPT");
    expect(text).toContain("90-SECOND SCRIPT");
    expect(text).toContain("KEY MOMENTS");
    expect(text).toContain("[00:12-00:20] Hook (transcript)");
    expect(text).toContain("PLATFORM DESCRIPTIONS");
    expect(text).toContain("TikTok:\nPunchy TikTok copy #video");
  });
});
