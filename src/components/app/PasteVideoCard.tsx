import { useRef, useState } from "react";
import { Link2, Play, Upload, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { parseVideoUrl } from "@/lib/platforms";
import { setPendingFile } from "@/lib/handoff";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

const PLATFORMS = [
  { id: "youtube", label: "YouTube", example: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", color: "#ef4444", glyph: "▶" },
  { id: "tiktok", label: "TikTok", example: "https://www.tiktok.com/@creator/video/7300000000000000000", color: "#22d3ee", glyph: "♪" },
  { id: "instagram", label: "Instagram", example: "https://www.instagram.com/reel/Cxxxxxxxxx/", color: "#e1306c", glyph: "◎" },
  { id: "facebook", label: "Facebook", example: "https://www.facebook.com/watch/?v=1234567890", color: "#3b82f6", glyph: "f" },
  { id: "x", label: "X / Twitter", example: "https://x.com/creator/status/1234567890", color: "#e2e8f0", glyph: "𝕏" },
] as const;

export function PasteVideoCard({
  initialUrl = "",
  onAnalyse,
  ctaLabel = "Analyze Video",
  autoFocus = false,
}: {
  initialUrl?: string;
  onAnalyse?: (url: string) => void;
  ctaLabel?: string;
  autoFocus?: boolean;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [error, setError] = useState<string | null>(null);
  const [activePlatform, setActivePlatform] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const toast = useToast();

  const parsed = url.trim() ? parseVideoUrl(url) : null;

  const submit = () => {
    const result = parseVideoUrl(url);
    if (!result.valid) {
      setError(result.reason ?? "That link is not supported.");
      return;
    }
    setError(null);
    const target = result.normalized ?? url.trim();
    if (onAnalyse) onAnalyse(target);
    else navigate(`/intelligence?url=${encodeURIComponent(target)}`);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setUrl(text.trim());
      setError(null);
    } catch {
      toast.push("Clipboard access was blocked. Paste the link manually.", "error");
    }
  };

  return (
    <section className="glass glass-glow p-3.5 sm:p-4" aria-labelledby="paste-video-heading">
      <div className="mb-3 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl border border-[#3f6fe0]/50 bg-[#123068] text-[#7fc4ff]">
          <Link2 size={17} />
        </span>
        <h2 id="paste-video-heading" className="text-[15px] font-bold text-white sm:text-base">
          Paste Your Video Link Here
        </h2>
      </div>

      <div className="relative">
        <input
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
          autoFocus={autoFocus}
          placeholder="https://www.youtube.com/watch?v=…"
          aria-label="Video URL"
          aria-invalid={Boolean(error)}
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="h-12 w-full rounded-xl border border-[#25407a] bg-[#040c22]/85 px-3.5 pr-20 text-[12.5px] text-white placeholder:text-[#63779f] focus:border-[#3d7bff] focus:outline-none focus:ring-2 focus:ring-[#2F6BFF]/25"
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {url && (
            <button
              type="button"
              onClick={() => {
                setUrl("");
                setError(null);
              }}
              aria-label="Clear link"
              className="rounded-md p-2 text-[#8fa3cc] hover:bg-white/10 hover:text-white"
            >
              <X size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={paste}
            aria-label="Paste from clipboard"
            className="rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#7fc4ff] hover:text-white"
          >
            Paste
          </button>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-6 gap-1.5">
        {PLATFORMS.map((platform) => (
          <button
            key={platform.id}
            type="button"
            onClick={() => {
              setActivePlatform(platform.id === activePlatform ? null : platform.id);
              setUrl(platform.example);
              setError(null);
            }}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 transition",
              activePlatform === platform.id
                ? "border-[#3d7bff] bg-[#122a5f]"
                : "border-[#22386a] bg-[#0a1734]/80 hover:border-[#31508f]",
            )}
            aria-pressed={activePlatform === platform.id}
          >
            <span className="grid h-6 w-6 place-items-center rounded-md text-[13px] font-bold" style={{ color: platform.color }}>
              {platform.glyph}
            </span>
            <span className="w-full text-center text-[10px] font-semibold leading-[1.05] text-[#b9c9ea]">
              {platform.label}
            </span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowMore((value) => !value)}
          className={cn(
            "flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 transition",
            showMore ? "border-[#3d7bff] bg-[#122a5f]" : "border-[#22386a] bg-[#0a1734]/80 hover:border-[#31508f]",
          )}
          aria-expanded={showMore}
        >
          <span className="grid h-6 w-6 place-items-center rounded-md text-[14px] font-bold text-[#93b4ee]">⋯</span>
          <span className="text-[10px] font-semibold leading-[1.05] text-[#b9c9ea]">More</span>
        </button>
      </div>

      {showMore && (
        <p className="mt-2 rounded-lg border border-[#22386a] bg-[#081430]/80 p-2 text-[10px] leading-relaxed text-[#9db0d8]">
          Also supported: <strong className="text-[#cfe0ff]">Vimeo</strong> and direct{" "}
          <strong className="text-[#cfe0ff]">.mp4 / .webm / .mov</strong> links. Private, DRM-protected or
          age-gated videos cannot be processed — the app reports that instead of inventing a transcript.
        </p>
      )}

      {error && <p className="mt-2 text-[11px] font-medium text-rose-300">{error}</p>}
      {!error && parsed?.valid && (
        <p className="mt-2 text-[11px] font-medium text-emerald-300">Detected: {parsed.platformLabel}</p>
      )}
      {!error && !parsed && (
        <p className="mt-2 text-[10.5px] text-[#7f90b9]">
          YouTube · Shorts · TikTok · Instagram · Facebook · X · Vimeo · direct video links
        </p>
      )}

      <button type="button" onClick={submit} className="btn-neon mt-3 h-[52px] w-full text-[16px]">
        <Play size={19} className="fill-white" />
        {ctaLabel}
      </button>

      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-[#8fc4ff] hover:text-white"
        >
          <Upload size={12} /> Or upload a video/audio file
        </button>
        <span className="text-[9.5px] text-[#6f82ab]">Respects platform restrictions</span>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="video/*,audio/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (file.size > 100 * 1024 * 1024) {
            toast.push("That file is over 100 MB. Use a smaller file or the processing service.", "error");
            return;
          }
          setPendingFile(file);
          toast.push(`Loaded ${file.name}. Transcribe it next.`, "success");
          navigate("/transcription?upload=1");
        }}
      />
    </section>
  );
}
