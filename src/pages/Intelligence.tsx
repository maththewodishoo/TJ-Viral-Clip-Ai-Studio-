import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Cpu,
  FileAudio,
  FileText,
  Globe,
  Loader2,
  MessageSquare,
  ScanEye,
  Send,
  Sparkles,
  Upload,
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
import { parsePastedTranscript } from "@/lib/srt";
import { mutateWorkspace, upsertVideoJob, useSettings, useWorkspace } from "@/lib/store";
import { formatDuration, uid } from "@/lib/utils";
import type { TranscriptSegment, VideoCoverage, VideoJob, VideoMeta } from "@/lib/types";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  provider?: string;
}

export default function Intelligence() {
  const [params] = useSearchParams();
  const ws = useWorkspace();
  const settings = useSettings();
  const toast = useToast();
  const navigate = useNavigate();

  const initialJob = useMemo(() => {
    const id = params.get("job");
    return id ? ws.videoJobs.find((item) => item.id === id) ?? null : null;
    // Intentionally read once on mount; later updates come from local state.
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
      sourceUrl: string;
      platform: VideoJob["platform"];
      thumbnail?: string;
      author?: string;
      duration?: number;
      coverage: VideoCoverage;
      scenes?: VideoJob["scenes"];
      summary?: string;
      provider?: string;
    }) => {
      const existing = ws.videoJobs.find((item) => item.sourceUrl === next.sourceUrl);
      const transcriptId = uid("tr");
      const created: VideoJob = {
        id: existing?.id ?? uid("job"),
        title: next.title,
        sourceUrl: next.sourceUrl,
        platform: next.platform,
        thumbnail: next.thumbnail,
        author: next.author,
        duration: next.duration,
        coverage: next.coverage,
        scenes: next.scenes,
        summary: next.summary,
        provider: next.provider,
        processorUrl: settings.processorUrl || undefined,
        transcriptId,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
      mutateWorkspace((draft) => {
        draft.transcripts.unshift({
          id: transcriptId,
          title: next.title,
          segments,
          sourceUrl: next.sourceUrl,
          duration: next.duration,
          provider: next.provider ?? next.coverage.method,
          createdAt: Date.now(),
        });
        draft.transcripts = draft.transcripts.slice(0, 200);
      });
      setSavedTranscriptId(transcriptId);
      upsertVideoJob(created);
      setJob(created);
      return created;
    },
    [segments, settings.processorUrl, ws.videoJobs],
  );

  const summarise = useCallback(
    async (segs: TranscriptSegment[], info: { title: string; duration?: number }, cov: VideoCoverage) => {
      if (!segs.length) return "";
      try {
        const result = await summariseVideo(segs, { ...info, coverage: cov }, { cloudApiBase: settings.cloudApiBase });
        return result.summary;
      } catch (err) {
        toast.push(`Summary skipped: ${err instanceof Error ? err.message : "AI unavailable"}`, "error");
        return "";
      }
    },
    [settings.cloudApiBase, toast],
  );

  const analyse = useCallback(
    async (rawUrl: string) => {
      const parsed = parseVideoUrl(rawUrl);
      if (!parsed.valid) {
        setError(parsed.reason ?? "Unsupported link.");
        return;
      }
      const sourceUrl = parsed.normalized ?? rawUrl;
      setBusy(true);
      setError("");
      setProcessorError("");
      setSummary("");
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
        let scenes: VideoJob["scenes"];

        if (settings.processorUrl) {
          setStage("Downloading and processing (yt-dlp + FFmpeg + Whisper)");
          try {
            const { result, coverage: processorCoverage } = await analyseWithProcessor({
              base: settings.processorUrl,
              url: sourceUrl,
            });
            segs = result.captions?.segments ?? [];
            cov = processorCoverage;
            scenes = result.scenes;
            if (result.source?.title) fetched.title = result.source.title;
            if (result.source?.duration) fetched.duration = result.source.duration;
            if (result.source?.thumbnail) fetched.thumbnail = result.source.thumbnail;
            if (result.source?.author) fetched.author = result.source.author;
            setMeta({ ...fetched });
          } catch (err) {
            const message = err instanceof Error ? err.message : "Processing failed.";
            setProcessorError(message);
            toast.push(message, "error");
          }
        }

        if (!segs.length) {
          const saved = ws.transcripts.find((t) => t.sourceUrl === sourceUrl);
          if (saved) {
            segs = saved.segments;
            cov = transcriptionCoverage(segs, fetched.duration ?? saved.duration, "Saved transcript");
            setSavedTranscriptId(saved.id);
          }
        }

        setSegments(segs);
        setCoverage(cov);

        if (segs.length && cov) {
          setStage("Summarising what the video actually contains");
          const summaryText = await summarise(segs, { title: fetched.title, duration: fetched.duration }, cov);
          setSummary(summaryText);
          setStage("Saving your analysis");
          const saved = persistJob({
            title: fetched.title,
            sourceUrl,
            platform: fetched.platform,
            thumbnail: fetched.thumbnail,
            author: fetched.author,
            duration: fetched.duration,
            coverage: cov,
            scenes,
            summary: summaryText,
          });
          setJob(saved);
          toast.push(`Analysed ${cov.percent}% of the video.`, "success");
        } else {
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
    [persistJob, settings.processorUrl, summarise, toast, ws.transcripts],
  );

  useEffect(() => {
    const initialUrl = params.get("url");
    if (initialUrl && !initialJob) void analyse(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    setSegments(parsed.segments);
    setCoverage(cov);
    setShowPaste(false);
    const summaryText = await summarise(parsed.segments, { title: meta.title, duration: meta.duration }, cov);
    setSummary(summaryText);
    const saved = persistJob({
      title: meta.title,
      sourceUrl: meta.sourceUrl,
      platform: meta.platform,
      thumbnail: meta.thumbnail,
      author: meta.author,
      duration: meta.duration,
      coverage: cov,
      summary: summaryText,
    });
    setJob(saved);
    toast.push(`Transcript attached — ${cov.percent}% coverage.`, "success");
  };

  const ask = async () => {
    if (!question.trim() || !segments.length) return;
    const current = question.trim();
    setQuestion("");
    setChat((prev) => [...prev, { role: "user", text: current }]);
    setAsking(true);
    try {
      const reply = await chatWithVideo(current, {
        title: meta?.title ?? job?.title ?? "Video",
        platform: meta ? PLATFORM_LABEL[meta.platform] : undefined,
        segments,
        summary,
        coverage: coverage ?? undefined,
        cloudApiBase: settings.cloudApiBase,
      });
      setChat((prev) => [...prev, { role: "assistant", text: reply.answer, provider: reply.provider }]);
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

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-3.5 lg:max-w-5xl">
      <PageHeader
        icon={<ScanEye size={18} />}
        title="Video Intelligence"
        description="Paste a link, see how much of the video was actually processed, then talk to it. Coverage is real processing data — not a virality prediction."
        actions={
          job ? (
            <Button size="sm" variant="primary" onClick={() => navigate(`/package?job=${encodeURIComponent(job.id)}`)}>
              <Sparkles size={13} /> Build content package
            </Button>
          ) : undefined
        }
      />

      <PasteVideoCard initialUrl={params.get("url") ?? ""} onAnalyse={(url) => void analyse(url)} />

      {/* Processor status — honest about what the browser can and cannot do */}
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
            <Badge tone="warn">
              <AlertTriangle size={11} /> No processing service
            </Badge>
          )}
          <Link
            to="/settings"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#2a4278] px-2 py-1 text-[10px] font-semibold text-[#9fc0ff]"
          >
            <Cpu size={11} /> {settings.processorUrl ? "Manage" : "Connect"}
          </Link>
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[#93a7cf]">
          Cloudflare Workers cannot run yt-dlp, FFmpeg or Whisper.{" "}
          {processor
            ? `Downloads, captions, scenes and real coverage come from ${processor.engine}.`
            : "Connect one in Settings, or attach a transcript to analyse speech-level coverage."}
        </p>
        {processorError && (
          <p className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] p-2 text-[10.5px] leading-relaxed text-amber-200/90">
            {processorError}
          </p>
        )}
      </Panel>

      {busy && (
        <Panel className="flex items-center gap-2.5 p-3">
          <Loader2 size={16} className="animate-spin text-[#7fb0ff]" />
          <div>
            <p className="text-[12px] font-semibold text-white">{stage || "Working…"}</p>
            <p className="text-[10px] text-[#8598bf]">This runs on your processor and can take a minute for long videos.</p>
          </div>
        </Panel>
      )}

      {error && (
        <Panel className="border-rose-500/30 p-3 text-[11.5px] text-rose-200">{error}</Panel>
      )}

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
              <h2 className="line-clamp-2 text-[14px] font-bold leading-snug text-white">
                {meta?.title ?? job?.title}
              </h2>
              <p className="mt-1 text-[10.5px] text-[#93a7cf]">
                {PLATFORM_LABEL[(meta?.platform ?? job?.platform) as keyof typeof PLATFORM_LABEL] ?? "Video"}
                {(meta?.duration ?? job?.duration) ? ` · ${formatDuration(meta?.duration ?? job?.duration)}` : ""}
                {meta?.author ? ` · ${meta.author}` : ""}
              </p>
              <a
                href={meta?.sourceUrl ?? job?.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-[#8fc4ff] hover:text-white"
              >
                <Globe size={11} /> Open original
              </a>
            </div>
          </div>

          {coverage ? (
            <CoverageBar coverage={coverage} className="mt-3" />
          ) : (
            <p className="mt-3 rounded-lg border border-[#24396c] bg-[#081430]/70 p-2 text-[10.5px] leading-relaxed text-[#93a7cf]">
              Coverage is unknown until a transcript is attached or the processing service returns one. The app will not
              guess a percentage.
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
            <Button size="sm" variant="secondary" onClick={() => navigate("/transcription?upload=1")}>
              <Upload size={13} /> Upload media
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
                      const cov = transcriptionCoverage(saved.segments, meta?.duration ?? saved.duration, "Saved transcript");
                      setCoverage(cov);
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
                <Link
                  to="/transcription"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2a4278] bg-white/[0.05] px-3 text-[11px] font-semibold text-[#c3d3f5]"
                >
                  <FileAudio size={12} /> Transcribe a file instead
                </Link>
              </div>
              <p className="text-[9.5px] leading-snug text-[#7f90b9]">
                Plain text has no timestamps, so the app spreads it evenly across the video and labels the coverage as
                approximate.
              </p>
            </div>
          )}
        </Panel>
      )}

      {segments.length > 0 && (
        <Panel className="p-3.5">
          <SectionHeader
            icon={<FileText size={15} />}
            title="Timestamped transcript"
            subtitle={`${segments.length} segments · ${formatDuration(segments[segments.length - 1]?.end)} of speech spans`}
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
          subtitle="Answers cite transcript timestamps and say when the analysed portion does not cover the question."
        />
        {!segments.length ? (
          <div className="mt-2">
            <EmptyState
              icon={<MessageSquare size={18} />}
              title="No transcript yet"
              description="Connect the processing service or attach a transcript — chat needs real speech to answer from."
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
                  <Loader2 size={12} className="animate-spin" /> Reading the transcript…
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
