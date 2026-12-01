import { chat, parseJson } from "./ai";
import { formatTimestamp } from "./intelligence";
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

export async function generateTimedScripts(
  input: ScriptInput & { improvedHook?: string },
  opts: ContentOpts = {},
): Promise<{ scripts: TimedScript[]; provider: string }> {
  const transcript = input.transcriptText ?? transcriptBlock(input.segments);
  const { data, provider } = await structured<{
    scripts?: Array<{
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
    }>;
  }>(
    `Write two complete, shootable scripts about the same idea: one 30 seconds long, one 45 seconds long.
Idea source (keep the facts, change the wording):
${transcript}
${input.improvedHook ? `Preferred hook direction: ${input.improvedHook}` : ""}

Budget the narration using these targets at ${WORDS_PER_MINUTE} words per minute:
- 30-second script: about ${wordsForDuration(30)} spoken words.
- 45-second script: about ${wordsForDuration(45)} spoken words.

Each script needs: a powerful hook, narration, scene breakdown, on-screen text, suggested sound, editing instruction, strong ending and a call to action.
Return JSON:
{"scripts":[{"seconds":30,"hook":"...","narration":"full spoken narration","scenes":[{"timecode":"0-3s","visual":"...","narration":"words in this scene","onScreenText":"...","sound":"...","editing":"..."}],"ending":"...","cta":"..."},
{"seconds":45, ...}]}
Respect the word budget: going far over it breaks the runtime.`,
    opts,
    3600,
  );

  const scripts = (data.scripts ?? [])
    .map((raw) => {
      const seconds = Number(raw.seconds) === 45 ? 45 : 30;
      const scenes = (raw.scenes ?? []).map((scene) => ({
        timecode: scene.timecode ?? "",
        visual: scene.visual ?? "",
        narration: scene.narration ?? "",
        onScreenText: scene.onScreenText ?? "",
        sound: scene.sound ?? "",
        editing: scene.editing ?? "",
      }));
      const narration =
        raw.narration ??
        [raw.hook, ...scenes.map((s) => s.narration), raw.ending].filter(Boolean).join(" ");
      const wordCount = countWords(narration);
      const script: TimedScript = {
        seconds: seconds as 30 | 45,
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
      return script;
    })
    .sort((a, b) => a.seconds - b.seconds);

  return { scripts, provider };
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

  const parts = [
    `1. ORIGINAL TRANSCRIPT\n\n${pkg.transcript}`,
    `2. ORIGINAL SCRIPT\n\n${pkg.originalScript}`,
    `3. IMPROVED SCRIPT\n\n${pkg.improvedScript.fullText}`,
    `4. ALTERNATIVE HOOKS\n\n${pkg.hooks
      .map((h, i) => `${i + 1}. ${h.hook}${h.why ? `\n   Why: ${h.why}` : ""}`)
      .join("\n")}`,
    ...pkg.timed.map((script, i) => `${5 + i}. ${script.seconds}-SECOND SCRIPT\n\n${script.fullText}`),
    `7. VIRAL SCRIPT BATTLE\n\nOriginal score: ${pkg.battle.original.total}/100\nAI-improved score: ${
      pkg.battle.improved.total
    }/100\nStronger version: ${pkg.battle.winner === "tie" ? "Too close to call" : pkg.battle.winner === "improved" ? "AI-improved script" : "Original script"}\n\nWhy:\n${pkg.battle.reasons
      .map((r) => `- ${r}`)
      .join("\n")}\n\n${pkg.battle.disclaimer}`,
    `8. SCENE BREAKDOWN\n\n${pkg.scenes
      .map((s) => `Scene ${s.index} (${s.timecode})\n  Narration: ${s.narration}\n  Image: ${s.image.text.replace(/\n/g, "\n  ")}\n  Video: ${s.video.text.replace(/\n/g, "\n  ")}`)
      .join("\n\n")}`,
    `9. IMAGE GENERATION PROMPTS\n\n${pkg.scenes.map((s) => `Scene ${s.index}:\n${s.image.text}`).join("\n\n")}`,
    `10. VIDEO GENERATION PROMPTS\n\n${pkg.scenes.map((s) => `Scene ${s.index}:\n${s.video.text}`).join("\n\n")}`,
    `11. VOICEOVER INSTRUCTIONS\n\n${pkg.voiceoverNotes}`,
    `12. CAPTIONS\n\n${pkg.captions}`,
    `13. HASHTAGS\n\n${pkg.hashtags.join(" ")}`,
    `14. SOCIAL DESCRIPTION\n\n${pkg.description}`,
    `15. CALL TO ACTION\n\n${pkg.cta}`,
  ];
  return sections.join("\n") + divider + parts.join(divider);
}

export interface PackageInput {
  title: string;
  sourceUrl?: string;
  platform?: string;
  duration?: number;
  segments: TranscriptSegment[];
  coverage?: VideoCoverage;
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
  const total = 5;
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

  step("Writing 30s and 45s scripts", 3);
  const { scripts } = await generateTimedScripts(
    { title: input.title, platform: input.platform, segments: input.segments, improvedHook: improved.hook },
    opts,
  );
  if (scripts.length < 2) warnings.push("The model did not return both a 30-second and a 45-second script.");

  step("Designing scenes and prompts", 4);
  const sceneSource = (scripts.find((s) => s.seconds === 30) ?? scripts[0])?.scenes ?? [];
  const { prompts } = await generateScenePrompts(
    {
      title: input.title,
      aspect: input.platform === "youtube" || input.platform === "facebook" ? "16:9" : "9:16",
      scenes: sceneSource.map((s) => ({ timecode: s.timecode, visual: s.visual, narration: s.narration })),
    },
    opts,
  );
  if (!prompts.length) warnings.push("No scene prompts were returned.");

  step("Generating hooks and publishing metadata", 5);
  const [{ hooks }, meta] = await Promise.all([
    generateHooksForPackage({ title: input.title, transcript, platform: input.platform }, opts),
    generateSocialMetadata({ title: input.title, transcript, platform: input.platform }, opts),
  ]);

  const pkg: ContentPackage = {
    id: uid("pkg"),
    title: input.title,
    sourceUrl: input.sourceUrl,
    transcript,
    originalScript,
    improvedScript: improved,
    hooks,
    timed: scripts,
    battle,
    scenes: prompts,
    voiceoverNotes: meta.voiceoverNotes,
    captions: meta.captions,
    hashtags: meta.hashtags,
    description: meta.description,
    cta: improved.cta || scripts[0]?.cta || "",
    coverage: input.coverage,
    createdAt: Date.now(),
    provider,
  };
  return { pkg, warnings };
}
