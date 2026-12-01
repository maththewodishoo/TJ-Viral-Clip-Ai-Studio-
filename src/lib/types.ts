export type Platform =
  | "youtube"
  | "youtube-shorts"
  | "tiktok"
  | "instagram"
  | "facebook"
  | "x"
  | "vimeo"
  | "other";

export interface VideoMeta {
  title: string;
  platform: Platform;
  sourceUrl: string;
  thumbnail?: string;
  author?: string;
  duration?: number;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface Transcript {
  id: string;
  title: string;
  segments: TranscriptSegment[];
  language?: string;
  provider?: string;
  sourceUrl?: string;
  duration?: number;
  createdAt: number;
}

export interface HookIdea {
  hook: string;
  why: string;
  platform?: string;
  score?: number;
}

export interface ClipSuggestion {
  id: string;
  start: number;
  end: number;
  title: string;
  reason: string;
  caption: string;
}

export interface ViralityReport {
  summary: string;
  category: string;
  hookScore: number;
  retentionScore: number;
  emotionalTriggers: string[];
  curiosityGaps: string[];
  retentionTechniques: string[];
  audience: string;
  callToAction: string;
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  disclaimer: string;
}

export type ProjectStatus = "draft" | "transcribed" | "analysed" | "ready";

export interface Project {
  id: string;
  title: string;
  platform: Platform;
  kind: "analysis" | "script" | "image" | "storyboard" | "voiceover" | "social";
  sourceUrl?: string;
  thumbnail?: string;
  author?: string;
  duration?: number;
  status: ProjectStatus;
  transcriptId?: string;
  analysis?: ViralityReport;
  hooks?: HookIdea[];
  clips?: ClipSuggestion[];
  provider?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ScriptDoc {
  id: string;
  projectId?: string;
  title: string;
  format: "short" | "reel" | "long";
  hook?: string;
  body: string;
  cta?: string;
  platform?: Platform;
  createdAt: number;
}

export interface ImagePrompt {
  id: string;
  prompt: string;
  style?: string;
  aspect?: string;
  negative?: string;
  projectId?: string;
  createdAt: number;
}

export interface StoryboardScene {
  id: string;
  index: number;
  timecode: string;
  visual: string;
  voiceover: string;
  textOverlay: string;
  shot: string;
}

export interface Storyboard {
  id: string;
  title: string;
  scenes: StoryboardScene[];
  projectId?: string;
  createdAt: number;
}

export interface Voiceover {
  id: string;
  title: string;
  script: string;
  voice?: string;
  pace?: string;
  duration?: string;
  projectId?: string;
  createdAt: number;
}

export interface SocialPost {
  id: string;
  platform: Platform;
  title: string;
  caption: string;
  hashtags: string[];
  thumbnailConcept?: string;
  projectId?: string;
  createdAt: number;
}

export interface TrendTopic {
  id: string;
  topic: string;
  growth: number;
  source: "live" | "sample";
  checkedAt: number;
}

export interface CalendarEntry {
  id: string;
  date: string;
  title: string;
  platform: Platform;
  type: string;
  status: "idea" | "draft" | "scheduled" | "published";
  createdAt: number;
}

export interface WorkflowStep {
  id: string;
  action: string;
  detail: string;
}

export interface Workflow {
  id: string;
  name: string;
  trigger: string;
  steps: WorkflowStep[];
  enabled: boolean;
  createdAt: number;
}

export interface CommandItem {
  id: string;
  platform: Platform;
  title: string;
  scheduledFor?: string;
  status: "queued" | "scheduled" | "published";
  createdAt: number;
}

/* ------------------------------------------------------------------ */
/* Universal video intelligence                                       */
/* ------------------------------------------------------------------ */

export interface CoverageGap {
  start: number;
  end: number;
}

/** How much of a video was actually processed — never a performance prediction. */
export interface VideoCoverage {
  analysedSeconds: number;
  totalSeconds: number;
  percent: number;
  method: string;
  gaps: CoverageGap[];
  warnings: string[];
}

export interface FrameSample {
  time: number;
  description: string;
  dataUrl?: string;
}

export interface SceneDetection {
  start: number;
  end: number;
  label: string;
}

export type MomentKind = "hook" | "statement" | "emotion" | "question" | "surprise" | "conclusion" | "clip";

export interface ViralMoment {
  id: string;
  start: number;
  end: number;
  kind: MomentKind;
  quote: string;
  why: string;
  /** "transcript" = found in the real transcript; "ai" = model judgement. */
  source: "transcript" | "ai";
  score: number;
}

export interface VideoJob {
  id: string;
  title: string;
  sourceUrl: string;
  platform: Platform;
  thumbnail?: string;
  author?: string;
  duration?: number;
  coverage: VideoCoverage;
  transcriptId?: string;
  scenes?: SceneDetection[];
  moments?: ViralMoment[];
  /** Which engine produced the analysis. */
  engine?: "gemini" | "processor" | "upload" | "transcript";
  frames?: FrameSample[];
  summary?: string;
  provider?: string;
  processorUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BattleScores {
  hook: number;
  retention: number;
  storytelling: number;
  clarity: number;
  emotion: number;
  information: number;
  pacing: number;
  shareability: number;
  ending: number;
}

export interface ScoreSheet {
  scores: BattleScores;
  total: number;
}

export interface ScriptBattle {
  original: ScoreSheet;
  improved: ScoreSheet;
  winner: "original" | "improved" | "tie";
  reasons: string[];
  disclaimer: string;
  provider?: string;
}

export interface ImprovedScriptBeat {
  timecode: string;
  narration: string;
  visual?: string;
}

export interface ImprovedScript {
  title: string;
  audience: string;
  originalWeaknesses: string[];
  removedIntro: string;
  hook: string;
  beats: ImprovedScriptBeat[];
  ending: string;
  cta: string;
  fullText: string;
  provider?: string;
}

export interface TimedScene {
  timecode: string;
  visual: string;
  narration: string;
  onScreenText: string;
  sound: string;
  editing: string;
}

export interface TimedScript {
  seconds: number;
  hook: string;
  narration: string;
  scenes: TimedScene[];
  ending: string;
  cta: string;
  wordCount: number;
  estimatedSeconds: number;
  fullText: string;
}

export interface ImagePromptParts {
  subject: string;
  environment: string;
  lighting: string;
  camera: string;
  composition: string;
  cinematic: string;
  consistency: string;
  aspect: string;
  negative: string;
  text: string;
}

export interface VideoPromptParts {
  subjectMovement: string;
  cameraMovement: string;
  transitions: string;
  motionIntensity: string;
  duration: string;
  continuity: string;
  text: string;
}

export interface ScenePrompt {
  id: string;
  index: number;
  timecode: string;
  narration: string;
  image: ImagePromptParts;
  video: VideoPromptParts;
}

export interface ContentPackage {
  id: string;
  title: string;
  sourceUrl?: string;
  transcript: string;
  originalScript: string;
  improvedScript: ImprovedScript;
  hooks: HookIdea[];
  timed: TimedScript[];
  battle: ScriptBattle;
  scenes: ScenePrompt[];
  voiceoverNotes: string;
  captions: string;
  hashtags: string[];
  description: string;
  /** Platform-specific descriptions keyed by platform id. */
  platformDescriptions?: Record<string, string>;
  moments?: ViralMoment[];
  cta: string;
  coverage?: VideoCoverage;
  createdAt: number;
  provider?: string;
}

export type AIFeature = "text" | "analysis" | "transcription" | "image" | "speech";

export interface Settings {
  routing: Partial<Record<AIFeature, string>>;
  brandVoice: string;
  defaultAspect: string;
  cloudApiBase: string;
  /** Optional external yt-dlp/FFmpeg/Whisper service (Workers cannot run it). */
  processorUrl: string;
}

export interface Workspace {
  version: 1;
  projects: Project[];
  transcripts: Transcript[];
  scripts: ScriptDoc[];
  images: ImagePrompt[];
  storyboards: Storyboard[];
  voiceovers: Voiceover[];
  social: SocialPost[];
  trends: TrendTopic[];
  calendar: CalendarEntry[];
  workflows: Workflow[];
  commands: CommandItem[];
  videoJobs: VideoJob[];
  packages: ContentPackage[];
  settings: Settings;
  onboardingDone: boolean;
}
