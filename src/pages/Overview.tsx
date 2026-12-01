import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Clapperboard,
  FileText,
  Flame,
  Image as ImageIcon,
  PenLine,
  Play,
  Rocket,
  TrendingUp,
  Trophy,
  Video,
} from "lucide-react";
import { BrandHeader } from "@/components/app/BrandHeader";
import { CoverageBar } from "@/components/app/CoverageBar";
import { PasteVideoCard } from "@/components/app/PasteVideoCard";
import { StatsRow } from "@/components/dashboard/StatsRow";
import { PerformanceChart } from "@/components/dashboard/PerformanceChart";
import { RecentProjects } from "@/components/dashboard/RecentProjects";
import { TrendingTopics } from "@/components/dashboard/TrendingTopics";
import { SystemStatus } from "@/components/dashboard/SystemStatus";
import { ApiSetupPanel } from "@/components/dashboard/ApiSetupPanel";
import { useWorkspace } from "@/lib/store";
import { buildSeries, hasSeriesData, type Range } from "@/lib/stats";
import { formatDuration, timeAgo } from "@/lib/utils";
import { PLATFORM_LABEL } from "@/lib/platforms";
import { cn } from "@/lib/utils";

const TOOLS = [
  { to: "/intelligence", label: "Video Intelligence", icon: Video, color: "#a78bfa", border: "rgba(139,92,246,0.45)" },
  { to: "/transcription", label: "Transcript Studio", icon: FileText, color: "#38e0d0", border: "rgba(56,224,208,0.4)" },
  { to: "/battle", label: "Viral Script Battle", icon: Trophy, color: "#fbbf24", border: "rgba(251,191,36,0.42)" },
  { to: "/script-studio", label: "Script Rewriter", icon: PenLine, color: "#c084fc", border: "rgba(192,132,252,0.42)" },
  { to: "/hooks", label: "Hook Generator", icon: Flame, color: "#fb923c", border: "rgba(251,146,60,0.42)" },
  { to: "/image-prompts", label: "Image Prompt Studio", icon: ImageIcon, color: "#4ade80", border: "rgba(74,222,128,0.4)" },
  { to: "/package#video-prompts", label: "Video Prompt Studio", icon: Clapperboard, color: "#60a5fa", border: "rgba(96,165,250,0.42)" },
  { to: "/package", label: "Content Generator", icon: Rocket, color: "#f472b6", border: "rgba(244,114,182,0.42)" },
] as const;

