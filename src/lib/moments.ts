import type { MomentKind, TranscriptSegment, ViralMoment } from "./types";
import { uid } from "./utils";

/**
 * Transcript-grounded moment detection.
 *
 * Everything here is derived from the real transcript with transparent
 * heuristics, so the UI can label it "found in the transcript" instead of
 * pretending it is an engagement prediction. AI-judged moments are kept
 * separate and labelled `source: "ai"`.
 */

const CURIOSITY = /\b(but|however|actually|secret|nobody|never|mistake|wrong|biggest|worst|surprising|shocking|truth|problem|reason|why|how)\b/i;
const EMOTION = /\b(love|hate|afraid|fear|scared|cry|angry|amazing|terrible|incredible|shocked|excited|painful|hard|struggle|failed|failed|proud|grateful)\b/i;
const CONCLUSION = /\b(in conclusion|to sum up|the lesson|remember this|the key is|so the point|that'?s why|bottom line|takeaway)\b/i;
const NUMBERS = /(\d+([.,]\d+)?\s?(%|percent|dollars|bucks|k\b|million|billion|x\b))|(\$\s?\d+)/i;
const SURPRISE = /\b(turns out|it turns out|you won't believe|surprised me|didn'?t expect|plot twist|but here'?s)\b/i;

export function scoreSegmentText(text: string, index: number, total: number): { score: number; kinds: MomentKind[] } {
  const kinds: MomentKind[] = [];
  let score = 20;
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean).length;

  if (index === 0) {
    kinds.push("hook");
    score += 18;
  }
  if (trimmed.includes("?")) {
    kinds.push("question");
    score += 16;
  }
  if (CURIOSITY.test(trimmed)) {
    kinds.push("statement");
    score += 10;
  }
  if (EMOTION.test(trimmed)) {
    kinds.push("emotion");
    score += 14;
  }
  if (NUMBERS.test(trimmed)) score += 8;
  if (SURPRISE.test(trimmed)) {
    kinds.push("surprise");
    score += 18;
  }
  if (CONCLUSION.test(trimmed) || (total > 6 && index >= total - 2)) {
    kinds.push("conclusion");
    score += 12;
  }
  if (words >= 4 && words <= 32) score += 6;
  if (/^[A-Z0-9 ,.'"!?%$&-]+$/.test(trimmed) && trimmed.length > 4) score -= 6; // shouted captions

  return { score: Math.max(0, Math.min(100, score)), kinds: kinds.length ? kinds : ["statement"] };
}

function primaryKind(kinds: MomentKind[]): MomentKind {
  const priority: MomentKind[] = ["surprise", "hook", "question", "emotion", "conclusion", "statement"];
  return priority.find((kind) => kinds.includes(kind)) ?? "statement";
}

/** Find candidate moments (and 15-45s clip windows) in a transcript. */
export function detectTranscriptMoments(segments: TranscriptSegment[], limit = 12): ViralMoment[] {
  if (!segments.length) return [];
  const scored = segments.map((segment, index) => {
    const { score, kinds } = scoreSegmentText(segment.text, index, segments.length);
    return { segment, index, score, kind: primaryKind(kinds) };
  });

  const moments: ViralMoment[] = [];
  for (const item of [...scored].sort((a, b) => b.score - a.score)) {
    if (moments.length >= limit) break;
    if (moments.some((moment) => Math.abs(moment.start - item.segment.start) < 6)) continue;
    moments.push({
      id: uid("mom"),
      start: item.segment.start,
      end: item.segment.end,
      kind: item.kind,
      quote: item.segment.text,
      why:
        item.kind === "question"
          ? "Opens a question the viewer wants answered."
          : item.kind === "surprise"
            ? "Signals a reveal or unexpected turn."
            : item.kind === "emotion"
              ? "Contains emotional language that raises engagement."
              : item.kind === "hook"
                ? "Sets up the promise of the video in the first seconds."
                : item.kind === "conclusion"
                  ? "Delivers a takeaway or closing beat."
                  : "Clear, self-contained statement.",
      source: "transcript",
      score: item.score,
    });
  }

  // Add self-contained clip windows (~20-40s) built from consecutive speech.
  const clip = buildClipWindow(segments);
  if (clip) {
    moments.push({
      id: uid("mom"),
      start: clip.start,
      end: clip.end,
      kind: "clip",
      quote: clip.quote,
      why: `Self-contained ${Math.round(clip.end - clip.start)}s segment that starts and ends on a complete thought.`,
      source: "transcript",
      score: 65,
    });
  }

  return moments.sort((a, b) => a.start - b.start);
}

/** The densest 20-40s window of continuous speech. */
export function buildClipWindow(
  segments: TranscriptSegment[],
  target = 30,
  max = 45,
): { start: number; end: number; quote: string } | undefined {
  if (segments.length < 2) return undefined;
  let best: { start: number; end: number; quote: string; words: number } | undefined;
  for (let i = 0; i < segments.length; i += 1) {
    let end = segments[i].end;
    let words = segments[i].text.split(/\s+/).filter(Boolean).length;
    const quoteParts = [segments[i].text];
    for (let j = i + 1; j < segments.length; j += 1) {
      end = segments[j].end;
      if (end - segments[i].start > max) break;
      words += segments[j].text.split(/\s+/).filter(Boolean).length;
      quoteParts.push(segments[j].text);
      if (end - segments[i].start >= target) break;
    }
    const length = end - segments[i].start;
    if (length < 10) continue;
    if (!best || words > best.words) {
      best = { start: segments[i].start, end, quote: quoteParts.join(" "), words };
    }
  }
  return best ? { start: best.start, end: best.end, quote: best.quote } : undefined;
}

/** Merge transcript-found and AI-judged moments without duplicating beats. */
export function mergeMoments(transcriptMoments: ViralMoment[], aiMoments: ViralMoment[]): ViralMoment[] {
  const merged: ViralMoment[] = [...aiMoments.map((moment) => ({ ...moment }))];
  for (const moment of transcriptMoments) {
    const overlapping = merged.find(
      (candidate) => moment.start <= candidate.end + 2 && moment.end >= candidate.start - 2,
    );
    if (overlapping) {
      if (!overlapping.why.includes(moment.why)) overlapping.why = `${overlapping.why} ${moment.why}`.trim();
      continue;
    }
    merged.push(moment);
  }
  return merged.sort((a, b) => a.start - b.start).slice(0, 18);
}

export function momentLabel(kind: MomentKind): string {
  const labels: Record<MomentKind, string> = {
    hook: "Hook",
    statement: "Key statement",
    emotion: "Emotional beat",
    question: "Question",
    surprise: "Surprise",
    conclusion: "Conclusion",
    clip: "Clip candidate",
  };
  return labels[kind];
}
