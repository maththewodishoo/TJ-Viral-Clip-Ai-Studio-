import { chat, parseJson, AIError } from "./ai";
import type { ProviderId } from "./providers";
import type {
  CoverageGap,
  FrameSample,
  SceneDetection,
  TranscriptSegment,
  VideoCoverage,
} from "./types";

/* ------------------------------------------------------------------ */
/* Coverage maths — pure, deterministic and unit-tested                */
/* ------------------------------------------------------------------ */

export interface Range {
  start: number;
  end: number;
}

/** Merge overlapping/adjacent ranges and drop empty or invalid ones. */
export function mergeRanges(ranges: Range[]): Range[] {
  const valid = ranges
    .map((r) => ({ start: Math.max(0, Number(r.start) || 0), end: Math.max(0, Number(r.end) || 0) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const range of valid) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end + 0.01) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** Gaps between covered ranges inside 0..totalSeconds (min 1 second to be reported). */
export function coverageGaps(ranges: Range[], totalSeconds: number): CoverageGap[] {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return [];
  const merged = mergeRanges(ranges);
  const gaps: CoverageGap[] = [];
  let cursor = 0;
  for (const range of merged) {
    const start = Math.min(range.start, totalSeconds);
    if (start - cursor >= 1) gaps.push({ start: cursor, end: start });
    cursor = Math.max(cursor, Math.min(range.end, totalSeconds));
  }
  if (totalSeconds - cursor >= 1) gaps.push({ start: cursor, end: totalSeconds });
  return gaps;
}

/**
 * Real processing coverage: how much of the video the pipeline actually covered.
 * This is never a prediction of reach or virality.
 */
export function computeCoverage(
  ranges: Range[],
  totalSeconds: number,
  method: string,
  warnings: string[] = [],
): VideoCoverage {
  const total = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : 0;
  const clipped = mergeRanges(
    ranges.map((r) => ({ start: Math.min(r.start, total || r.end), end: Math.min(r.end, total || r.end) })),
  );
  const analysed = clipped.reduce((sum, r) => sum + Math.max(0, r.end - r.start), 0);
  const percent = total > 0 ? Math.min(100, Math.round((analysed / total) * 100)) : 0;
  return {
    analysedSeconds: Math.round(analysed * 10) / 10,
    totalSeconds: Math.round(total * 10) / 10,
    percent,
    method,
    gaps: coverageGaps(ranges, total),
    warnings,
  };
}

/** Coverage derived from a transcript: spoken audio actually transcribed. */
export function transcriptionCoverage(
  segments: TranscriptSegment[],
  duration: number | undefined,
  method = "Speech transcription",
): VideoCoverage {
  const lastEnd = segments.reduce((max, s) => Math.max(max, s.end), 0);
  const total = duration && duration > 0 ? duration : lastEnd;
  const warnings: string[] = [];
  if (!duration) warnings.push("The video duration was unavailable, so coverage is measured against the last transcript timestamp.");
  if (total > 0 && lastEnd < total - 5) {
    warnings.push("The transcript ends before the video does. Remaining time may be music, silence or unprocessed footage.");
  }
  return computeCoverage(segments, total, method, warnings);
}

/* ------------------------------------------------------------------ */
/* Optional external processor (yt-dlp + FFmpeg + Whisper)             */
/* ------------------------------------------------------------------ */

export interface ProcessorCapabilities {
  ok: boolean;
  engine: string;
  version?: string;
  features: string[];
}

export interface ProcessorResult {
  source?: {
    title?: string;
    duration?: number;
    thumbnail?: string;
    author?: string;
    platform?: string;
    url?: string;
  };
  captions?: { language?: string; segments?: TranscriptSegment[]; source?: string };
  scenes?: SceneDetection[];
  frames?: FrameSample[];
  coverage?: Partial<VideoCoverage>;
  engine?: string;
  warnings?: string[];
}

export function normaliseProcessorBase(base?: string): string | undefined {
  const trimmed = base?.trim();
  if (!trimmed) return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.replace(/\/+$/, "");
}

/** Probe an external processor; returns null when it is unreachable. */
export async function probeProcessor(base?: string): Promise<ProcessorCapabilities | null> {
  const root = normaliseProcessorBase(base);
  if (!root) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${root}/health`, { signal: controller.signal, headers: { accept: "application/json" } });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ProcessorCapabilities>;
    return {
      ok: Boolean(data.ok ?? true),
      engine: data.engine ?? "processor",
      version: data.version,
      features: Array.isArray(data.features) ? data.features : [],
    };
  } catch {
    return null;
  }
}

/**
 * Ask the processor to download, transcode, extract frames/captions and
 * transcribe. Cloudflare Workers cannot run this stack, so it is a separate
 * HTTP service (see services/processor).
 */
export async function analyseWithProcessor(
  opts: { base?: string; url: string; maxSeconds?: number; transcribe?: boolean },
): Promise<{ result: ProcessorResult; coverage: VideoCoverage }> {
  const root = normaliseProcessorBase(opts.base);
  if (!root) {
    throw new AIError(
      "No video processing service is configured. Add its URL in Settings — the browser cannot run yt-dlp or FFmpeg.",
      "no_processor",
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 240_000);
  try {
    const res = await fetch(`${root}/analyse`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        url: opts.url,
        max_seconds: opts.maxSeconds ?? 600,
        transcribe: opts.transcribe ?? true,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      throw new AIError(`Processing service responded ${res.status}: ${detail.slice(0, 240)}`, "processor_error");
    }
    const result = (await res.json()) as ProcessorResult;
    const segments = result.captions?.segments ?? [];
    const scenes = result.scenes ?? [];
    const duration = result.source?.duration ?? 0;
    const warnings = [...(result.warnings ?? [])];
    if (!segments.length) warnings.push("The processor returned no transcript segments.");
    if (duration && result.source?.duration && opts.maxSeconds && duration > opts.maxSeconds) {
      warnings.push(`The processor was capped at ${opts.maxSeconds}s, so longer videos report partial coverage.`);
    }
    const coverage =
      duration > 0 && segments.length
        ? computeCoverage(segments, duration, `Processor (${result.engine ?? "yt-dlp + FFmpeg + Whisper"})`, warnings)
        : computeCoverage(
            scenes.length ? scenes : segments,
            duration || segments.reduce((m, s) => Math.max(m, s.end), 0),
            `Scenes only (${result.engine ?? "processor"})`,
            warnings,
          );
    return { result, coverage };
  } catch (err) {
    if (err instanceof AIError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AIError("The processing service timed out. Try a shorter video or check the service logs.", "timeout");
    }
    throw new AIError(
      "The processing service could not be reached. Check its URL and that it allows requests from this origin (CORS).",
      "network",
    );
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Chat with an analysed video                                         */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "was", "were", "what",
  "does", "did", "do", "how", "why", "when", "where", "who", "this", "that", "it", "he", "she", "they",
  "about", "with", "video", "say", "says", "said", "tell", "me", "can", "you", "i",
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/**
 * Pick the transcript segments most relevant to a question, so long videos
 * fit the model context and answers keep real timestamps.
 */
export function selectRelevantSegments(
  question: string,
  segments: TranscriptSegment[],
  limit = 40,
): TranscriptSegment[] {
  const query = words(question);
  if (!query.length) return segments.slice(0, limit);
  const scored = segments.map((segment, index) => {
    const haystack = segment.text.toLowerCase();
    let score = 0;
    for (const word of query) {
      if (haystack.includes(word)) score += 2;
      if (new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(haystack)) score += 1;
    }
    return { segment, index, score };
  });
  const matches = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  const chosen = (matches.length ? matches : scored).slice(0, limit);
  // Restore chronological order so the model reads a coherent conversation.
  return chosen.sort((a, b) => a.index - b.index).map((s) => s.segment);
}

export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export interface VideoChatReply {
  answer: string;
  provider: string;
  usedSegments: TranscriptSegment[];
}

export async function chatWithVideo(
  question: string,
  ctx: {
    title: string;
    platform?: string;
    segments: TranscriptSegment[];
    summary?: string;
    coverage?: VideoCoverage;
    cloudApiBase?: string;
    providerId?: ProviderId;
  },
): Promise<VideoChatReply> {
  const used = selectRelevantSegments(question, ctx.segments, 50);
  const transcript = used.map((s) => `[${formatTimestamp(s.start)}] ${s.text}`).join("\n");
  const coverageNote = ctx.coverage
    ? `Only ${ctx.coverage.percent}% of the video (${Math.round(ctx.coverage.analysedSeconds)}s of ${Math.round(
        ctx.coverage.totalSeconds,
      )}s) was processed. If the answer is not in the transcript, say the analysed portion does not contain it instead of guessing.`
    : "";
  const result = await chat({
    feature: "analysis",
    system:
      "You answer questions about a video using only the supplied transcript. Cite the timestamp for every factual claim in the form [mm:ss]. If the transcript does not contain the answer, say so plainly. Never invent quotes.",
    prompt: `Video: ${ctx.title}${ctx.platform ? ` (${ctx.platform})` : ""}
${ctx.summary ? `Existing summary: ${ctx.summary}\n` : ""}${coverageNote}
Transcript segments:
${transcript}

Question: ${question}`,
    temperature: 0.3,
    maxTokens: 1200,
    cloudApiBase: ctx.cloudApiBase,
    providerId: ctx.providerId,
  });
  return { answer: result.text.trim(), provider: result.provider, usedSegments: used };
}

/** Produce a coverage-aware summary of what the video actually contains. */
export async function summariseVideo(
  segments: TranscriptSegment[],
  meta: { title: string; duration?: number; coverage?: VideoCoverage },
  opts: { cloudApiBase?: string; providerId?: ProviderId } = {},
): Promise<{ summary: string; provider: string }> {
  const transcript = segments.map((s) => `[${formatTimestamp(s.start)}] ${s.text}`).join("\n").slice(0, 50000);
  const result = await chat({
    feature: "analysis",
    system:
      "You summarise video transcripts precisely. Describe what is actually said and shown. Never claim to have seen visuals you were not given.",
    prompt: `Summarise this video in 4-6 sentences, then list the 3-6 key beats with timestamps.

Title: ${meta.title}
Duration: ${meta.duration ? Math.round(meta.duration) : "unknown"} seconds
Processed coverage: ${meta.coverage ? `${meta.coverage.percent}%` : "transcript only"}

Transcript:
${transcript}

Return JSON: {"summary":"...","beats":[{"timecode":"00:00","point":"..."}]}`,
    json: true,
    temperature: 0.4,
    maxTokens: 1400,
    cloudApiBase: opts.cloudApiBase,
    providerId: opts.providerId,
  });
  const parsed = parseJson<{ summary?: string; beats?: Array<{ timecode?: string; point?: string }> }>(result.text);
  const beats = (parsed.beats ?? [])
    .filter((b) => b.point)
    .map((b) => `${b.timecode ?? ""} ${b.point}`.trim())
    .join("\n");
  const summary = [parsed.summary ?? "No summary returned.", beats ? `Key beats:\n${beats}` : ""]
    .filter(Boolean)
    .join("\n\n");
  return { summary, provider: result.provider };
}
