import { getProvider, loadConnections, type ProviderConnection } from "./providers";
import { AIError, parseJson } from "./ai";
import { computeCoverage, type Range } from "./intelligence";
import type { MomentKind, SceneDetection, TranscriptSegment, VideoCoverage, ViralMoment } from "./types";
import { uid } from "./utils";

/**
 * Gemini native video understanding.
 *
 * The Gemini API accepts public YouTube URLs and public HTTPS video URLs
 * directly as `file_data.file_uri` parts (YouTube support is in preview and
 * free of charge at the time of writing). That lets the browser analyse a
 * video with no server, no FFmpeg and no download — the honest $0 path.
 *
 * Docs: https://ai.google.dev/gemini-api/docs/video-understanding
 */

export const GEMINI_MODEL_PREFERENCE = [
  "gemini-flash-latest",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-2.5-flash",
];

const MODEL_CACHE = new Map<string, string>();

export function geminiConnection(): ProviderConnection | undefined {
  return loadConnections().find((c) => c.providerId === "gemini" && (c.apiKey?.trim() || c.mode === "proxy"));
}

function geminiBase(conn: ProviderConnection): string {
  return (conn.baseUrl?.trim() || getProvider("gemini").baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(
    /\/+$/,
    "",
  );
}

function keyHeaders(conn: ProviderConnection): Record<string, string> {
  return {
    "content-type": "application/json",
    ...(conn.apiKey ? { "x-goog-api-key": conn.apiKey } : {}),
  };
}

/** Rank a model id for general video/text work. Lower is better. */
export function rankGeminiModel(id: string): number {
  const name = id.replace(/^models\//, "").toLowerCase();
  if (!name.startsWith("gemini")) return 999;
  if (/(embedding|embed|tts|audio|image|imagen|vision-only|aqa)/.test(name)) return 998;
  if (/(thinking|exp)/.test(name)) return 500;
  let score = 100;
  if (name.includes("flash-lite")) score += 8;
  else if (name.includes("flash")) score += 0;
  else if (name.includes("pro")) score += 20;
  if (name.includes("latest")) score -= 12;
  if (name.includes("preview")) score += 3;
  const version = name.match(/(\d+)(?:\.(\d+))?/);
  if (version) {
    const major = Number(version[1]);
    const minor = Number(version[2] ?? 0);
    score -= Math.min(60, major * 10 + minor);
  }
  return score;
}

export function pickBestGeminiModel(ids: string[]): string | undefined {
  const usable = ids
    .map((id) => id.replace(/^models\//, ""))
    .filter((id) => id && !/(embedding|embed|tts|imagen|aqa)/.test(id));
  if (!usable.length) return undefined;
  return [...usable].sort((a, b) => rankGeminiModel(a) - rankGeminiModel(b))[0];
}

export async function listGeminiModels(conn: ProviderConnection): Promise<string[]> {
  const base = geminiBase(conn);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(`${base}/models?pageSize=200`, { headers: keyHeaders(conn), signal: controller.signal });
    if (!res.ok) {
      throw new AIError(`Gemini model list failed (${res.status}). ${await safeError(res)}`, res.status === 401 || res.status === 403 ? "auth" : "provider_error", "Gemini");
    }
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    return (data.models ?? [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => (m.name ?? "").replace(/^models\//, ""))
      .filter(Boolean);
  } finally {
    clearTimeout(timer);
  }
}

/** Resolve a working model: explicit setting → cached → discovered → known alias. */
export async function resolveGeminiModel(conn: ProviderConnection, explicit?: string): Promise<string> {
  if (explicit?.trim()) return explicit.trim();
  if (conn.model?.trim()) return conn.model.trim();
  const cacheKey = `${geminiBase(conn)}::${conn.apiKey?.slice(-6) ?? "proxy"}`;
  const cached = MODEL_CACHE.get(cacheKey);
  if (cached) return cached;
  try {
    const ids = await listGeminiModels(conn);
    const best = pickBestGeminiModel(ids);
    if (best) {
      MODEL_CACHE.set(cacheKey, best);
      return best;
    }
  } catch {
    /* fall back to the documented alias below */
  }
  return GEMINI_MODEL_PREFERENCE[0];
}

async function safeError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const body = JSON.parse(text) as { error?: { message?: string } };
      if (body.error?.message) return body.error.message.slice(0, 300);
    } catch {
      /* not JSON */
    }
    return text.slice(0, 240);
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------ */
/* URL acceptance                                                      */
/* ------------------------------------------------------------------ */

const PRIVATE_HOST = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|\[?::1\]?|.*\.local)$/i;

function isPrivateIPv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127 || a === 0;
}

/** Direct media URLs Gemini can fetch itself (public HTTPS, ≤15 MB). */
export function isDirectVideoUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    if (PRIVATE_HOST.test(url.hostname) || isPrivateIPv4(url.hostname)) return false;
    return /\.(mp4|mov|webm|m4v|mpeg|mpg|avi|flv|wmv|3gp)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

export function isYouTubeUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
    return ["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(host);
  } catch {
    return false;
  }
}

/** The URL we hand to Gemini: canonical YouTube watch URL or the direct media link. */
export function canonicalGeminiVideoUrl(raw: string): string | undefined {
  if (isYouTubeUrl(raw)) {
    try {
      const url = new URL(raw);
      const id =
        url.hostname === "youtu.be"
          ? url.pathname.slice(1).split("/")[0]
          : url.pathname.startsWith("/shorts/") || url.pathname.startsWith("/live/") || url.pathname.startsWith("/embed/")
            ? url.pathname.split("/")[2]
            : url.searchParams.get("v");
      if (!id) return undefined;
      return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
    } catch {
      return undefined;
    }
  }
  if (isDirectVideoUrl(raw)) return raw;
  return undefined;
}

export function geminiVideoSupport(raw: string): { supported: boolean; reason?: string; kind?: "youtube" | "direct" } {
  if (isYouTubeUrl(raw)) return { supported: true, kind: "youtube" };
  if (isDirectVideoUrl(raw)) return { supported: true, kind: "direct" };
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") {
      return { supported: false, reason: "Gemini video understanding needs a public https link." };
    }
  } catch {
    return { supported: false, reason: "That is not a valid URL." };
  }
  return {
    supported: false,
    reason:
      "Gemini can read public YouTube links and direct video files. This platform needs the upload path or the optional processing service.",
  };
}

