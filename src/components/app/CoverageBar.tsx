import { AlertTriangle } from "lucide-react";
import type { VideoCoverage } from "@/lib/types";
import { formatTimestamp } from "@/lib/intelligence";
import { cn } from "@/lib/utils";

export function CoverageBar({
  coverage,
  className,
  compact = false,
}: {
  coverage: VideoCoverage;
  className?: string;
  compact?: boolean;
}) {
  const value = Math.min(100, Math.max(0, coverage.percent));
  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-center justify-between text-[11px] font-semibold">
        <span className="text-[#c3d3f5]">
          Video Analysed: {formatTimestamp(coverage.analysedSeconds)} / {formatTimestamp(coverage.totalSeconds)}
        </span>
        <span className="text-[#7fe3b0]">{value}% Coverage</span>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#12203f]">
        <div
          className="h-full rounded-full bg-[linear-gradient(90deg,#22c55e,#3DDCFF)] transition-all duration-700"
          style={{ width: `${value}%` }}
          role="progressbar"
          aria-valuenow={value}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Video processing coverage"
        />
      </div>
      {!compact && (
        <p className="mt-1.5 text-[10px] leading-snug text-[#7f90b9]">
          Processing coverage via {coverage.method}. This measures how much of the video was actually analysed — it is
          not a prediction of views or virality.
        </p>
      )}
      {!compact && coverage.warnings.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {coverage.warnings.slice(0, 3).map((warning) => (
            <li key={warning} className="flex items-start gap-1.5 text-[10px] leading-snug text-amber-200/80">
              <AlertTriangle size={11} className="mt-0.5 shrink-0" />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
