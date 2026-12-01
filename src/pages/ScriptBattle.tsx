import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Flame, Loader2, Swords, Trophy, Wand2 } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Badge, Button, EmptyState, Panel, SectionHeader, Select, Textarea } from "@/components/ui/primitives";
import { CopyButton } from "@/components/ui/copy";
import { useToast } from "@/components/ui/toast";
import { ProviderHint } from "@/components/ProviderHint";
import { parsePastedTranscript } from "@/lib/srt";
import {
  BATTLE_DIMENSIONS,
  battleScripts,
  estimateSeconds,
  generateHooksForPackage,
  generateImprovedScript,
  generateTimedScripts,
  originalScriptFromSegments,
} from "@/lib/content";
import { useSettings, useWorkspace } from "@/lib/store";
import { formatDuration } from "@/lib/utils";
import type { HookIdea, ImprovedScript, ScriptBattle, TimedScript } from "@/lib/types";

type Busy = null | "rewrite" | "battle" | "timed" | "hooks" | "all";

export default function ScriptBattlePage() {
  const ws = useWorkspace();
  const settings = useSettings();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const jobsWithTranscripts = useMemo(
    () => ws.videoJobs.filter((job) => job.transcriptId && ws.transcripts.some((t) => t.id === job.transcriptId)),
    [ws],
  );

  const [jobId, setJobId] = useState<string>(params.get("job") ?? jobsWithTranscripts[0]?.id ?? "");
  const [pasted, setPasted] = useState("");
  const [usePaste, setUsePaste] = useState(false);

  const [improved, setImproved] = useState<ImprovedScript | null>(null);
  const [battle, setBattle] = useState<ScriptBattle | null>(null);
  const [timed, setTimed] = useState<TimedScript[]>([]);
  const [hooks, setHooks] = useState<HookIdea[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [stage, setStage] = useState("");

  const selectedJob = jobsWithTranscripts.find((job) => job.id === jobId) ?? null;
  const selectedTranscript = selectedJob ? ws.transcripts.find((t) => t.id === selectedJob.transcriptId) : null;

  const source = useMemo(() => {
    if (usePaste) {
      const parsed = parsePastedTranscript(pasted);
      return {
        title: "Pasted script",
        platform: "tiktok",
        duration: parsed.segments.reduce((max, s) => Math.max(max, s.end), 0) || undefined,
        segments: parsed.segments,
      };
    }
    if (selectedTranscript && selectedJob) {
      return {
        title: selectedJob.title,
        platform: selectedJob.platform,
        duration: selectedJob.duration,
        segments: selectedTranscript.segments,
      };
    }
    return null;
  }, [pasted, selectedJob, selectedTranscript, usePaste]);

  const ready = Boolean(source && source.segments.length);

  const runFull = async () => {
    if (!source) return;
    const opts = { cloudApiBase: settings.cloudApiBase, brandVoice: settings.brandVoice };
    setBusy("all");
    setImproved(null);
    setBattle(null);
    setTimed([]);
    setHooks([]);
    try {
      setStage("Rewriting the script");
      const rewrite = await generateImprovedScript(
        { title: source.title, platform: source.platform, duration: source.duration, segments: source.segments },
        opts,
      );
      setImproved(rewrite.script);

      setStage("Scoring both versions");
      const [scored, timedResult, hookResult] = await Promise.all([
        battleScripts(
          originalScriptFromSegments(source.segments),
          rewrite.script.fullText,
          { title: source.title, platform: source.platform },
          opts,
        ),
        generateTimedScripts(
          { title: source.title, platform: source.platform, segments: source.segments, improvedHook: rewrite.script.hook },
          opts,
        ),
        generateHooksForPackage(
          { title: source.title, platform: source.platform, transcript: originalScriptFromSegments(source.segments) },
          opts,
        ),
      ]);
      setBattle(scored);
      setTimed(timedResult.scripts);
      setHooks(hookResult.hooks);
      toast.push("Rewrite, battle and timed scripts are ready.", "success");
    } catch (err) {
      toast.push(err instanceof Error ? err.message : "Generation failed.", "error");
    } finally {
      setBusy(null);
      setStage("");
    }
  };

  const rewriteOnly = async () => {
    if (!source) return;
    const opts = { cloudApiBase: settings.cloudApiBase, brandVoice: settings.brandVoice };
    setBusy("rewrite");
    try {
      const rewrite = await generateImprovedScript(
        { title: source.title, platform: source.platform, duration: source.duration, segments: source.segments },
        opts,
      );
      setImproved(rewrite.script);
      toast.push("Improved script ready.", "success");
    } catch (err) {
      toast.push(err instanceof Error ? err.message : "Rewrite failed.", "error");
    } finally {
      setBusy(null);
    }
  };

  const runBattle = async () => {
    if (!source || !improved) return;
    setBusy("battle");
    try {
      const scored = await battleScripts(
        originalScriptFromSegments(source.segments),
        improved.fullText,
        { title: source.title, platform: source.platform },
        { cloudApiBase: settings.cloudApiBase },
      );
      setBattle(scored);
    } catch (err) {
      toast.push(err instanceof Error ? err.message : "Scoring failed.", "error");
    } finally {
      setBusy(null);
    }
  };

  const runTimed = async () => {
    if (!source) return;
    setBusy("timed");
    try {
      const result = await generateTimedScripts(
        { title: source.title, platform: source.platform, segments: source.segments, improvedHook: improved?.hook },
        { cloudApiBase: settings.cloudApiBase, brandVoice: settings.brandVoice },
      );
      setTimed(result.scripts);
    } catch (err) {
      toast.push(err instanceof Error ? err.message : "Timed script generation failed.", "error");
    } finally {
      setBusy(null);
    }
  };

  const runHooks = async () => {
    if (!source) return;
    setBusy("hooks");
    try {
      const result = await generateHooksForPackage(
        { title: source.title, platform: source.platform, transcript: originalScriptFromSegments(source.segments) },
        { cloudApiBase: settings.cloudApiBase },
      );
      setHooks(result.hooks);
    } catch (err) {
      toast.push(err instanceof Error ? err.message : "Hook generation failed.", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-3.5 lg:max-w-5xl">
      <PageHeader
        icon={<Swords size={18} />}
        title="Viral Script Battle"
        description="Rewrite the video you analysed, then score the original and the rewrite across nine craft dimensions. Produces 15, 30, 45, 60 and 90-second scripts. Scores are editorial AI estimates, never audience data."
        actions={
          selectedJob ? (
            <Button size="sm" variant="secondary" onClick={() => navigate(`/package?job=${encodeURIComponent(selectedJob.id)}`)}>
              <Wand2 size={13} /> Full package
            </Button>
          ) : undefined
        }
      />

      <Panel className="p-3.5">
        <SectionHeader icon={<Swords size={15} />} title="Choose the source video" subtitle="A transcript is required" />
        {jobsWithTranscripts.length > 0 ? (
          <div className="mt-2 space-y-2">
            <Select
              value={usePaste ? "paste" : jobId}
              onChange={(event) => {
                if (event.target.value === "paste") {
                  setUsePaste(true);
                  return;
                }
                setUsePaste(false);
                setJobId(event.target.value);
              }}
              className="h-10 text-[12px]"
            >
              {jobsWithTranscripts.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title} · {job.coverage.percent}% coverage
                  {job.duration ? ` · ${formatDuration(job.duration)}` : ""}
                </option>
              ))}
              <option value="paste">Paste a transcript instead…</option>
            </Select>
            {selectedJob && (
              <p className="text-[10px] text-[#8598bf]">
                Transcript: {selectedTranscript?.segments.length ?? 0} segments · analysed{" "}
                {Math.round(selectedJob.coverage.analysedSeconds)}s of {Math.round(selectedJob.coverage.totalSeconds)}s
                ({selectedJob.coverage.percent}%).
              </p>
            )}
          </div>
        ) : (
          <div className="mt-2">
            <EmptyState
              icon={<Swords size={18} />}
              title="No analysed video with a transcript yet"
              description="Run Video Intelligence first, or paste a transcript below to test the rewriter on existing copy."
              action={
                <Link
                  to="/intelligence"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#3d7bff]/50 bg-[#122a5f] px-3 text-[12px] font-semibold text-white"
                >
                  Open Video Intelligence <ArrowRight size={13} />
                </Link>
              }
            />
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => setUsePaste(true)}>
              Paste a transcript instead
            </Button>
          </div>
        )}

        {usePaste && (
          <div className="mt-2">
            <label className="block">
              <span className="label">Transcript or existing script</span>
              <Textarea
                value={pasted}
                onChange={(event) => setPasted(event.target.value)}
                placeholder="Paste what the video says (SRT, VTT or plain text)…"
                className="min-h-[130px] font-mono text-[11px]"
              />
            </label>
            {source && (
              <p className="mt-1 text-[10px] text-[#8598bf]">
                {source.segments.length} segments · ~{Math.round(source.segments.reduce((m, s) => Math.max(m, s.end), 0))}s
              </p>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button variant="primary" size="md" onClick={() => void runFull()} loading={busy === "all"} disabled={!ready}>
            <Wand2 size={14} /> Rewrite + battle + scripts
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void rewriteOnly()} loading={busy === "rewrite"} disabled={!ready}>
            Rewrite only
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void runHooks()} loading={busy === "hooks"} disabled={!ready}>
            <Flame size={13} /> Extra hooks
          </Button>
        </div>
        {busy === "all" && stage && (
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[#8fb4ff]">
            <Loader2 size={12} className="animate-spin" /> {stage}
          </p>
        )}
        <ProviderHint />
      </Panel>

      {improved && (
        <Panel className="p-3.5">
          <SectionHeader
            icon={<Wand2 size={15} />}
            title="AI-improved script"
            subtitle={`Audience: ${improved.audience}`}
            right={<CopyButton text={improved.fullText} label="Copy script" />}
          />
          {improved.originalWeaknesses.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] p-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-amber-300">Original weaknesses</p>
              <ul className="mt-1 space-y-0.5">
                {improved.originalWeaknesses.map((weakness, index) => (
                  <li key={index} className="flex gap-1.5 text-[11px] leading-relaxed text-amber-100/85">
                    <AlertTriangle size={11} className="mt-0.5 shrink-0" /> {weakness}
                  </li>
                ))}
              </ul>
              {improved.removedIntro && (
                <p className="mt-1 text-[10.5px] text-amber-200/70">Cut intro: “{improved.removedIntro}”</p>
              )}
            </div>
          )}
          <div className="mt-2 rounded-xl border border-[#22386a] bg-[#061027]/70 p-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[#7fb0ff]">Hook</p>
            <p className="mt-0.5 text-[12.5px] font-semibold text-white">{improved.hook}</p>
          </div>
          <ol className="mt-2 space-y-1.5">
            {improved.beats.map((beat, index) => (
              <li key={index} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                <span className="font-mono text-[9.5px] font-bold text-[#6f9bd8]">{beat.timecode}</span>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#d6e2fb]">{beat.narration}</p>
                {beat.visual && <p className="mt-0.5 text-[10px] italic text-[#8598bf]">Visual: {beat.visual}</p>}
              </li>
            ))}
          </ol>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            <div className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
              <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#7fb0ff]">Ending</p>
              <p className="mt-0.5 text-[11px] text-[#d6e2fb]">{improved.ending}</p>
            </div>
            <div className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
              <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#7fb0ff]">Call to action</p>
              <p className="mt-0.5 text-[11px] text-[#d6e2fb]">{improved.cta}</p>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => void runBattle()} loading={busy === "battle"}>
              <Trophy size={13} /> Score this battle
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void runTimed()} loading={busy === "timed"}>
              15–90s scripts
            </Button>
          </div>
        </Panel>
      )}

      {hooks.length > 0 && (
        <Panel className="p-3.5">
          <SectionHeader
            icon={<Flame size={15} />}
            title="Alternative hooks"
            subtitle="Truthful to the content — no payoff the video cannot deliver"
            right={<CopyButton text={hooks.map((h, i) => `${i + 1}. ${h.hook}`).join("\n")} label="Copy all hooks" />}
          />
          <ul className="mt-2 space-y-1.5">
            {hooks.map((hook, index) => (
              <li key={index} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11.5px] font-semibold leading-relaxed text-white">{hook.hook}</p>
                  <div className="flex shrink-0 items-center gap-1">
                    {typeof hook.score === "number" && (
                      <span className="rounded bg-[#132a58] px-1.5 py-0.5 text-[9px] font-bold text-[#8fc4ff]">
                        {hook.score}
                      </span>
                    )}
                    <CopyButton text={hook.hook} label="Copy" size="xs" />
                  </div>
                </div>
                {hook.why && <p className="mt-0.5 text-[10px] leading-snug text-[#8598bf]">{hook.why}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {battle && (
        <Panel className="p-3.5">
          <SectionHeader
            icon={<Trophy size={15} />}
            title="Viral Script Battle"
            subtitle="Craft scores from 0–100, weighted across nine dimensions"
          />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[#2a3a63] bg-[#0a1734]/80 p-2.5 text-center">
              <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#93a7cf]">Original video score</p>
              <p className="mt-1 text-[30px] font-extrabold leading-none text-[#d6e2fb]">{battle.original.total}</p>
              <p className="text-[9px] text-[#7f90b9]">out of 100</p>
            </div>
            <div className="rounded-xl border border-[#3d63c9]/60 bg-[linear-gradient(160deg,#152a5e,#2a1258)] p-2.5 text-center shadow-glow-blue">
              <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#a9c4ff]">AI-improved score</p>
              <p className="mt-1 text-[30px] font-extrabold leading-none text-white">{battle.improved.total}</p>
              <p className="text-[9px] text-[#a9c4ff]">out of 100</p>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-center">
            <Badge tone={battle.winner === "improved" ? "success" : battle.winner === "tie" ? "neutral" : "warn"}>
              <Trophy size={11} />
              {battle.winner === "tie"
                ? "Too close to call"
                : battle.winner === "improved"
                  ? "The AI-improved script is stronger"
                  : "The original script scores higher"}
            </Badge>
          </div>

          <div className="mt-3 space-y-2">
            {BATTLE_DIMENSIONS.map((dimension) => {
              const originalScore = battle.original.scores[dimension.key];
              const improvedScore = battle.improved.scores[dimension.key];
              return (
                <div key={dimension.key}>
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-[#a9bcdf]">{dimension.label}</span>
                    <span className="font-mono text-[10px] text-[#8598bf]">
                      {originalScore} → <span className="font-bold text-[#8fc4ff]">{improvedScore}</span>
                    </span>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#12203f]">
                      <div className="h-full rounded-full bg-[#4a5c85]" style={{ width: `${originalScore}%` }} />
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#12203f]">
                      <div
                        className="h-full rounded-full bg-[linear-gradient(90deg,#2F6BFF,#A855F7)]"
                        style={{ width: `${improvedScore}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {battle.reasons.length > 0 && (
            <div className="mt-3 rounded-lg border border-[#22386a] bg-[#07122e]/70 p-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#8fb4ff]">Why</p>
              <ul className="mt-1 space-y-1">
                {battle.reasons.map((reason, index) => (
                  <li key={index} className="text-[11px] leading-relaxed text-[#c9d7f5]">
                    · {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mt-2 flex items-start gap-1.5 text-[9.5px] leading-snug text-[#7f90b9]">
            <AlertTriangle size={11} className="mt-0.5 shrink-0" /> {battle.disclaimer}
          </p>
        </Panel>
      )}

      {timed.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {timed.map((script) => (
            <Panel key={script.seconds} className="p-3.5">
              <SectionHeader
                icon={<Swords size={15} />}
                title={`${script.seconds}-second script`}
                subtitle={`${script.wordCount} words · ~${script.estimatedSeconds}s at 155 wpm`}
                right={<CopyButton text={script.fullText} label="Copy" />}
              />
              <div className="mt-2 rounded-lg border border-[#22386a] bg-[#061027]/70 p-2">
                <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#7fb0ff]">Hook</p>
                <p className="text-[11.5px] font-semibold text-white">{script.hook}</p>
              </div>
              <ol className="mt-2 space-y-1.5">
                {script.scenes.map((scene, index) => (
                  <li key={index} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2 text-[10.5px] leading-relaxed">
                    <span className="font-mono text-[9px] font-bold text-[#6f9bd8]">{scene.timecode}</span>
                    <p className="text-[11px] text-[#d6e2fb]">{scene.narration}</p>
                    <p className="mt-0.5 text-[9.5px] text-[#8598bf]">Visual: {scene.visual}</p>
                    <p className="text-[9.5px] text-[#8598bf]">On-screen: {scene.onScreenText}</p>
                    <p className="text-[9.5px] text-[#8598bf]">
                      Sound: {scene.sound} · Edit: {scene.editing}
                    </p>
                  </li>
                ))}
              </ol>
              <div className="mt-2 space-y-1">
                <p className="text-[10.5px] text-[#c9d7f5]">
                  <span className="font-bold text-[#8fb4ff]">Ending:</span> {script.ending}
                </p>
                <p className="text-[10.5px] text-[#c9d7f5]">
                  <span className="font-bold text-[#8fb4ff]">CTA:</span> {script.cta}
                </p>
                <p className="text-[9.5px] text-[#7f90b9]">
                  Estimated narration length {estimateSeconds(script.narration)}s ({script.wordCount} words).
                </p>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