function RecentAnalysisCard() {
  const ws = useWorkspace();
  const job = ws.videoJobs[0];
  const project = ws.projects[0];

  if (!job && !project) {
    return (
      <Link to="/intelligence" className="glass flex items-center gap-3 p-3 transition hover:border-[#3d63c9]">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-[#2b4577] bg-[#0d1c3d] text-[#7fb0ff]">
          <Play size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-white">Paste your first video link</p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#93a7cf]">
            We&apos;ll fetch public metadata, transcribe it and show how much was actually analysed.
          </p>
        </div>
        <span className="grid h-8 w-8 place-items-center rounded-full border border-[#2f4c86] text-[#9fc0ff]">›</span>
      </Link>
    );
  }

  if (job) {
    return (
      <Link
        to={`/intelligence?job=${encodeURIComponent(job.id)}`}
        className="glass block p-3 transition hover:border-[#3d63c9]"
      >
        <div className="flex gap-3">
          <div className="relative h-[72px] w-[112px] shrink-0 overflow-hidden rounded-xl border border-[#24407a] bg-[#0a1734]">
            {job.thumbnail ? (
              <img src={job.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
            ) : (
              <div className="grid h-full w-full place-items-center bg-[linear-gradient(150deg,#16255a,#4c1d95)] text-[#c4b5fd]">
                <Play size={22} />
              </div>
            )}
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid h-9 w-9 place-items-center rounded-full border border-white/70 bg-black/40 text-white backdrop-blur-sm">
                <Play size={14} className="fill-white" />
              </span>
            </span>
            {job.duration ? (
              <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-semibold text-white">
                {formatDuration(job.duration)}
              </span>
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="line-clamp-2 text-[13.5px] font-bold leading-snug text-white">{job.title}</h3>
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-[#2f4c86] text-[12px] text-[#9fc0ff]">
                ›
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-[#9db0d8]">
              <span className="grid h-3.5 w-3.5 place-items-center rounded-[3px] bg-rose-600 text-[7px] font-bold text-white">
                ▶
              </span>
              <span>{PLATFORM_LABEL[job.platform] ?? "Video"}</span>
              {job.duration ? <span>· {formatDuration(job.duration)}</span> : null}
            </div>
            <span className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[10.5px] font-bold text-emerald-300">
              <span className="grid h-3 w-3 place-items-center rounded-full bg-emerald-400 text-[8px] text-[#04180f]">✓</span>
              Analysis Complete!
            </span>
          </div>
        </div>
        <CoverageBar coverage={job.coverage} className="mt-2.5" compact />
      </Link>
    );
  }

  return (
    <Link to="/library" className="glass block p-3 transition hover:border-[#3d63c9]">
      <div className="flex items-center gap-3">
        <div className="relative h-[64px] w-[104px] shrink-0 overflow-hidden rounded-xl border border-[#24407a] bg-[#0a1734]">
          {project!.thumbnail ? (
            <img src={project!.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <div className="grid h-full w-full place-items-center bg-[linear-gradient(150deg,#16255a,#4c1d95)] text-[#c4b5fd]">
              <Play size={20} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-[13px] font-bold text-white">{project!.title}</h3>
          <p className="mt-0.5 text-[10.5px] text-[#93a7cf]">
            {PLATFORM_LABEL[project!.platform]} · {timeAgo(project!.updatedAt)}
          </p>
          <p className="mt-1 text-[10px] text-[#7f90b9]">Run Video Intelligence to measure real coverage.</p>
        </div>
      </div>
    </Link>
  );
}

function ToolGrid() {
  return (
    <section aria-labelledby="studio-tools">
      <h2 id="studio-tools" className="sr-only">
        Studio tools
      </h2>
      <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
        {TOOLS.map((tool) => (
          <Link
            key={tool.to}
            to={tool.to}
            className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border bg-tile-gradient px-1 py-3 text-center backdrop-blur-sm transition hover:brightness-125"
            style={{ borderColor: tool.border }}
          >
            <tool.icon size={21} style={{ color: tool.color }} className="drop-shadow-[0_0_10px_currentColor]" />
            <span className="text-[9.5px] font-semibold leading-[1.15] text-[#dbe6ff] sm:text-[10.5px]">
              {tool.label.split(" ").map((word, index) => (
                <span key={`${word}-${index}`} className="block">
                  {word}
                </span>
              ))}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function ViralPromo() {
  return (
    <Link
      to="/battle"
      className="glass flex items-center gap-3 border-[#3d63c9]/45 p-3 transition hover:border-[#5b83e8]"
    >
      <TrendingUp size={44} className="shrink-0 text-[#7c9cff]" strokeWidth={1.6} />
      <div className="min-w-0 flex-1">
        <h2 className="text-[14px] font-extrabold leading-tight text-white">Create Viral Content That Performs Better</h2>
        <p className="mt-0.5 text-[10.5px] leading-snug text-[#9db0d8]">
          Get stronger hooks, better scripts and higher engagement!
        </p>
      </div>
      <span className="shrink-0 rounded-full border border-[#7a5cff]/60 bg-[linear-gradient(96deg,#3b2a94,#7c3aed)] px-3 py-2 text-[10.5px] font-bold text-white shadow-[0_8px_24px_-12px_rgba(124,58,237,0.9)]">
        Start Now →
      </span>
    </Link>
  );
}

function RecentActivity() {
  const ws = useWorkspace();
  const items = useMemo(() => {
    const jobs = ws.videoJobs.slice(0, 3).map((job) => ({
      id: job.id,
      title: job.title,
      meta: `${PLATFORM_LABEL[job.platform] ?? "Video"} · ${timeAgo(job.createdAt)}`,
      status: "Complete",
      to: `/intelligence?job=${encodeURIComponent(job.id)}`,
      thumbnail: job.thumbnail,
    }));
    if (jobs.length) return jobs;
    return ws.projects.slice(0, 3).map((project) => ({
      id: project.id,
      title: project.title,
      meta: `${PLATFORM_LABEL[project.platform]} · ${timeAgo(project.updatedAt)}`,
      status: project.status === "ready" ? "Complete" : "Draft",
      to: "/library",
      thumbnail: project.thumbnail,
    }));
  }, [ws]);

  return (
    <section aria-labelledby="recent-activity">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="recent-activity" className="flex items-center gap-1.5 text-[13.5px] font-bold text-white">
          <span className="text-[#8fb4ff]">◷</span> Recent Activity
        </h2>
        <Link to="/library" className="text-[11px] font-semibold text-[#8fc4ff]">
          View All →
        </Link>
      </div>
      {items.length === 0 ? (
        <div className="glass p-4 text-center text-[11.5px] text-[#93a7cf]">
          Nothing analysed yet. Paste a link above to create your first analysis.
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={item.to} className="glass flex items-center gap-2.5 p-2 transition hover:border-[#3d63c9]">
                <div className="h-10 w-14 shrink-0 overflow-hidden rounded-lg border border-[#24407a] bg-[#0a1734]">
                  {item.thumbnail ? (
                    <img src={item.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="grid h-full w-full place-items-center bg-[linear-gradient(150deg,#16255a,#4c1d95)] text-[10px] text-[#c4b5fd]">
                      ▶
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-semibold text-white">{item.title}</p>
                  <p className="text-[9.5px] text-[#8598bf]">{item.meta}</p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold",
                    item.status === "Complete"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300",
                  )}
                >
                  {item.status}
                </span>
                <span className="text-[13px] text-[#7f90b9]">›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Overview() {
  const ws = useWorkspace();
  const [range, setRange] = useState<Range>("7D");
  const series = useMemo(() => buildSeries(ws, range), [ws, range]);

  return (
    <div className="mx-auto w-full max-w-[560px] space-y-3.5 pb-2 lg:max-w-6xl">
      <BrandHeader />
      <PasteVideoCard />
      <RecentAnalysisCard />
      <ToolGrid />
      <ViralPromo />
      <RecentActivity />

      <section className="hidden space-y-3 border-t border-[#1b2c55] pt-4 lg:block" aria-label="Studio analytics">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.16em] text-[#8fb4ff]">Studio analytics</h2>
          <p className="text-[10.5px] text-[#7f90b9]">Computed from your saved records</p>
        </div>
        <StatsRow ws={ws} />
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <PerformanceChart points={series} range={range} onRange={setRange} hasData={hasSeriesData(series)} />
          <div className="space-y-3">
            <RecentProjects />
            <TrendingTopics />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <SystemStatus />
          <ApiSetupPanel />
        </div>
      </section>
    </div>
  );
}