/* ------------------------------------------------------------------ */
/* Video analysis                                                      */
/* ------------------------------------------------------------------ */

export interface GeminiVideoAnalysis {
  title?: string;
  language?: string;
  durationSeconds?: number;
  summary?: string;
  segments: TranscriptSegment[];
  scenes: SceneDetection[];
  moments: ViralMoment[];
  model: string;
  usage?: { promptTokens?: number; candidatesTokens?: number; totalTokens?: number };
  truncated: boolean;
}

const VIDEO_PROMPT = `Watch this entire video and return ONLY a JSON object with this exact shape:

{
  "title": "the video's real title if visible, else a short descriptive title",
  "language": "BCP-47 code of the spoken language",
  "duration_seconds": <number, the video's total length>,
  "summary": "3-5 sentences describing what actually happens and what is said",
  "transcript": [
    { "start": <seconds>, "end": <seconds>, "text": "verbatim-ish speech for this span" }
  ],
  "scenes": [
    { "start": <seconds>, "end": <seconds>, "label": "what happens on screen", "description": "visual detail" }
  ],
  "moments": [
    { "start": <seconds>, "end": <seconds>, "kind": "hook|statement|emotion|question|surprise|conclusion|clip", "quote": "exact words or a precise description of the moment", "why": "why this moment holds attention" }
  ]
}

Rules:
- Timestamps are seconds from the start. Cover the WHOLE video, not just the first minute.
- Transcript spans should be 2-12 seconds each and in chronological order. Do not invent speech: if a part has no discernible speech, skip it.
- Include every clearly spoken sentence. If the video is longer than you can transcribe in full, transcribe as much as possible from the start and say so in "summary".
- "scenes" = 4-12 real visual beats. "moments" = the 6-12 most interesting moments: hooks, strong statements, emotional beats, questions, surprises, conclusions and self-contained clip candidates.
- Never claim audience numbers, views or virality. Describe the content only.`;

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
}

