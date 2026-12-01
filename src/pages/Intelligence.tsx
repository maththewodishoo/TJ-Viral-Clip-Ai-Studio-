import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Cpu,
  FileAudio,
  FileText,
  Film,
  Globe,
  Loader2,
  MessageSquare,
  ScanEye,
  Send,
  Sparkles,
  Upload,
  Video,
  Wand2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Badge, Button, EmptyState, Panel, SectionHeader, Select, Textarea } from "@/components/ui/primitives";
import { CopyButton } from "@/components/ui/copy";
import { useToast } from "@/components/ui/toast";
import { CoverageBar } from "@/components/app/CoverageBar";
import { PasteVideoCard } from "@/components/app/PasteVideoCard";
import { ProviderHint } from "@/components/ProviderHint";
import { fetchVideoMetadata } from "@/lib/metadata";
import { parseVideoUrl, PLATFORM_LABEL } from "@/lib/platforms";
import {
  analyseWithProcessor,
  chatWithVideo,
  formatTimestamp,
  probeProcessor,
  summariseVideo,
  transcriptionCoverage,
  type ProcessorCapabilities,
} from "@/lib/intelligence";
import {
  analyseVideoWithGemini,
  askAboutVideoUrl,
  canonicalGeminiVideoUrl,
  geminiConnection,
  geminiVideoSupport,
} from "@/lib/gemini";
import { detectSceneCuts, extractAudioFromFile, sampleVideoFrames } from "@/lib/media";
import { detectTranscriptMoments, mergeMoments, momentLabel } from "@/lib/moments";
import { transcribeMedia } from "@/lib/ai";
import { parsePastedTranscript } from "@/lib/srt";
import { mutateWorkspace, upsertVideoJob, useSettings, useWorkspace } from "@/lib/store";
import { formatDuration, uid } from "@/lib/utils";
import type {
  SceneDetection,
  TranscriptSegment,
  VideoCoverage,
  VideoJob,
  VideoMeta,
  ViralMoment,
} from "@/lib/types";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  provider?: string;
}

type Engine = "gemini" | "processor" | "upload" | "transcript";

