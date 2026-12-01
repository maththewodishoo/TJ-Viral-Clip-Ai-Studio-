import { chat, parseJson } from "./ai";
import { formatTimestamp } from "./intelligence";
import { momentLabel } from "./moments";
import type { ProviderId } from "./providers";
import type {
  BattleScores,
  ContentPackage,
  HookIdea,
  ImagePromptParts,
  ImprovedScript,
  ScenePrompt,
  ScriptBattle,
  ScoreSheet,
  TimedScript,
  TranscriptSegment,
  ViralMoment,
  VideoPromptParts,
  VideoCoverage,
} from "./types";
import { uid } from "./utils";

export interface ContentOpts {
  cloudApiBase?: string;
  providerId?: ProviderId;
  brandVoice?: string;
}

const SYSTEM =
  "You are TJ Universal Video Intelligence AI — a senior short-form scriptwriter and content strategist. You rewrite for clarity, curiosity and retention. You never invent facts the transcript does not support, never guarantee virality and always return strict JSON only.";

async function structured<T>(prompt: string, opts: ContentOpts, maxTokens = 3000): Promise<{ data: T; provider: string }> {
  const result = await chat({
    feature: "analysis",
    system: `${SYSTEM}${opts.brandVoice ? `\nBrand voice: ${opts.brandVoice}` : ""}`,
    prompt,
    json: true,
    temperature: 0.8,
    maxTokens,
    cloudApiBase: opts.cloudApiBase,
    providerId: opts.providerId,
  });
  return { data: parseJson<T>(result.text), provider: result.provider };
}

/* ------------------------------------------------------------------ */
/* Speaking-time maths — pure and unit-tested                          */
/* ------------------------------------------------------------------ */

/** Average narration pace for energetic short-form voiceover. */
export const WORDS_PER_MINUTE = 155;

/** Every short-form length the studio generates. */
export const SCRIPT_LENGTHS = [15, 30, 45, 60, 90] as const;

export function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => /[a-z0-9']/i.test(word)).length;
}

export function wordsForDuration(seconds: number, wpm = WORDS_PER_MINUTE): number {
  return Math.max(1, Math.round((Math.max(0, seconds) * wpm) / 60));
}

export function estimateSeconds(text: string, wpm = WORDS_PER_MINUTE): number {
  return Math.round((countWords(text) / wpm) * 60 * 10) / 10;
}

/* ------------------------------------------------------------------ */
/* Viral Script Battle scoring                                         */
/* ------------------------------------------------------------------ */

export const BATTLE_DIMENSIONS: Array<{ key: keyof BattleScores; label: string; weight: number }> = [
  { key: "hook", label: "Hook strength", weight: 0.18 },
  { key: "retention", label: "Retention potential", weight: 0.16 },
  { key: "storytelling", label: "Storytelling", weight: 0.13 },
  { key: "clarity", label: "Clarity", weight: 0.1 },
  { key: "emotion", label: "Emotional engagement", weight: 0.11 },
  { key: "information", label: "Information value", weight: 0.08 },
  { key: "pacing", label: "Pacing", weight: 0.1 },
  { key: "shareability", label: "Shareability", weight: 0.08 },
  { key: "ending", label: "Ending strength", weight: 0.06 },
];

