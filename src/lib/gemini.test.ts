import { describe, expect, it } from "vitest";
import {
  canonicalGeminiVideoUrl,
  geminiVideoSupport,
  isDirectVideoUrl,
  isYouTubeUrl,
  pickBestGeminiModel,
  rankGeminiModel,
} from "./gemini";

describe("Gemini model ranking", () => {
  it("prefers flash aliases over pro and experimental models", () => {
    const best = pickBestGeminiModel([
      "gemini-pro-latest",
      "gemini-2.5-pro",
      "gemini-flash-latest",
      "gemini-2.0-flash-thinking-exp",
    ]);
    expect(best).toBe("gemini-flash-latest");
  });

  it("ignores embedding and image models", () => {
    expect(pickBestGeminiModel(["text-embedding-004", "imagen-3.0", "gemini-flash-latest"])).toBe(
      "gemini-flash-latest",
    );
    expect(pickBestGeminiModel(["text-embedding-004"])).toBeUndefined();
  });

  it("strips the models/ prefix and ranks newer versions higher", () => {
    expect(rankGeminiModel("models/gemini-4-flash")).toBeLessThan(rankGeminiModel("gemini-2-flash"));
    expect(rankGeminiModel("chat-bison")).toBe(999);
  });
});

describe("Gemini URL acceptance", () => {
  it("accepts public HTTPS video files", () => {
    expect(isDirectVideoUrl("https://cdn.example.com/clip.mp4")).toBe(true);
    expect(isDirectVideoUrl("http://cdn.example.com/clip.mp4")).toBe(false);
    expect(isDirectVideoUrl("https://cdn.example.com/page.html")).toBe(false);
  });

  it("blocks loopback and private ranges", () => {
    expect(isDirectVideoUrl("https://localhost/clip.mp4")).toBe(false);
    expect(isDirectVideoUrl("https://127.0.0.1/clip.mp4")).toBe(false);
    expect(isDirectVideoUrl("https://192.168.1.5/clip.mp4")).toBe(false);
    expect(isDirectVideoUrl("https://169.254.169.254/latest/meta-data.mp4")).toBe(false);
    expect(isDirectVideoUrl("https://10.0.0.2/clip.mp4")).toBe(false);
  });

  it("canonicalises every YouTube URL shape", () => {
    expect(isYouTubeUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(canonicalGeminiVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=10")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
    expect(canonicalGeminiVideoUrl("https://www.youtube.com/shorts/abc123")).toBe(
      "https://www.youtube.com/watch?v=abc123",
    );
    expect(canonicalGeminiVideoUrl("https://www.youtube.com/watch?v=xyz")).toBe(
      "https://www.youtube.com/watch?v=xyz",
    );
  });

  it("explains when a platform needs another path", () => {
    expect(geminiVideoSupport("https://www.tiktok.com/@a/video/123").supported).toBe(false);
    expect(geminiVideoSupport("https://www.tiktok.com/@a/video/123").reason).toMatch(/upload path/i);
    expect(geminiVideoSupport("not a url").supported).toBe(false);
  });
});
