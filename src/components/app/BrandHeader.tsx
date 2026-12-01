import { Link } from "react-router-dom";
import { Crown, Settings } from "lucide-react";

export function LogoMark({ size = 56 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="TJ Universal Video Intelligence AI logo"
      className="shrink-0 drop-shadow-[0_0_14px_rgba(47,107,255,0.65)]"
    >
      <defs>
        <linearGradient id="tjv-logo-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3DDCFF" />
          <stop offset="48%" stopColor="#2F6BFF" />
          <stop offset="100%" stopColor="#A855F7" />
        </linearGradient>
        <linearGradient id="tjv-logo-b" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#3DDCFF" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="16" fill="#071233" stroke="url(#tjv-logo-a)" strokeWidth="2.5" />
      <path d="M8 20 L20 8 H30 L14 26 Z" fill="url(#tjv-logo-b)" opacity="0.9" />
      <path d="M22 44 L44 31 L22 18 Z" fill="none" stroke="url(#tjv-logo-a)" strokeWidth="4" strokeLinejoin="round" />
      <path d="M28 38 L38 31.5 L28 25 Z" fill="url(#tjv-logo-a)" />
      <circle cx="48" cy="46" r="3" fill="#3DDCFF" />
    </svg>
  );
}

export function BrandHeader({ compact = false }: { compact?: boolean }) {
  return (
    <header className="relative flex items-start gap-3 pt-1">
      <LogoMark size={compact ? 44 : 58} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1
              className={`neon-title font-extrabold leading-[0.95] tracking-tight ${
                compact ? "text-[21px]" : "text-[26px] sm:text-[30px]"
              }`}
            >
              TJ UNIVERSAL
            </h1>
            <p
              className={`brand-text font-extrabold uppercase leading-tight tracking-tight ${
                compact ? "text-[13px]" : "text-[16px] sm:text-[18px]"
              }`}
            >
              Video Intelligence AI
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300/60 bg-amber-300/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-200">
              <Crown size={10} className="fill-amber-300 text-amber-300" /> Pro
            </span>
            <Link
              to="/settings"
              aria-label="Settings"
              className="grid h-8 w-8 place-items-center rounded-lg border border-[#2b4278] bg-[#0c1938]/80 text-[#9fb6e4] transition hover:text-white"
            >
              <Settings size={16} />
            </Link>
          </div>
        </div>
        <p className="mt-1.5 text-[12px] font-medium leading-snug text-[#b9c9ea] sm:text-[13px]">
          Watch Any Video. Understand Everything.
          <br />
          Create Something Better.
        </p>
      </div>
    </header>
  );
}