export default function Intelligence() {
  const [params] = useSearchParams();
  const ws = useWorkspace();
  const settings = useSettings();
  const toast = useToast();
  const navigate = useNavigate();
  const uploadRef = useRef<HTMLInputElement>(null);

  const initialJob = useMemo(() => {
    const id = params.get("job");
    return id ? ws.videoJobs.find((item) => item.id === id) ?? null : null;
    // Read once on mount; later updates come from local state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [meta, setMeta] = useState<VideoMeta | null>(
    initialJob
      ? {
          title: initialJob.title,
          platform: initialJob.platform,
          sourceUrl: initialJob.sourceUrl,
          thumbnail: initialJob.thumbnail,
          author: initialJob.author,
          duration: initialJob.duration,
        }
      : null,
  );
  const [job, setJob] = useState<VideoJob | null>(initialJob);
  const [segments, setSegments] = useState<TranscriptSegment[]>(() => {
    if (!initialJob?.transcriptId) return [];
    return ws.transcripts.find((t) => t.id === initialJob.transcriptId)?.segments ?? [];
  });
  const [coverage, setCoverage] = useState<VideoCoverage | null>(initialJob?.coverage ?? null);
  const [summary, setSummary] = useState(initialJob?.summary ?? "");
  const [scenes, setScenes] = useState<SceneDetection[]>(initialJob?.scenes ?? []);
  const [moments, setMoments] = useState<ViralMoment[]>(initialJob?.moments ?? []);
  const [engine, setEngine] = useState<Engine | undefined>(initialJob?.engine);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [processorError, setProcessorError] = useState("");
  const [processor, setProcessor] = useState<ProcessorCapabilities | null | undefined>(undefined);
  const [pasted, setPasted] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [savedTranscriptId, setSavedTranscriptId] = useState(initialJob?.transcriptId);
  const [engineNote, setEngineNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!settings.processorUrl) {
      setProcessor(null);
      return;
    }
    void probeProcessor(settings.processorUrl).then((result) => {
      if (!cancelled) setProcessor(result);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.processorUrl]);

  const persistJob = useCallback(
    (next: {
      title: string;
      sourceUrl?: string;
      platform: VideoJob["platform"];
      thumbnail?: string;
      author?: string;
      duration?: number;
      coverage: VideoCoverage;
      scenes?: SceneDetection[];
      moments?: ViralMoment[];
      summary?: string;
      provider?: string;
      engine: Engine;
    }) => {
      const existing = next.sourceUrl ? ws.videoJobs.find((item) => item.sourceUrl === next.sourceUrl) : undefined;
      const transcriptId = existing?.transcriptId ?? uid("tr");
      const created: VideoJob = {
        id: existing?.id ?? uid("job"),
        title: next.title,
        sourceUrl: next.sourceUrl ?? "",
        platform: next.platform,
        thumbnail: next.thumbnail,
        author: next.author,
        duration: next.duration,
        coverage: next.coverage,
        scenes: next.scenes,
        moments: next.moments,
        summary: next.summary,
        provider: next.provider,
        engine: next.engine,
        processorUrl: settings.processorUrl || undefined,
        transcriptId,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
      mutateWorkspace((draft) => {
        const row = {
          id: transcriptId,
          title: next.title,
          segments,
          sourceUrl: next.sourceUrl,
          duration: next.duration,
          provider: next.provider ?? next.coverage.method,
          createdAt: Date.now(),
        };
        const index = draft.transcripts.findIndex((item) => item.id === transcriptId);
        if (index >= 0) draft.transcripts[index] = row;
        else draft.transcripts.unshift(row);
        draft.transcripts = draft.transcripts.slice(0, 200);
      });
      setSavedTranscriptId(transcriptId);
      upsertVideoJob(created);
      setJob(created);
      return created;
    },
    [segments, settings.processorUrl, ws.videoJobs],
  );

  const analyse = useCallback(
    async (rawUrl: string) => {
      const parsed = parseVideoUrl(rawUrl);
      if (!parsed.valid) {
        setError(parsed.reason ?? "Unsupported link.");
        return;
      }
      const sourceUrl = parsed.normalized ?? rawUrl;
      const support = geminiVideoSupport(sourceUrl);
      const geminiReady = Boolean(geminiConnection());

      setBusy(true);
      setError("");
      setProcessorError("");
      setEngineNote("");
      setSummary("");
      setScenes([]);
      setMoments([]);
      setChat([]);

      try {
        setStage("Fetching public metadata");
        const fetched: VideoMeta = await fetchVideoMetadata(sourceUrl).catch(() => ({
          title: `${parsed.platformLabel} video`,
          platform: parsed.platform,
          sourceUrl,
        }));
        setMeta(fetched);

        let segs: TranscriptSegment[] = [];
        let cov: VideoCoverage | null = null;
        let sceneList: SceneDetection[] = [];
        let momentList: ViralMoment[] = [];
        let summaryText = "";
        let usedEngine: Engine | undefined;
        let providerLabel = "";

        // 1. Gemini native video understanding: no server, no download.
        if (support.supported && geminiReady) {
          try {
            const { analysis, coverage: geminiCoverage, provider } = await analyseVideoWithGemini({
              url: sourceUrl,
              onStatus: setStage,
            });
            segs = analysis.segments;
            cov = geminiCoverage;
            sceneList = analysis.scenes;
            momentList = mergeMoments(detectTranscriptMoments(segs), analysis.moments);
            summaryText = analysis.summary ?? "";
            usedEngine = "gemini";
            providerLabel = provider;
            if (analysis.title && fetched.title.endsWith("video")) fetched.title = analysis.title;
            if (analysis.durationSeconds) fetched.duration = analysis.durationSeconds;
            setMeta({ ...fetched });
            setEngineNote(
              `Gemini watched the video directly (${analysis.model}). ${analysis.moments.length} visual beats and ${analysis.segments.length} transcript segments.`,
            );
          } catch (err) {
            const message = err instanceof Error ? err.message : "Gemini could not read this video.";
            setEngineNote(message);
            toast.push(`Gemini: ${message}`, "error");
          }
        } else if (geminiReady && !support.supported) {
          setEngineNote(support.reason ?? "This link needs the upload path.");
        }

        // 2. Optional external processor (yt-dlp + FFmpeg + Whisper).
        if (!segs.length && settings.processorUrl) {
          setStage("Downloading and processing on your service");
          try {
            const { result, coverage: processorCoverage } = await analyseWithProcessor({
              base: settings.processorUrl,
              url: sourceUrl,
            });
            segs = result.captions?.segments ?? [];
            cov = processorCoverage;
            sceneList = result.scenes ?? [];
            motionMoments(sceneList, momentList);
            usedEngine = "processor";
            if (result.source?.title) fetched.title = result.source.title;
            if (result.source?.duration) fetched.duration = result.source.duration;
            if (result.source?.thumbnail) fetched.thumbnail = result.source.thumbnail;
            if (result.source?.author) fetched.author = result.source.author;
            setMeta({ ...fetched });
          } catch (err) {
            const message = err instanceof Error ? err.message : "Processing failed.";
            setProcessorError(message);
          }
        }

        // 3. A transcript we already have for this URL.
        if (!segs.length) {
          const saved = ws.transcripts.find((t) => t.sourceUrl === sourceUrl);
          if (saved) {
            segs = saved.segments;
            cov = transcriptionCoverage(segs, fetched.duration ?? saved.duration, "Saved transcript");
            usedEngine = "transcript";
            setSavedTranscriptId(saved.id);
          }
        }

        if (usedEngine === "processor" && segs.length && !summaryText) {
          setStage("Summarising what the video actually contains");
          summaryText = await summariseVideo(segs, { title: fetched.title, duration: fetched.duration, coverage: cov! }, {
            cloudApiBase: settings.cloudApiBase,
          })
            .then((result) => result.summary)
            .catch((err: unknown) => {
              toast.push(`Summary skipped: ${err instanceof Error ? err.message : "AI unavailable"}`, "error");
              return "";
            });
        }

        if (segs.length && cov) {
          momentList = momentList.length ? momentList : detectTranscriptMoments(segs);
          setSegments(segs);
          setCoverage(cov);
          setScenes(sceneList);
          setMoments(momentList);
          setSummary(summaryText);
          setEngine(usedEngine);
          setStage("Saving your analysis");
          persistJob({
            title: fetched.title,
            sourceUrl,
            platform: fetched.platform,
            thumbnail: fetched.thumbnail,
            author: fetched.author,
            duration: fetched.duration,
            coverage: cov,
            scenes: sceneList,
            moments: momentList,
            summary: summaryText,
            provider: providerLabel,
            engine: usedEngine ?? "transcript",
          });
          toast.push(`Analysed ${cov.percent}% of the video.`, "success");
        } else {
          setSegments([]);
          setCoverage(null);
          setShowPaste(true);
          setStage("");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Analysis failed.");
      } finally {
        setBusy(false);
        setStage("");
      }
    },
    [persistJob, settings.cloudApiBase, settings.processorUrl, toast, ws.transcripts],
  );

  useEffect(() => {
    const initialUrl = params.get("url");
    if (initialUrl && !initialJob) void analyse(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpload = useCallback(
    async (file: File) => {
      setBusy(true);
      setError("");
      setChat([]);
      setMoments([]);
      setScenes([]);
      try {
        setStage("Decoding the audio in this browser");
        const audio = await extractAudioFromFile(file);
        if (audio.truncated) {
          toast.push("Audio was trimmed to stay inside the free transcription size limit.", "error");
        }

        let frames: Awaited<ReturnType<typeof sampleVideoFrames>> | null = null;
        try {
          setStage("Sampling real frames for scene detection");
          frames = await sampleVideoFrames(file, 12);
        } catch {
          toast.push("Frames could not be sampled in this browser — transcript still works.", "error");
        }

        setStage("Transcribing the audio");
        const result = await transcribeMedia(audio.file);
        const segs = result.segments;
        if (!segs.length) throw new Error("The provider returned an empty transcript.");

        const cov = transcriptionCoverage(
          segs,
          audio.duration,
          `Browser audio extraction → ${result.provider}`,
        );
        const sceneList = frames ? detectSceneCuts(frames.frames) : [];
        const momentList = detectTranscriptMoments(segs);
        const title = file.name.replace(/\.[^.]+$/, "") || "Uploaded video";

        setSegments(segs);
        setCoverage(cov);
        setScenes(sceneList);
        setMoments(momentList);
        setEngine("upload");
        setMeta({
          title,
          platform: "other",
          sourceUrl: "",
          thumbnail: frames?.frames[0]?.dataUrl,
          duration: audio.duration,
        });
        setSummary("");

        persistJob({
          title,
          platform: "other",
          thumbnail: frames?.frames[0]?.dataUrl,
          duration: audio.duration,
          coverage: cov,
          scenes: sceneList,
          moments: momentList,
          provider: result.provider,
          engine: "upload",
        });
        setEngineNote(
          `Decoded locally: ${Math.round(audio.duration)}s of audio (${(audio.wavBytes / 1024 / 1024).toFixed(1)} MB WAV) and ${
            frames?.frames.length ?? 0
          } frames.`,
        );
        toast.push(`Transcribed ${(audio.duration / 60).toFixed(1)} min with ${result.provider}.`, "success");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload processing failed.");
      } finally {
        setBusy(false);
        setStage("");
      }
    },
    [persistJob, toast],
  );

  const usePastedTranscript = async () => {
    if (!meta) {
      toast.push("Analyse a link first so the transcript can be matched to a video.", "error");
      return;
    }
    const parsed = parsePastedTranscript(pasted);
    if (!parsed.segments.length) {
      toast.push("That text could not be read as a transcript.", "error");
      return;
    }
    const cov = transcriptionCoverage(
      parsed.segments,
      meta.duration,
      parsed.approximate ? "Pasted transcript (approximate timings)" : "Pasted transcript",
    );
    const momentList = detectTranscriptMoments(parsed.segments);
    setSegments(parsed.segments);
    setCoverage(cov);
    setMoments(momentList);
    setShowPaste(false);
    setEngine("transcript");
    const summaryText = await summariseVideo(
      parsed.segments,
      { title: meta.title, duration: meta.duration },
      { cloudApiBase: settings.cloudApiBase },
    )
      .then((result) => result.summary)
      .catch(() => "");
    setSummary(summaryText);
    persistJob({
      title: meta.title,
      sourceUrl: meta.sourceUrl,
      platform: meta.platform,
      thumbnail: meta.thumbnail,
      author: meta.author,
      duration: meta.duration,
      coverage: cov,
      moments: momentList,
      summary: summaryText,
      engine: "transcript",
    });
    toast.push(`Transcript attached — ${cov.percent}% coverage.`, "success");
  };

  const ask = async () => {
    if (!question.trim() || !segments.length) return;
    const current = question.trim();
    setQuestion("");
    setChat((prev) => [...prev, { role: "user", text: current }]);
    setAsking(true);
    try {
      const videoUrl = job?.sourceUrl ? canonicalGeminiVideoUrl(job.sourceUrl) : undefined;
      if (job?.engine === "gemini" && videoUrl && geminiConnection()) {
        const reply = await askAboutVideoUrl({ url: job.sourceUrl, question: current });
        setChat((prev) => [
          ...prev,
          { role: "assistant", text: reply.answer, provider: `Gemini video · ${reply.model}` },
        ]);
      } else {
        const reply = await chatWithVideo(current, {
          title: meta?.title ?? job?.title ?? "Video",
          platform: meta ? PLATFORM_LABEL[meta.platform] : undefined,
          segments,
          summary,
          coverage: coverage ?? undefined,
          cloudApiBase: settings.cloudApiBase,
        });
        setChat((prev) => [...prev, { role: "assistant", text: reply.answer, provider: reply.provider }]);
      }
    } catch (err) {
      setChat((prev) => [
        ...prev,
        { role: "assistant", text: err instanceof Error ? err.message : "The AI request failed." },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const transcriptText = segments.map((s) => `[${formatTimestamp(s.start)}] ${s.text}`).join("\n");
  const isYouTube = (meta?.sourceUrl ?? job?.sourceUrl ?? "").includes("youtu");
  const momentsText = moments
    .map(
      (moment) =>
        `[${formatTimestamp(moment.start)}-${formatTimestamp(moment.end)}] ${momentLabel(moment.kind)}\n"${moment.quote}"\n${moment.why}`,
    )
    .join("\n\n");

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-3.5 lg:max-w-5xl">
      <PageHeader
        icon={<ScanEye size={18} />}
        title="Video Intelligence"
        description="Paste a link and the app picks the strongest free engine: Gemini watching the video, your own processor, or a browser upload. Coverage is real processing data — never a virality prediction."
        actions={
          job ? (
            <Button size="sm" variant="primary" onClick={() => navigate(`/package?job=${encodeURIComponent(job.id)}`)}>
              <Sparkles size={13} /> Build content package
            </Button>
          ) : undefined
        }
      />

      <PasteVideoCard initialUrl={params.get("url") ?? ""} onAnalyse={(url) => void analyse(url)} />

      <Panel className="p-3">
        <div className="flex items-center justify-between gap-2">
          {processor === undefined && settings.processorUrl ? (
            <Badge tone="info">
              <Loader2 size={11} className="animate-spin" /> Checking service…
            </Badge>
          ) : processor ? (
            <Badge tone="success">
              <CheckCircle2 size={11} /> Processor online
            </Badge>
          ) : (
            <Badge tone="neutral">Optional processor: off</Badge>
          )}
          {geminiConnection() ? (
            <Badge tone="success">
              <Video size={11} /> Gemini video ready
            </Badge>
          ) : (
            <Badge tone="warn">
              <AlertTriangle size={11} /> No Gemini key
            </Badge>
          )}
          <Link
            to="/providers"
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#2a4278] px-2 py-1 text-[10px] font-semibold text-[#9fc0ff]"
          >
            <Cpu size={11} /> Setup
          </Link>
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[#93a7cf]">
          <strong className="text-[#cfe0ff]">YouTube &amp; direct video links</strong> are read natively by Gemini — no
          server and no download. <strong className="text-[#cfe0ff]">Uploads</strong> are decoded in your browser
          (audio → Whisper, frames → scenes). TikTok/Instagram/Facebook/X need the optional processor, because those
          platforms block direct extraction and Cloudflare Workers cannot run yt-dlp or FFmpeg.
        </p>
        {engineNote && (
          <p className="mt-2 rounded-lg border border-[#22386a] bg-[#081430]/70 p-2 text-[10px] leading-relaxed text-[#9db0d8]">
            {engineNote}
          </p>
        )}
        {processorError && (
          <p className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] p-2 text-[10.5px] leading-relaxed text-amber-200/90">
            {processorError}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => uploadRef.current?.click()} disabled={busy}>
            <Upload size={13} /> Upload a video/audio file
          </Button>
          <Link
            to="/settings"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2a4278] bg-white/[0.05] px-3 text-[11px] font-semibold text-[#c3d3f5]"
          >
            <Cpu size={12} /> Processing service
          </Link>
          <input
            ref={uploadRef}
            type="file"
            accept="video/*,audio/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleUpload(file);
              event.target.value = "";
            }}
          />
        </div>
      </Panel>

      {busy && (
        <Panel className="flex items-center gap-2.5 p-3">
          <Loader2 size={16} className="animate-spin text-[#7fb0ff]" />
          <div>
            <p className="text-[12px] font-semibold text-white">{stage || "Working…"}</p>
            <p className="text-[10px] text-[#8598bf]">
              Long videos take longer. Nothing is marked complete until the provider actually returns content.
            </p>
          </div>
        </Panel>
      )}

      {error && <Panel className="border-rose-500/30 p-3 text-[11.5px] text-rose-200">{error}</Panel>}

      {(meta || job) && (
        <Panel className="p-3.5">
          <div className="flex gap-3">
            <div className="h-20 w-32 shrink-0 overflow-hidden rounded-xl border border-[#24407a] bg-[#0a1734]">
              {(meta?.thumbnail ?? job?.thumbnail) ? (
                <img
                  src={meta?.thumbnail ?? job?.thumbnail}
                  alt=""
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="grid h-full w-full place-items-center bg-[linear-gradient(150deg,#16255a,#4c1d95)] text-[#c4b5fd]">
                  <Clapperboard size={22} />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 text-[14px] font-bold leading-snug text-white">{meta?.title ?? job?.title}</h2>
              <p className="mt-1 text-[10.5px] text-[#93a7cf]">
                {PLATFORM_LABEL[(meta?.platform ?? job?.platform) as keyof typeof PLATFORM_LABEL] ?? "Video"}
                {(meta?.duration ?? job?.duration) ? ` · ${formatDuration(meta?.duration ?? job?.duration)}` : ""}
                {engine ? ` · ${engine} engine` : ""}
              </p>
              {(meta?.sourceUrl ?? job?.sourceUrl) ? (
                <a
                  href={meta?.sourceUrl ?? job?.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-[#8fc4ff] hover:text-white"
                >
                  <Globe size={11} /> Open original
                </a>
              ) : (
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#7f90b9]">
                  <Film size={11} /> Local upload
                </span>
              )}
            </div>
          </div>

          {coverage ? (
            <CoverageBar coverage={coverage} className="mt-3" />
          ) : (
            <p className="mt-3 rounded-lg border border-[#24396c] bg-[#081430]/70 p-2 text-[10.5px] leading-relaxed text-[#93a7cf]">
              Coverage is unknown until a transcript exists. The app will not guess a percentage.
            </p>
          )}

          {summary && (
            <div className="mt-3 rounded-xl border border-[#22386a] bg-[#07122e]/70 p-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#8fb4ff]">What this video contains</p>
                <CopyButton text={summary} label="Copy" size="xs" />
              </div>
              <p className="mt-1 whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#c9d7f5]">{summary}</p>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-1.5">
            {job && (
              <Button size="sm" variant="primary" onClick={() => navigate(`/package?job=${encodeURIComponent(job.id)}`)}>
                <Wand2 size={13} /> Generate package
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setShowPaste((value) => !value)}>
              <FileText size={13} /> {showPaste ? "Hide transcript input" : "Attach transcript"}
            </Button>
          </div>

          {showPaste && (
            <div className="mt-2.5 space-y-2 rounded-xl border border-[#22386a] bg-[#061027]/70 p-2.5">
              <label className="block">
                <span className="label">Paste a transcript (SRT, VTT, timestamped or plain text)</span>
                <Textarea
                  value={pasted}
                  onChange={(event) => setPasted(event.target.value)}
                  placeholder={"00:00:01,000 --> 00:00:04,000\nThis is what the video says…"}
                  className="min-h-[120px] font-mono text-[11px]"
                />
              </label>
              {ws.transcripts.length > 0 && (
                <label className="block">
                  <span className="label">…or reuse a saved transcript</span>
                  <Select
                    value={savedTranscriptId ?? ""}
                    onChange={(event) => {
                      const saved = ws.transcripts.find((t) => t.id === event.target.value);
                      if (!saved) return;
                      setSegments(saved.segments);
                      setCoverage(transcriptionCoverage(saved.segments, meta?.duration ?? saved.duration, "Saved transcript"));
                      setMoments(detectTranscriptMoments(saved.segments));
                      setSavedTranscriptId(saved.id);
                      toast.push(`Using “${saved.title}”.`, "success");
                    }}
                    className="h-9 text-[11.5px]"
                  >
                    <option value="">Choose a saved transcript…</option>
                    {ws.transcripts.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} · {t.segments.length} segments
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="primary" onClick={() => void usePastedTranscript()} disabled={!pasted.trim()}>
                  Use this transcript
                </Button>
                <button
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2a4278] bg-white/[0.05] px-3 text-[11px] font-semibold text-[#c3d3f5]"
                >
                  <FileAudio size={12} /> Upload media instead
                </button>
              </div>
              <p className="text-[9.5px] leading-snug text-[#7f90b9]">
                Plain text has no timestamps, so the app spreads it evenly across the video and labels the coverage as
                approximate.
              </p>
            </div>
          )}
        </Panel>
      )}

      {moments.length > 0 && (
        <Panel className="p-3.5">
          <SectionHeader
            icon={<Sparkles size={15} />}
            title="Viral moments & clip candidates"
            subtitle="Transcript-derived findings are labelled; AI judgements are separate. No engagement numbers are invented."
            right={<CopyButton text={momentsText} label="Copy all" />}
          />
          <ul className="mt-2 space-y-1.5">
            {moments.map((moment) => (
              <li key={moment.id} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[9.5px] font-bold text-[#6f9bd8]">
                        {formatTimestamp(moment.start)}–{formatTimestamp(moment.end)}
                      </span>
                      <Badge tone={moment.kind === "clip" ? "brand" : moment.source === "ai" ? "info" : "neutral"}>
                        {momentLabel(moment.kind)}
                      </Badge>
                      <span className="text-[9px] uppercase tracking-wide text-[#6f82ab]">
                        {moment.source === "transcript" ? "transcript" : "AI judgement"}
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#d6e2fb]">“{moment.quote}”</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-[#8598bf]">{moment.why}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="rounded bg-[#132a58] px-1.5 py-0.5 text-[9px] font-bold text-[#8fc4ff]">
                      {moment.score}
                    </span>
                    {isYouTube && moment.source === "transcript" && (
                      <a
                        href={`${meta?.sourceUrl ?? job?.sourceUrl ?? ""}${(meta?.sourceUrl ?? job?.sourceUrl ?? "").includes("?") ? "&" : "?"}t=${Math.floor(moment.start)}s`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[9px] font-semibold text-[#8fc4ff] hover:text-white"
                      >
                        Watch ↗
                      </a>
                    )}
                    <CopyButton text={`${moment.quote}\n${moment.why}`} label="Copy" size="xs" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {scenes.length > 0 && (
        <Panel className="p-3.5">
          <SectionHeader icon={<Clapperboard size={15} />} title="Scene analysis" subtitle={`${scenes.length} detected beats`} />
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {scenes.map((scene, index) => (
              <li key={`${scene.start}-${index}`} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                <span className="font-mono text-[9.5px] text-[#6f9bd8]">
                  {formatTimestamp(scene.start)}–{formatTimestamp(scene.end)}
                </span>
                <p className="text-[11px] leading-relaxed text-[#d6e2fb]">{scene.label}</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {segments.length > 0 && (
        <Panel className="p-3.5">
          <SectionHeader
            icon={<FileText size={15} />}
            title="Timestamped transcript"
            subtitle={`${segments.length} segments`}
            right={<CopyButton text={transcriptText} label="Copy transcript" />}
          />
          <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {segments.map((segment, index) => (
              <div key={`${segment.start}-${index}`} className="flex gap-2 text-[11.5px] leading-relaxed">
                <span className="shrink-0 font-mono text-[10px] text-[#6f9bd8]">{formatTimestamp(segment.start)}</span>
                <span className="text-[#c9d7f5]">{segment.text}</span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel className="p-3.5">
        <SectionHeader
          icon={<MessageSquare size={15} />}
          title="Chat with this video"
          subtitle={
            job?.engine === "gemini" && canonicalGeminiVideoUrl(job.sourceUrl)
              ? "Gemini answers from the video itself (sound + visuals) and cites timestamps."
              : "Answers cite transcript timestamps and admit when the analysed portion does not cover the question."
          }
        />
        {!segments.length ? (
          <div className="mt-2">
            <EmptyState
              icon={<MessageSquare size={18} />}
              title="No transcript yet"
              description="Analyse a link with Gemini, connect a processor, or upload a file — chat needs real speech to answer from."
            />
          </div>
        ) : (
          <>
            <div className="mt-2 max-h-80 space-y-2 overflow-y-auto">
              {chat.length === 0 && (
                <p className="rounded-lg border border-[#22386a] bg-[#081430]/60 p-2.5 text-[11px] leading-relaxed text-[#93a7cf]">
                  Try: “What is the main argument?”, “Where do they explain the pricing?” or “Summarise the first 30
                  seconds.”
                </p>
              )}
              {chat.map((message, index) => (
                <div
                  key={index}
                  className={
                    message.role === "user"
                      ? "ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-[#173066] px-3 py-2 text-[11.5px] text-white"
                      : "mr-auto max-w-[92%] rounded-xl rounded-bl-sm border border-[#22386a] bg-[#07122e]/80 px-3 py-2 text-[11.5px] leading-relaxed text-[#d6e2fb]"
                  }
                >
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {message.role === "assistant" && message.provider && (
                    <p className="mt-1 text-[9px] uppercase tracking-wide text-[#6f9bd8]">via {message.provider}</p>
                  )}
                </div>
              ))}
              {asking && (
                <p className="flex items-center gap-1.5 text-[11px] text-[#8fb4ff]">
                  <Loader2 size={12} className="animate-spin" /> Reading the video…
                </p>
              )}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void ask();
                  }
                }}
                placeholder="Ask anything about this video…"
                aria-label="Question about the video"
                className="field h-10 flex-1"
              />
              <Button variant="primary" size="md" onClick={() => void ask()} loading={asking} disabled={!question.trim()}>
                <Send size={14} />
              </Button>
            </div>
            <ProviderHint />
          </>
        )}
      </Panel>
    </div>
  );
}

/** Translate processor scene boundaries into article-style moments. */
function motionMoments(scenes: SceneDetection[], target: ViralMoment[]) {
  scenes.slice(0, 6).forEach((scene, index) => {
    if (target.some((moment) => Math.abs(moment.start - scene.start) < 6)) return;
    target.push({
      id: uid("mom"),
      start: scene.start,
      end: scene.end,
      kind: "statement",
      quote: scene.label,
      why: "Detected scene change from the processing service.",
      source: "ai",
      score: 50 + Math.max(0, 10 - index),
    });
  });
}
