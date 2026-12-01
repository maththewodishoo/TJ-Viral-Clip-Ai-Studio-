import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Copy as CopyIcon,
  FileText,
  Image as ImageIcon,
  Loader2,
  Package,
  Rocket,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Badge, Button, EmptyState, Panel, SectionHeader, Select, Textarea } from "@/components/ui/primitives";
import { CopyBlock, CopyButton, useCopyAction } from "@/components/ui/copy";
import { useToast } from "@/components/ui/toast";
import { ProviderHint } from "@/components/ProviderHint";
import { CoverageBar } from "@/components/app/CoverageBar";
import { parsePastedTranscript } from "@/lib/srt";
import { BATTLE_DIMENSIONS, buildPackageText, generateContentPackage, PACKAGE_PLATFORMS } from "@/lib/content";
import { upsertPackage, useSettings, useWorkspace } from "@/lib/store";
import { formatDuration, timeAgo } from "@/lib/utils";
import { momentLabel } from "@/lib/moments";
import type { ContentPackage, TranscriptSegment } from "@/lib/types";

export default function ContentPackagePage() {
  const ws = useWorkspace();
  const settings = useSettings();
  const toast = useToast();
  const [params] = useSearchParams();
  const { copy } = useCopyAction();

  const jobsWithTranscripts = useMemo(
    () => ws.videoJobs.filter((job) => job.transcriptId && ws.transcripts.some((t) => t.id === job.transcriptId)),
    [ws],
  );

  const existingPackage = useMemo(() => {
    const id = params.get("package");
    return id ? ws.packages.find((item) => item.id === id) ?? null : null;
  }, [params, ws.packages]);

  const [jobId, setJobId] = useState(params.get("job") ?? jobsWithTranscripts[0]?.id ?? "");
  const [usePaste, setUsePaste] = useState(!jobsWithTranscripts.length);
  const [pasted, setPasted] = useState("");
  const [pkg, setPkg] = useState<ContentPackage | null>(existingPackage ?? ws.packages[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [progress, setProgress] = useState({ step: 0, total: 6 });
  const [warnings, setWarnings] = useState<string[]>([]);

  const selectedJob = jobsWithTranscripts.find((job) => job.id === jobId) ?? null;
  const selectedTranscript = selectedJob ? ws.transcripts.find((t) => t.id === selectedJob.transcriptId) : null;

  const source = useMemo(():
    | { title: string; platform?: string; duration?: number; segments: TranscriptSegment[]; sourceUrl?: string }
    | null => {
    if (usePaste || !selectedJob) {
      const parsed = parsePastedTranscript(pasted);
      if (!parsed.segments.length) return null;
      return {
        title: "Pasted transcript",
        platform: "tiktok",
        duration: parsed.segments.reduce((max, s) => Math.max(max, s.end), 0) || undefined,
        segments: parsed.segments,
      };
    }
    if (!selectedTranscript) return null;
    return {
      title: selectedJob.title,
      platform: selectedJob.platform,
      duration: selectedJob.duration,
      segments: selectedTranscript.segments,
      sourceUrl: selectedJob.sourceUrl,
    };
  }, [pasted, selectedJob, selectedTranscript, usePaste]);

  const generate = async () => {
    if (!source) return;
    setBusy(true);
    setWarnings([]);
    setStage("Starting");
    try {
      const result = await generateContentPackage(
        {
          title: source.title,
          sourceUrl: source.sourceUrl,
          platform: source.platform,
          duration: source.duration,
          segments: source.segments,
          coverage: selectedJob?.coverage,
          moments: selectedJob?.moments ?? pkg?.moments,
        },
        {
          cloudApiBase: settings.cloudApiBase,
          brandVoice: settings.brandVoice,
          onProgress: (label, index, total) => {
            setStage(label);
            setProgress({ step: index, total });
          },
        },
      );
      setPkg(result.pkg);
      setWarnings(result.warnings);
      upsertPackage(result.pkg);
      toast.push("Content package saved to your library.", "success");
    } catch (err) {
      toast.push(err instanceof Error ? err.message : "Package generation failed.", "error");
    } finally {
      setBusy(false);
      setStage("");
    }
  };

  const packageText = pkg ? buildPackageText(pkg) : "";

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-3.5 lg:max-w-5xl">
      <PageHeader
        icon={<Package size={18} />}
        title="Complete Content Package"
        description="Every copy-ready asset from one video: transcript, improved script, battle report, 15/30/45/60/90-second scripts, moments, scenes, image and video prompts, captions, hashtags, platform descriptions and CTA."
        actions={
          pkg ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void copy(packageText, "Complete content package")}
            >
              <CopyIcon size={13} /> Copy complete package
            </Button>
          ) : undefined
        }
      />

      <Panel className="p-3.5">
        <SectionHeader
          icon={<Sparkles size={15} />}
          title="Generate from a video"
          subtitle="Uses the transcript you already analysed — no re-download required"
        />

        {jobsWithTranscripts.length > 0 && (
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
            className="mt-2 h-10 text-[12px]"
          >
            {jobsWithTranscripts.map((job) => (
              <option key={job.id} value={job.id}>
                {job.title} · {job.coverage.percent}% coverage
                {job.duration ? ` · ${formatDuration(job.duration)}` : ""}
              </option>
            ))}
            <option value="paste">Paste a transcript instead…</option>
          </Select>
        )}

        {usePaste && (
          <label className="mt-2 block">
            <span className="label">Transcript (SRT, VTT or plain text)</span>
            <Textarea
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              placeholder="Paste what the video says…"
              className="min-h-[120px] font-mono text-[11px]"
            />
          </label>
        )}

        {selectedJob && !usePaste && <CoverageBar coverage={selectedJob.coverage} className="mt-2.5" compact />}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" size="md" onClick={() => void generate()} loading={busy} disabled={!source}>
            <Rocket size={14} /> Generate content package
          </Button>
          {ws.packages.length > 0 && (
            <Select
              value={pkg?.id ?? ""}
              onChange={(event) => {
                const found = ws.packages.find((item) => item.id === event.target.value);
                if (found) {
                  setPkg(found);
                  setWarnings([]);
                }
              }}
              className="h-9 w-auto min-w-[180px] text-[11px]"
              aria-label="Open a saved package"
            >
              <option value="">Saved packages…</option>
              {ws.packages.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} · {timeAgo(item.createdAt)}
                </option>
              ))}
            </Select>
          )}
        </div>

        {busy && (
          <div className="mt-2">
            <p className="flex items-center gap-1.5 text-[11px] text-[#8fb4ff]">
              <Loader2 size={12} className="animate-spin" /> {stage} ({progress.step}/{progress.total})
            </p>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#12203f]">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#2F6BFF,#A855F7)] transition-all"
                style={{ width: `${(progress.step / progress.total) * 100}%` }}
              />
            </div>
            <p className="mt-1 text-[9.5px] text-[#7f90b9]">
              Multiple AI calls: rewrite, battle, short-form scripts, scene prompts, hooks and per-platform
              descriptions. Each one spends your connected provider's quota.
            </p>
          </div>
        )}

        {!source && (
          <p className="mt-2 text-[10.5px] text-amber-200/80">
            Add a transcript first —{" "}
            <Link to="/intelligence" className="underline">
              run Video Intelligence
            </Link>{" "}
            or paste one above.
          </p>
        )}
        <ProviderHint />
      </Panel>

      {warnings.length > 0 && (
        <Panel className="border-amber-500/30 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
            <AlertTriangle size={13} /> Generated with warnings
          </p>
          <ul className="mt-1 space-y-0.5">
            {warnings.map((warning) => (
              <li key={warning} className="text-[10.5px] leading-relaxed text-amber-100/80">
                · {warning}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {!pkg ? (
        <EmptyState
          icon={<Package size={20} />}
          title="No package yet"
          description="Generate one from an analysed video, or open a saved package from the selector above."
        />
      ) : (
        <>
          <Panel className="p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-white">{pkg.title}</h2>
                <p className="mt-0.5 text-[10.5px] text-[#93a7cf]">
                  {new Date(pkg.createdAt).toLocaleString()} {pkg.provider ? `· ${pkg.provider}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                <CopyButton text={packageText} label="Copy all" />
                <Badge tone="success">
                  <CheckCircle2 size={11} /> Saved
                </Badge>
              </div>
            </div>
            {pkg.coverage && <CoverageBar coverage={pkg.coverage} className="mt-2.5" compact />}
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-[#22386a] bg-[#081430]/70 p-2">
                <p className="text-[9px] uppercase tracking-wide text-[#8598bf]">Original</p>
                <p className="text-[18px] font-extrabold text-[#d6e2fb]">{pkg.battle.original.total}</p>
              </div>
              <div className="rounded-lg border border-[#3d63c9]/50 bg-[#122a5f]/70 p-2">
                <p className="text-[9px] uppercase tracking-wide text-[#a9c4ff]">AI-improved</p>
                <p className="text-[18px] font-extrabold text-white">{pkg.battle.improved.total}</p>
              </div>
              <div className="rounded-lg border border-[#22386a] bg-[#081430]/70 p-2">
                <p className="text-[9px] uppercase tracking-wide text-[#8598bf]">Hooks</p>
                <p className="text-[18px] font-extrabold text-[#8fc4ff]">{pkg.hooks.length}</p>
              </div>
            </div>
          </Panel>

          <section className="grid gap-3 lg:grid-cols-2">
            <CopyBlock title="Original transcript" text={pkg.transcript} hint="Timestamped as analysed" />
            <CopyBlock title="Original script" text={pkg.originalScript} hint="What the video actually says" />
          </section>

          <Panel className="p-3.5">
            <SectionHeader
              icon={<FileText size={15} />}
              title="Improved script"
              subtitle={`Audience: ${pkg.improvedScript.audience}`}
              right={<CopyButton text={pkg.improvedScript.fullText} label="Copy script" />}
            />
            <div className="mt-2 space-y-1.5">
              <div className="rounded-lg border border-[#22386a] bg-[#061027]/70 p-2">
                <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#7fb0ff]">Hook</p>
                <p className="text-[12px] font-semibold text-white">{pkg.improvedScript.hook}</p>
                <CopyButton text={pkg.improvedScript.hook} label="Copy hook" size="xs" className="mt-1" />
              </div>
              {pkg.improvedScript.beats.map((beat, index) => (
                <p key={index} className="text-[11px] leading-relaxed text-[#d6e2fb]">
                  <span className="font-mono text-[9.5px] text-[#6f9bd8]">{beat.timecode}</span> {beat.narration}
                </p>
              ))}
              <p className="text-[11px] text-[#c9d7f5]">
                <span className="font-bold text-[#8fb4ff]">Ending:</span> {pkg.improvedScript.ending}
              </p>
              <p className="text-[11px] text-[#c9d7f5]">
                <span className="font-bold text-[#8fb4ff]">CTA:</span> {pkg.improvedScript.cta}
              </p>
            </div>
          </Panel>

          <Panel className="p-3.5">
            <SectionHeader
              icon={<Sparkles size={15} />}
              title="Alternative hooks"
              subtitle={`${pkg.hooks.length} options`}
              right={<CopyButton text={pkg.hooks.map((hook, i) => `${i + 1}. ${hook.hook}`).join("\n")} label="Copy all hooks" />}
            />
            <ul className="mt-2 space-y-1.5">
              {pkg.hooks.map((hook, index) => (
                <li key={index} className="flex items-start justify-between gap-2 rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                  <div>
                    <p className="text-[11.5px] font-semibold text-white">
                      {index + 1}. {hook.hook}
                    </p>
                    {hook.why && <p className="mt-0.5 text-[10px] text-[#8598bf]">{hook.why}</p>}
                  </div>
                  <CopyButton text={hook.hook} label="Copy" size="xs" />
                </li>
              ))}
            </ul>
          </Panel>

          {pkg.moments && pkg.moments.length > 0 && (
            <Panel className="p-3.5">
              <SectionHeader
                icon={<Sparkles size={15} />}
                title="Key moments & clip candidates"
                subtitle="Transcript-derived beats are labelled; AI judgements are separate. No invented engagement numbers."
                right={
                  <CopyButton
                    text={pkg.moments
                      .map(
                        (moment) =>
                          `[${Math.floor(moment.start / 60)}:${String(Math.floor(moment.start % 60)).padStart(2, "0")}] ${momentLabel(moment.kind)}\n"${moment.quote}"\n${moment.why}`,
                      )
                      .join("\n\n")}
                    label="Copy all moments"
                  />
                }
              />
              <ul className="mt-2 space-y-1.5">
                {pkg.moments.map((moment) => (
                  <li key={moment.id} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[9.5px] font-bold text-[#6f9bd8]">
                          {formatDuration(moment.start)}–{formatDuration(moment.end)}
                        </span>{" "}
                        <Badge tone={moment.kind === "clip" ? "brand" : moment.source === "ai" ? "info" : "neutral"}>
                          {momentLabel(moment.kind)}
                        </Badge>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[#d6e2fb]">“{moment.quote}”</p>
                        <p className="mt-0.5 text-[10px] leading-snug text-[#8598bf]">{moment.why}</p>
                      </div>
                      <CopyButton text={`${moment.quote}\n${moment.why}`} label="Copy" size="xs" />
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <section className="grid gap-3 lg:grid-cols-2">
            {pkg.timed.map((script) => (
              <Panel key={script.seconds} className="p-3.5">
                <SectionHeader
                  icon={<Clapperboard size={15} />}
                  title={`${script.seconds}-second script`}
                  subtitle={`${script.wordCount} words · ~${script.estimatedSeconds}s`}
                  right={<CopyButton text={script.fullText} label="Copy" />}
                />
                <p className="mt-2 text-[11.5px] font-semibold text-white">{script.hook}</p>
                <ol className="mt-1.5 space-y-1">
                  {script.scenes.map((scene, index) => (
                    <li key={index} className="text-[10.5px] leading-relaxed text-[#c9d7f5]">
                      <span className="font-mono text-[9px] text-[#6f9bd8]">{scene.timecode}</span> {scene.narration}
                      <span className="block text-[9.5px] text-[#8598bf]">
                        {scene.onScreenText ? `Text: ${scene.onScreenText} · ` : ""}
                        {scene.sound ? `Sound: ${scene.sound} · ` : ""}
                        Edit: {scene.editing}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="mt-1.5 text-[10.5px] text-[#c9d7f5]">
                  <span className="font-bold text-[#8fb4ff]">CTA:</span> {script.cta}
                </p>
              </Panel>
            ))}
          </section>

          <Panel className="p-3.5">
            <SectionHeader icon={<Package size={15} />} title="Viral comparison report" subtitle={pkg.battle.disclaimer} />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-[#2a3a63] bg-[#0a1734]/80 p-2 text-center">
                <p className="text-[9px] uppercase tracking-wide text-[#93a7cf]">Original</p>
                <p className="text-[24px] font-extrabold text-[#d6e2fb]">{pkg.battle.original.total}</p>
              </div>
              <div className="rounded-lg border border-[#3d63c9]/60 bg-[#152a5e] p-2 text-center">
                <p className="text-[9px] uppercase tracking-wide text-[#a9c4ff]">AI-improved</p>
                <p className="text-[24px] font-extrabold text-white">{pkg.battle.improved.total}</p>
              </div>
            </div>
            <div className="mt-2 grid gap-x-3 gap-y-1 sm:grid-cols-2">
              {BATTLE_DIMENSIONS.map((dimension) => (
                <div key={dimension.key} className="flex items-center justify-between text-[10px]">
                  <span className="text-[#a9bcdf]">{dimension.label}</span>
                  <span className="font-mono text-[#8598bf]">
                    {pkg.battle.original.scores[dimension.key]} →{" "}
                    <span className="font-bold text-[#8fc4ff]">{pkg.battle.improved.scores[dimension.key]}</span>
                  </span>
                </div>
              ))}
            </div>
            <ul className="mt-2 space-y-1">
              {pkg.battle.reasons.map((reason, index) => (
                <li key={index} className="text-[10.5px] leading-relaxed text-[#c9d7f5]">
                  · {reason}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel className="p-3.5" id="scenes">
            <SectionHeader
              icon={<ImageIcon size={15} />}
              title="Scene-by-scene breakdown"
              subtitle={`${pkg.scenes.length} scenes with matched narration, image and video prompts`}
              right={
                <CopyButton
                  text={pkg.scenes
                    .map((scene) => `Scene ${scene.index} (${scene.timecode})\n${scene.narration}\n\n${scene.image.text}\n\n${scene.video.text}`)
                    .join("\n\n---\n\n")}
                  label="Copy scenes"
                />
              }
            />
            <ol className="mt-2 space-y-2">
              {pkg.scenes.map((scene) => (
                <li key={scene.id} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                  <p className="text-[10px] font-bold text-[#8fb4ff]">
                    Scene {scene.index} · {scene.timecode}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#d6e2fb]">{scene.narration}</p>
                </li>
              ))}
            </ol>
          </Panel>

          <section id="image-prompts" className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-bold uppercase tracking-wide text-[#8fb4ff]">Image generation prompts</h2>
              <CopyButton
                text={pkg.scenes.map((scene) => `Scene ${scene.index}:\n${scene.image.text}`).join("\n\n")}
                label="Copy all image prompts"
              />
            </div>
            <div className="grid gap-2 lg:grid-cols-2">
              {pkg.scenes.map((scene) => (
                <div key={scene.id} className="glass-soft p-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10.5px] font-bold text-[#8fb4ff]">
                      Scene {scene.index} · {scene.image.aspect}
                    </p>
                    <CopyButton text={scene.image.text} label="Copy image prompt" size="xs" />
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[10.5px] leading-relaxed text-[#c9d7f5]">{scene.image.text}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="video-prompts" className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-bold uppercase tracking-wide text-[#8fb4ff]">Video generation prompts</h2>
              <CopyButton
                text={pkg.scenes.map((scene) => `Scene ${scene.index}:\n${scene.video.text}`).join("\n\n")}
                label="Copy all video prompts"
              />
            </div>
            <div className="grid gap-2 lg:grid-cols-2">
              {pkg.scenes.map((scene) => (
                <div key={scene.id} className="glass-soft p-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10.5px] font-bold text-[#8fb4ff]">{scene.video.duration} clip</p>
                    <CopyButton text={scene.video.text} label="Copy video prompt" size="xs" />
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[10.5px] leading-relaxed text-[#c9d7f5]">{scene.video.text}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="grid gap-3 lg:grid-cols-2">
            <CopyBlock title="Voiceover instructions" text={pkg.voiceoverNotes} />
            <CopyBlock title="Captions" text={pkg.captions} />
            <CopyBlock title="Hashtags" text={pkg.hashtags.join(" ")} />
            <CopyBlock title="Social description" text={pkg.description} />
            <CopyBlock title="Call to action" text={pkg.cta} className="lg:col-span-2" />
          </section>

          {pkg.platformDescriptions && Object.keys(pkg.platformDescriptions).length > 0 && (
            <Panel className="p-3.5">
              <SectionHeader
                icon={<Rocket size={15} />}
                title="Platform descriptions"
                subtitle="Written to each platform's conventions"
                right={
                  <CopyButton
                    text={PACKAGE_PLATFORMS.filter((platform) => pkg.platformDescriptions?.[platform.id])
                      .map((platform) => `${platform.label}:\n${pkg.platformDescriptions?.[platform.id]}`)
                      .join("\n\n")}
                    label="Copy all"
                  />
                }
              />
              <ul className="mt-2 space-y-1.5">
                {PACKAGE_PLATFORMS.map((platform) => {
                  const description = pkg.platformDescriptions?.[platform.id];
                  if (!description) return null;
                  return (
                    <li key={platform.id} className="rounded-lg border border-[#1d2f58] bg-[#081430]/70 p-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-[#8fb4ff]">{platform.label}</p>
                        <CopyButton text={description} label="Copy" size="xs" />
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-[11px] leading-relaxed text-[#d6e2fb]">
                        {description}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <div className="flex justify-center pb-2">
            <Button variant="primary" size="lg" onClick={() => void copy(packageText, "Complete content package")}>
              <CopyIcon size={16} /> Copy complete content package
            </Button>
          </div>
          <p className="pb-2 text-center text-[9.5px] leading-relaxed text-[#7f90b9]">
            {pkg.scenes.length} scene prompts · {pkg.timed.length} timed scripts · saved locally in this browser (Settings exports it).
          </p>
        </>
      )}
    </div>
  );
}