function normaliseAiMoments(raw: unknown): ViralMoment[] {
  if (!Array.isArray(raw)) return [];
  const allowed: MomentKind[] = ["hook", "statement", "emotion", "question", "surprise", "conclusion", "clip"];
  return raw
    .map((item) => item as Partial<ViralMoment>)
    .filter((item) => Number.isFinite(Number(item.start)) && String(item.quote ?? "").trim())
    .map((item) => {
      const start = Math.max(0, Number(item.start) || 0);
      const end = Math.max(start + 1, Number(item.end) || start + 8);
      return {
        id: uid("mom"),
        start,
        end,
        kind: allowed.includes(item.kind as MomentKind) ? (item.kind as MomentKind) : "statement",
        quote: String(item.quote ?? "").trim(),
        why: String(item.why ?? "").trim() || "Identified by the video model.",
        source: "ai" as const,
        score: 70,
      };
    })
    .sort((a, b) => a.start - b.start)
    .slice(0, 16);
}

function normaliseSegments(raw: unknown): { segments: TranscriptSegment[]; truncated: boolean } {
  if (!Array.isArray(raw)) return { segments: [], truncated: false };
  const segments = raw
    .map((item) => item as Partial<TranscriptSegment>)
    .map((item) => ({
      start: Math.max(0, Number(item.start) || 0),
      end: Math.max((Number(item.start) || 0) + 0.5, Number(item.end) || (Number(item.start) || 0) + 4),
      text: String(item.text ?? "").trim(),
    }))
    .filter((item) => item.text.length > 0)
    .sort((a, b) => a.start - b.start);
  return { segments, truncated: segments.length >= 400 };
}

/**
 * Analyse a public video with Gemini's native video understanding.
 * Works without any server: the browser calls the Gemini API directly with
 * the user's own key.
 */