export function clampScore(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

export function normaliseScores(raw: Partial<BattleScores> | undefined): BattleScores {
  return BATTLE_DIMENSIONS.reduce((acc, dim) => {
    acc[dim.key] = clampScore(raw?.[dim.key]);
    return acc;
  }, {} as BattleScores);
}

/** Weighted 0-100 total from the nine battle dimensions. */
export function weightedBattleScore(scores: BattleScores): number {
  const total = BATTLE_DIMENSIONS.reduce((sum, dim) => sum + (scores[dim.key] ?? 0) * dim.weight, 0);
  return Math.round(total);
}

export function buildScoreSheet(raw: Partial<BattleScores> | undefined): ScoreSheet {
  const scores = normaliseScores(raw);
  return { scores, total: weightedBattleScore(scores) };
}

export function compareScoreSheets(original: ScoreSheet, improved: ScoreSheet): ScriptBattle["winner"] {
  const delta = improved.total - original.total;
  if (Math.abs(delta) <= 2) return "tie";
  return delta > 0 ? "improved" : "original";
}

const DISCLAIMER =
  "Scores are AI editorial estimates of script craft, not predictions of views, reach or virality. No audience data was measured.";

/* ------------------------------------------------------------------ */
/* Prompt formatting                                                   */
/* ------------------------------------------------------------------ */

export function formatImagePrompt(parts: ImagePromptParts): string {
  return [
    `Subject: ${parts.subject}`,
    `Environment: ${parts.environment}`,
    `Lighting: ${parts.lighting}`,
    `Camera angle & lens: ${parts.camera}`,
    `Composition: ${parts.composition}`,
    `Cinematic style: ${parts.cinematic}`,
    `Visual consistency: ${parts.consistency}`,
    `Aspect ratio: ${parts.aspect}`,
    `Negative prompt: ${parts.negative}`,
  ].join("\n");
}

export function formatVideoPrompt(parts: VideoPromptParts): string {
  return [
    `Subject movement: ${parts.subjectMovement}`,
    `Camera movement: ${parts.cameraMovement}`,
    `Scene transition: ${parts.transitions}`,
    `Motion intensity: ${parts.motionIntensity}`,
    `Duration: ${parts.duration}`,
    `Continuity: ${parts.continuity}`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Generators                                                          */
/* ------------------------------------------------------------------ */

export function transcriptBlock(segments: TranscriptSegment[], limit = 40000): string {
  return segments
    .map((s) => `[${formatTimestamp(s.start)}-${formatTimestamp(s.end)}] ${s.text}`)
    .join("\n")
    .slice(0, limit);
}

export interface ScriptInput {
  title: string;
  platform?: string;
  duration?: number;
  segments: TranscriptSegment[];
  transcriptText?: string;
}

export async function generateImprovedScript(
  input: ScriptInput,
  opts: ContentOpts = {},
): Promise<{ script: ImprovedScript; provider: string }> {
  const transcript = input.transcriptText ?? transcriptBlock(input.segments);
  const { data, provider } = await structured<{
    title?: string;
    audience?: string;
    originalWeaknesses?: string[];
    removedIntro?: string;
    hook?: string;
    beats?: Array<{ timecode?: string; narration?: string; visual?: string }>;
    ending?: string;
    cta?: string;
  }>(
    `Rewrite this video as a stronger, original ${input.duration ? `${Math.round(input.duration)}-second ` : ""}script.
Title: ${input.title}
Platform: ${input.platform ?? "TikTok"}

What the original actually says (transcript):
${transcript}

Rewrite rules:
- Preserve every important factual claim; add no facts that are not implied by the original.
- Identify the intended audience and name the weaknesses in the original hook.
- Remove throat-clearing intros and greetings; open on the strongest idea.
- Improve storytelling with a clear tension → payoff structure.
- Strengthen curiosity without clickbait the content cannot pay off.
- Raise emotional engagement honestly.
- End with a conclusion that lands, then a short CTA.

Return JSON:
{
 "title": "...",
 "audience": "who this is for",
 "originalWeaknesses": ["specific problems with the original hook/structure"],
 "removedIntro": "the part of the original that should be cut, quoted briefly",
 "hook": "new opening line, under 18 words",
 "beats": [{"timecode":"0-3s","narration":"exact words to say","visual":"what the viewer sees"}],
 "ending": "the closing beat",
 "cta": "one-sentence call to action"
}`,
    opts,
    3000,
  );

  const beats = (data.beats ?? [])
    .filter((b) => b.narration)
    .map((b) => ({ timecode: b.timecode ?? "", narration: String(b.narration), visual: b.visual }));
  const script: ImprovedScript = {
    title: data.title ?? input.title,
    audience: data.audience ?? "General audience",
    originalWeaknesses: data.originalWeaknesses ?? [],
    removedIntro: data.removedIntro ?? "",
    hook: data.hook ?? "",
    beats,
    ending: data.ending ?? "",
    cta: data.cta ?? "",
    fullText: [
      `HOOK — ${data.hook ?? ""}`,
      ...beats.map((b) => `${b.timecode} ${b.narration}${b.visual ? `\n   [visual] ${b.visual}` : ""}`),
      data.ending ? `ENDING — ${data.ending}` : "",
      data.cta ? `CTA — ${data.cta}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    provider,
  };
  return { script, provider };
}

export function originalScriptFromSegments(segments: TranscriptSegment[]): string {
  if (!segments.length) return "";
  return segments.map((s) => `[${formatTimestamp(s.start)}] ${s.text}`).join("\n");
}

export async function battleScripts(
  originalText: string,
  improvedText: string,
  meta: { title: string; platform?: string },
  opts: ContentOpts = {},
): Promise<ScriptBattle> {
  const { data, provider } = await structured<{
    original?: Partial<BattleScores>;
    improved?: Partial<BattleScores>;
    reasons?: string[];
  }>(
    `Score two versions of the same short-form video script for craft only.
Video: ${meta.title} (${meta.platform ?? "short-form"})

ORIGINAL SCRIPT:
${originalText.slice(0, 12000)}

AI-IMPROVED SCRIPT:
${improvedText.slice(0, 12000)}

Score each dimension 0-100 for EACH version, honestly and independently. Do not simply favour the rewrite.
Dimensions: hook, retention, storytelling, clarity, emotion, information, pacing, shareability, ending.
Return JSON: {"original":{...nine scores...},"improved":{...nine scores...},"reasons":["3-5 specific reasons for the score difference"]}`,
    opts,
    1800,
  );
  const original = buildScoreSheet(data.original);
  const improved = buildScoreSheet(data.improved);
  return {
    original,
    improved,
    winner: compareScoreSheets(original, improved),
    reasons: data.reasons ?? [],
    disclaimer: DISCLAIMER,
    provider,
  };
}

function normaliseScript(raw: {
  seconds?: number;
  hook?: string;
  narration?: string;
  scenes?: Array<{
    timecode?: string;
    visual?: string;
    narration?: string;
    onScreenText?: string;
    sound?: string;
    editing?: string;
  }>;
  ending?: string;
  cta?: string;
}, fallbackSeconds: number): TimedScript {
  const requested = Number(raw.seconds);
  const seconds = SCRIPT_LENGTHS.includes(requested as (typeof SCRIPT_LENGTHS)[number]) ? requested : fallbackSeconds;
  const scenes = (raw.scenes ?? []).map((scene) => ({
    timecode: scene.timecode ?? "",
    visual: scene.visual ?? "",
    narration: scene.narration ?? "",
    onScreenText: scene.onScreenText ?? "",
    sound: scene.sound ?? "",
    editing: scene.editing ?? "",
  }));
  const narration = raw.narration ?? [raw.hook, ...scenes.map((s) => s.narration), raw.ending].filter(Boolean).join(" ");
  const wordCount = countWords(narration);
  return {
    seconds,
    hook: raw.hook ?? "",
    narration,
    scenes,
    ending: raw.ending ?? "",
    cta: raw.cta ?? "",
    wordCount,
    estimatedSeconds: estimateSeconds(narration),
    fullText: [
      `${seconds}-SECOND SCRIPT`,
      `HOOK: ${raw.hook ?? ""}`,
      ...scenes.map(
        (s) =>
          `\n${s.timecode}\n  Visual: ${s.visual}\n  Narration: ${s.narration}\n  On-screen text: ${s.onScreenText}\n  Sound: ${s.sound}\n  Edit: ${s.editing}`,
      ),
      `\nENDING: ${raw.ending ?? ""}`,
      `CTA: ${raw.cta ?? ""}`,
      `\nWord count: ${wordCount} · Estimated read: ${estimateSeconds(narration)}s`,
    ].join("\n"),
  };
}

type RawTimedScript = Parameters<typeof normaliseScript>[0];

/**
 * Generate scripts for every requested length (15/30/45/60/90s by default).
 * Long sets are split into two model calls so the JSON stays inside output limits.
 */
export async function generateTimedScripts(
  input: ScriptInput & { improvedHook?: string; lengths?: number[] },
  opts: ContentOpts = {},
): Promise<{ scripts: TimedScript[]; provider: string; warnings: string[] }> {
  const transcript = input.transcriptText ?? transcriptBlock(input.segments);
  const lengths = (input.lengths?.length ? input.lengths : [...SCRIPT_LENGTHS])
    .filter((length) => SCRIPT_LENGTHS.includes(length as (typeof SCRIPT_LENGTHS)[number]))
    .sort((a, b) => a - b);
  const chunks: number[][] = [];
  for (let i = 0; i < lengths.length; i += 3) chunks.push(lengths.slice(i, i + 3));

  const warnings: string[] = [];
  const scripts: TimedScript[] = [];
  let provider = "";

  for (const chunk of chunks) {
    const budget = chunk
      .map((seconds) => `- ${seconds}-second script: about ${wordsForDuration(seconds)} spoken words.`)
      .join("\n");
    const { data, provider: usedProvider } = await structured<{ scripts?: RawTimedScript[] }>(
      `Write ${chunk.length} complete, shootable scripts about the same idea: ${chunk.join("s, ")}s versions.
Idea source (keep the facts, change the wording):
${transcript}
${input.improvedHook ? `Preferred hook direction: ${input.improvedHook}` : ""}

Budget the narration at ${WORDS_PER_MINUTE} words per minute:
${budget}

Each script needs: a powerful hook, narration, scene breakdown, on-screen text, suggested sound, editing instruction, strong ending and a call to action.
Return JSON:
{"scripts":[{"seconds":15,"hook":"...","narration":"full spoken narration","scenes":[{"timecode":"0-2s","visual":"...","narration":"words in this scene","onScreenText":"...","sound":"...","editing":"..."}],"ending":"...","cta":"..."}]}
Every requested length must appear exactly once. Respect the word budget: going far over it breaks the runtime.`,
      opts,
      3600,
    );
    provider = usedProvider || provider;
    const returned = (data.scripts ?? []).map((raw) => normaliseScript(raw, chunk[0]));
    for (const seconds of chunk) {
      const match = returned.find((script) => script.seconds === seconds);
      if (match) scripts.push(match);
      else warnings.push(`The model did not return a ${seconds}-second script.`);
    }
  }

  return { scripts: scripts.sort((a, b) => a.seconds - b.seconds), provider, warnings };
}

export async function generateScenePrompts(
  input: { title: string; scenes: Array<{ timecode: string; visual?: string; narration: string }>; aspect?: string },
  opts: ContentOpts = {},
): Promise<{ prompts: ScenePrompt[]; provider: string }> {
  const aspect = input.aspect ?? "9:16";
  const sceneList = input.scenes
    .map((s, i) => `${i + 1}. ${s.timecode} | narration: ${s.narration}${s.visual ? ` | visual: ${s.visual}` : ""}`)
    .join("\n");
  const { data, provider } = await structured<{
    scenes?: Array<{
      index?: number;
      timecode?: string;
      image?: Partial<ImagePromptParts>;
      video?: Partial<VideoPromptParts>;
    }>;
  }>(
    `Create image-generation and image-to-video prompts for every scene of this vertical video.
Video: ${input.title}
Aspect ratio: ${aspect}

Scenes:
${sceneList}

Each image prompt must describe: subject, environment, lighting, camera angle/lens, composition, cinematic appearance, visual consistency rule, aspect ratio ${aspect}, and a negative prompt.
Each video prompt must describe: subject movement, camera movement, scene transition, motion intensity, duration, continuity.
Prompts must match the narration of that scene and never ask for readable text inside the image.

Return JSON:
{"scenes":[{"index":1,"timecode":"0-3s","image":{"subject":"...","environment":"...","lighting":"...","camera":"...","composition":"...","cinematic":"...","consistency":"...","aspect":"${aspect}","negative":"..."},
"video":{"subjectMovement":"...","cameraMovement":"...","transitions":"...","motionIntensity":"...","duration":"4s","continuity":"..."}}]}`,
    opts,
    4000,
  );

  const prompts: ScenePrompt[] = (data.scenes ?? []).map((raw, i) => {
    const source = input.scenes[raw.index !== undefined ? Math.max(0, (raw.index ?? 1) - 1) : i] ?? input.scenes[i];
    const image: ImagePromptParts = {
      subject: raw.image?.subject ?? "",
      environment: raw.image?.environment ?? "",
      lighting: raw.image?.lighting ?? "",
      camera: raw.image?.camera ?? "",
      composition: raw.image?.composition ?? "",
      cinematic: raw.image?.cinematic ?? "",
      consistency: raw.image?.consistency ?? "Same presenter, wardrobe, palette and grade as the previous scene.",
      aspect: raw.image?.aspect ?? aspect,
      negative: raw.image?.negative ?? "text, watermark, logo, extra fingers, distorted face, low resolution",
      text: "",
    };
    image.text = formatImagePrompt(image);
    const video: VideoPromptParts = {
      subjectMovement: raw.video?.subjectMovement ?? "",
      cameraMovement: raw.video?.cameraMovement ?? "",
      transitions: raw.video?.transitions ?? "Cut on the narration beat.",
      motionIntensity: raw.video?.motionIntensity ?? "Moderate",
      duration: raw.video?.duration ?? "4s",
      continuity: raw.video?.continuity ?? "Keep subject identity and lighting consistent with the previous shot.",
      text: "",
    };
    video.text = formatVideoPrompt(video);
    return {
      id: uid("scene"),
      index: i + 1,
      timecode: raw.timecode ?? source?.timecode ?? "",
      narration: source?.narration ?? "",
      image,
      video,
    };
  });

  return { prompts, provider };
}

export async function generateHooksForPackage(
  input: { title: string; transcript: string; platform?: string },
  opts: ContentOpts = {},
): Promise<{ hooks: HookIdea[]; provider: string }> {
  const { data, provider } = await structured<{ hooks?: HookIdea[] }>(
    `Write 6 alternative opening hooks for this ${input.platform ?? "short-form"} video. Keep each under 18 words, truthful to the content.
Title: ${input.title}
Transcript:
${input.transcript.slice(0, 16000)}

Return JSON: {"hooks":[{"hook":"...","why":"why it earns the first 3 seconds","score":0-100}]}`,
    opts,
    1600,
  );
  return {
    hooks: (data.hooks ?? []).filter((h) => h.hook).slice(0, 6).map((h) => ({ ...h, score: clampScore(h.score) })),
    provider,
  };
}

export async function generateSocialMetadata(
  input: { title: string; transcript: string; platform?: string },
  opts: ContentOpts = {},
): Promise<{ hashtags: string[]; description: string; captions: string; voiceoverNotes: string; provider: string }> {
  const { data, provider } = await structured<{
    hashtags?: string[];
    description?: string;
    captions?: string;
    voiceoverNotes?: string;
  }>(
    `Create the publishing metadata for this short-form video.
Title: ${input.title}
Platform: ${input.platform ?? "TikTok"}
Transcript:
${input.transcript.slice(0, 12000)}

Return JSON:
{"hashtags":["#..."],"description":"2-3 sentence social description with a hook and CTA","captions":"caption/subtitle text, one line per short phrase, no timestamps","voiceoverNotes":"delivery instructions: pace, tone, emphasis, pauses"}
Hashtags: 5-8 relevant tags, no invented branded tags.`,
    opts,
    1600,
  );
  return {
    hashtags: (data.hashtags ?? []).filter(Boolean).slice(0, 10),
    description: data.description ?? "",
    captions: data.captions ?? "",
    voiceoverNotes: data.voiceoverNotes ?? "",
    provider,
  };
}

/* ------------------------------------------------------------------ */
/* Complete package assembly + copy payload                            */
/* ------------------------------------------------------------------ */

export function buildPackageText(pkg: ContentPackage): string {
  const divider = "\n\n" + "=".repeat(64) + "\n\n";
  const sections: string[] = [
    `TJ UNIVERSAL VIDEO INTELLIGENCE AI — COMPLETE CONTENT PACKAGE`,
    `Title: ${pkg.title}`,
    pkg.sourceUrl ? `Source: ${pkg.sourceUrl}` : "",
    pkg.coverage
      ? `Video analysed: ${Math.round(pkg.coverage.analysedSeconds)}s / ${Math.round(
          pkg.coverage.totalSeconds,
        )}s (${pkg.coverage.percent}% coverage via ${pkg.coverage.method})`
      : "",
    `Generated: ${new Date(pkg.createdAt).toLocaleString()}${pkg.provider ? ` · ${pkg.provider}` : ""}`,
  ].filter(Boolean);

  const numbered: string[] = [];
  const add = (title: string, body: string) => {
    numbered.push(`${numbered.length + 1}. ${title}\n\n${body}`);
  };

  add("ORIGINAL TRANSCRIPT", pkg.transcript);
  add("ORIGINAL SCRIPT", pkg.originalScript);
  add("IMPROVED SCRIPT", pkg.improvedScript.fullText);
  add(
    "ALTERNATIVE HOOKS",
    pkg.hooks.map((hook, index) => `${index + 1}. ${hook.hook}${hook.why ? `\n   Why: ${hook.why}` : ""}`).join("\n"),
  );
  if (pkg.moments?.length) {
    add(
      "KEY MOMENTS (from the transcript and video model)",
      pkg.moments
        .map(
          (moment) =>
            `[${formatMomentTime(moment.start)}-${formatMomentTime(moment.end)}] ${momentLabel(moment.kind)} (${
              moment.source === "transcript" ? "transcript" : "AI judgement"
            })\n  "${moment.quote}"\n  Why: ${moment.why}`,
        )
        .join("\n\n"),
    );
  }
  for (const script of pkg.timed) {
    add(`${script.seconds}-SECOND SCRIPT`, script.fullText);
  }
  add(
    "VIRAL SCRIPT BATTLE",
    `Original score: ${pkg.battle.original.total}/100\nAI-improved score: ${pkg.battle.improved.total}/100\nStronger version: ${
      pkg.battle.winner === "tie" ? "Too close to call" : pkg.battle.winner === "improved" ? "AI-improved script" : "Original script"
    }\n\nWhy:\n${pkg.battle.reasons.map((reason) => `- ${reason}`).join("\n")}\n\n${pkg.battle.disclaimer}`,
  );
  add(
    "SCENE BREAKDOWN",
    pkg.scenes
      .map(
        (scene) =>
          `Scene ${scene.index} (${scene.timecode})\n  Narration: ${scene.narration}\n  Image: ${scene.image.text.replace(/\n/g, "\n  ")}\n  Video: ${scene.video.text.replace(/\n/g, "\n  ")}`,
      )
      .join("\n\n"),
  );
  add("IMAGE GENERATION PROMPTS", pkg.scenes.map((scene) => `Scene ${scene.index}:\n${scene.image.text}`).join("\n\n"));
  add("VIDEO GENERATION PROMPTS", pkg.scenes.map((scene) => `Scene ${scene.index}:\n${scene.video.text}`).join("\n\n"));
  add("VOICEOVER INSTRUCTIONS", pkg.voiceoverNotes);
  add("CAPTIONS", pkg.captions);
  add("HASHTAGS", pkg.hashtags.join(" "));
  add("SOCIAL DESCRIPTION", pkg.description);
  if (pkg.platformDescriptions && Object.keys(pkg.platformDescriptions).length) {
    add(
      "PLATFORM DESCRIPTIONS",
      Object.entries(pkg.platformDescriptions)
        .map(([platformKey, value]) => `${platformLabel(platformKey)}:\n${value}`)
        .join("\n\n"),
    );
  }
  add("CALL TO ACTION", pkg.cta);

  return sections.join("\n") + divider + numbered.join(divider);
}

function formatMomentTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export const PACKAGE_PLATFORMS = [
  { id: "tiktok", label: "TikTok" },
  { id: "youtube-shorts", label: "YouTube Shorts" },
  { id: "instagram", label: "Instagram Reels" },
  { id: "facebook", label: "Facebook Reels" },
] as const;

function platformLabel(id: string): string {
  return PACKAGE_PLATFORMS.find((platform) => platform.id === id)?.label ?? id;
}

/** One description per short-form platform, following each platform's conventions. */
export async function generatePlatformDescriptions(
  input: { title: string; transcript: string; platforms?: string[] },
  opts: ContentOpts = {},
): Promise<{ descriptions: Record<string, string>; provider: string }> {
  const platforms = input.platforms?.length ? input.platforms : PACKAGE_PLATFORMS.map((platform) => platform.id);
  const { data, provider } = await structured<{ descriptions?: Record<string, string> }>(
    `Write a publishing description for each platform for this short-form video.
Title: ${input.title}

Transcript:
${input.transcript.slice(0, 12000)}

Platforms: ${platforms.join(", ")}

Rules:
- tiktok: 1-2 punchy sentences plus a question or CTA, 3-5 hashtags.
- youtube-shorts: a searchable first sentence plus context, 2-3 hashtags.
- instagram: the first 125 characters must work alone before "more", 5-8 hashtags.
- facebook: 1-2 conversational sentences, at most 2 hashtags.
No invented statistics, no fake urgency, no claims about performance.
Return JSON: {"descriptions":{"tiktok":"...","youtube-shorts":"...","instagram":"...","facebook":"..."}}`,
    opts,
    1800,
  );
  const descriptions: Record<string, string> = {};
  for (const platform of PACKAGE_PLATFORMS) {
    const value = data.descriptions?.[platform.id];
    if (typeof value === "string" && value.trim()) descriptions[platform.id] = value.trim();
  }
  return { descriptions, provider };
}

export interface PackageInput {
  title: string;
  sourceUrl?: string;
  platform?: string;
  duration?: number;
  segments: TranscriptSegment[];
  coverage?: VideoCoverage;
  moments?: ViralMoment[];
  lengths?: number[];
}

/**
 * Run the full pipeline. Each step reports progress so the UI is honest about
 * what is happening and partial failures never masquerade as success.
 */
export async function generateContentPackage(
  input: PackageInput,
  opts: ContentOpts & { onProgress?: (step: string, index: number, total: number) => void } = {},
): Promise<{ pkg: ContentPackage; warnings: string[] }> {
  const transcript = transcriptBlock(input.segments, 30000);
  if (!transcript.trim()) throw new Error("A transcript is required before generating a content package.");
  const warnings: string[] = [];
  const total = 6;
  const step = (label: string, index: number) => opts.onProgress?.(label, index, total);

  step("Rewriting the script", 1);
  const { script: improved, provider } = await generateImprovedScript(
    { title: input.title, platform: input.platform, duration: input.duration, segments: input.segments },
    opts,
  );

  step("Scoring the Viral Script Battle", 2);
  const originalScript = originalScriptFromSegments(input.segments);
  const battle = await battleScripts(
    originalScript,
    improved.fullText,
    { title: input.title, platform: input.platform },
    opts,
  );

  step("Writing the short-form scripts", 3);
  const timed = await generateTimedScripts(
    {
      title: input.title,
      platform: input.platform,
      segments: input.segments,
      improvedHook: improved.hook,
      lengths: input.lengths,
    },
    opts,
  );
  warnings.push(...timed.warnings);
  if (timed.scripts.length < 2) warnings.push("Fewer than two timed scripts were returned.");

  step("Designing scenes and prompts", 4);
  const sceneSource = (timed.scripts.find((script) => script.seconds === 30) ?? timed.scripts[0])?.scenes ?? [];
  const { prompts } = await generateScenePrompts(
    {
      title: input.title,
      aspect: input.platform === "youtube" || input.platform === "facebook" ? "16:9" : "9:16",
      scenes: sceneSource.map((scene) => ({ timecode: scene.timecode, visual: scene.visual, narration: scene.narration })),
    },
    opts,
  );
  if (!prompts.length) warnings.push("No scene prompts were returned.");

  step("Generating hooks and publishing metadata", 5);
  const [{ hooks }, meta, platforms] = await Promise.all([
    generateHooksForPackage({ title: input.title, transcript, platform: input.platform }, opts),
    generateSocialMetadata({ title: input.title, transcript, platform: input.platform }, opts),
    generatePlatformDescriptions({ title: input.title, transcript }, opts),
  ]);

  step("Assembling the package", 6);
  const pkg: ContentPackage = {
    id: uid("pkg"),
    title: input.title,
    sourceUrl: input.sourceUrl,
    transcript,
    originalScript,
    improvedScript: improved,
    hooks,
    timed: timed.scripts,
    battle,
    scenes: prompts,
    voiceoverNotes: meta.voiceoverNotes,
    captions: meta.captions,
    hashtags: meta.hashtags,
    description: meta.description,
    platformDescriptions: platforms.descriptions,
    moments: input.moments,
    cta: improved.cta || timed.scripts[0]?.cta || "",
    coverage: input.coverage,
    createdAt: Date.now(),
    provider,
  };
  if (!Object.keys(platforms.descriptions).length) warnings.push("No platform descriptions were returned.");
  return { pkg, warnings };
}