export async function analyseVideoWithGemini(opts: {
  url: string;
  model?: string;
  maxOutputTokens?: number;
  onStatus?: (message: string) => void;
}): Promise<{ analysis: GeminiVideoAnalysis; coverage: VideoCoverage; provider: string }> {
  const conn = geminiConnection();
  if (!conn) {
    throw new AIError("Connect a Google Gemini API key in AI Providers to use video understanding.", "no_provider");
  }
  if (conn.mode === "proxy" && !conn.apiKey) {
    throw new AIError(
      "Gemini video understanding runs from the browser with your key. Switch the Gemini connection to direct mode.",
      "no_proxy",
    );
  }
  const fileUri = canonicalGeminiVideoUrl(opts.url);
  if (!fileUri) {
    throw new AIError(geminiVideoSupport(opts.url).reason ?? "This link cannot be sent to Gemini.", "unsupported_url");
  }

  opts.onStatus?.("Finding an available Gemini model");
  const model = await resolveGeminiModel(conn, opts.model);
  const base = geminiBase(conn);
  const body = JSON.stringify({
    contents: [
      {
        role: "user",
        parts: [{ file_data: { file_uri: fileUri } }, { text: VIDEO_PROMPT }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: opts.maxOutputTokens ?? 8192,
      responseMimeType: "application/json",
    },
  });

  const call = async (): Promise<GeminiResponse> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300_000);
    try {
      const res = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: keyHeaders(conn),
        body,
        signal: controller.signal,
      });
      if (!res.ok) {
        const detail = await safeError(res);
        if (res.status === 401 || res.status === 403) {
          throw new AIError(`Gemini rejected the key: ${detail}`, "auth", "Gemini");
        }
        if (res.status === 429) {
          throw new AIError(`Gemini quota reached: ${detail}`, "rate_limit", "Gemini");
        }
        if (res.status === 400 && /(video|duration|too long|not supported|unavailable)/i.test(detail)) {
          throw new AIError(`Gemini could not read this video: ${detail}`, "video_unavailable", "Gemini");
        }
        throw new AIError(`Gemini ${res.status}: ${detail}`, "provider_error", "Gemini");
      }
      return (await res.json()) as GeminiResponse;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new AIError("Gemini took too long to read this video. Try a shorter video.", "timeout", "Gemini");
      }
      if (err instanceof TypeError) {
        throw new AIError(
          "The browser could not reach Gemini (network or CORS). Connect the Worker proxy or check your connection.",
          "network",
          "Gemini",
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  opts.onStatus?.("Gemini is watching the video");
  let data: GeminiResponse;
  try {
    data = await call();
  } catch (err) {
    if (err instanceof AIError && err.code === "rate_limit") {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      data = await call();
    } else {
      throw err;
    }
  }

  if (data.promptFeedback?.blockReason) {
    throw new AIError(`Gemini blocked this video (${data.promptFeedback.blockReason}).`, "blocked", "Gemini");
  }
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((part) => part.text ?? "").join("").trim();
  if (!text) {
    throw new AIError(
      data.candidates?.[0]?.finishReason
        ? `Gemini stopped before answering (${data.candidates[0].finishReason}). Try a shorter video.`
        : "Gemini returned an empty response for this video.",
      "empty",
      "Gemini",
    );
  }

  const parsed = parseJson<{
    title?: string;
    language?: string;
    duration_seconds?: number;
    summary?: string;
    transcript?: unknown;
    scenes?: unknown;
    moments?: unknown;
  }>(text);

  const { segments, truncated } = normaliseSegments(parsed.transcript);
  if (!segments.length) {
    throw new AIError(
      "Gemini returned no transcript for this video. It may be music-only, private or unavailable in your region.",
      "empty_transcript",
      "Gemini",
    );
  }

  const duration = Number(parsed.duration_seconds);
  const lastEnd = segments.reduce((max, segment) => Math.max(max, segment.end), 0);
  const total = Number.isFinite(duration) && duration > 0 ? duration : lastEnd;
  const ranges: Range[] = segments.map((segment) => ({ start: segment.start, end: segment.end }));
  const coverage = computeCoverage(
    ranges,
    total,
    `Gemini video understanding (${model})${Number.isFinite(duration) && duration > 0 ? ", AI-reported duration" : ", transcript span"}`,
    [
      ...(!Number.isFinite(duration) || duration <= 0
        ? ["The video duration was not reported, so coverage is measured against the last transcript timestamp."]
        : []),
      ...(truncated ? ["The model hit its transcript limit; the end of a long video may be under-covered."] : []),
      ...(total > 0 && lastEnd < total - 10
        ? ["The transcript ends before the video does. Remaining time may be music, silence or visuals without speech."]
        : []),
    ],
  );

  const scenes: SceneDetection[] = Array.isArray(parsed.scenes)
    ? (parsed.scenes as Array<Partial<SceneDetection>>)
        .filter((scene) => Number.isFinite(Number(scene.start)))
        .map((scene, index) => ({
          start: Math.max(0, Number(scene.start) || 0),
          end: Math.max((Number(scene.start) || 0) + 1, Number(scene.end) || (Number(scene.start) || 0) + 5),
          label: String(scene.label ?? `Scene ${index + 1}`).slice(0, 160),
        }))
        .sort((a, b) => a.start - b.start)
        .slice(0, 20)
    : [];

  return {
    analysis: {
      title: parsed.title,
      language: parsed.language,
      durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : undefined,
      summary: parsed.summary,
      segments,
      scenes,
      moments: normaliseAiMoments(parsed.moments),
      model,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount,
        candidatesTokens: data.usageMetadata?.candidatesTokenCount,
        totalTokens: data.usageMetadata?.totalTokenCount,
      },
      truncated,
    },
    coverage,
    provider: `Gemini · ${model}`,
  };
}

/** Chat with an already-analysed video using the transcript we stored. */
export async function askAboutVideoUrl(opts: {
  url: string;
  question: string;
  model?: string;
}): Promise<{ answer: string; model: string }> {
  const conn = geminiConnection();
  if (!conn) throw new AIError("Connect a Google Gemini API key first.", "no_provider");
  const fileUri = canonicalGeminiVideoUrl(opts.url);
  if (!fileUri) throw new AIError("This video cannot be sent to Gemini.", "unsupported_url");
  const model = await resolveGeminiModel(conn, opts.model);
  const res = await fetch(`${geminiBase(conn)}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: keyHeaders(conn),
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { file_data: { file_uri: fileUri } },
            {
              text: `${opts.question}\n\nAnswer from the video's actual content. Cite timestamps as [MM:SS]. If the video does not show or say it, say so plainly.`,
            },
          ],
        },
      ],
      generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
    }),
  });
  if (!res.ok) throw new AIError(`Gemini ${res.status}: ${await safeError(res)}`, "provider_error", "Gemini");
  const data = (await res.json()) as GeminiResponse;
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("").trim();
  if (!text) throw new AIError("Gemini returned an empty answer.", "empty", "Gemini");
  return { answer: text, model };
}
