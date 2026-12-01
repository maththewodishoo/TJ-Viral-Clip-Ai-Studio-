import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { useToast } from "./toast";
import { cn } from "@/lib/utils";

export function useCopyAction() {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async (text: string, label = "Copied") => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
      toast.push(`${label} to clipboard.`, "success");
    } else {
      toast.push("Clipboard blocked. Select the text and copy manually.", "error");
    }
    return ok;
  };

  return { copied, copy };
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  className,
  size = "sm",
  disabled,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  size?: "xs" | "sm";
  disabled?: boolean;
}) {
  const { copied, copy } = useCopyAction();
  return (
    <button
      type="button"
      disabled={disabled || !text}
      onClick={() => void copy(text, label)}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg border font-semibold transition disabled:opacity-40",
        size === "xs" ? "px-2 py-1 text-[10px]" : "px-2.5 py-1.5 text-[11px]",
        copied
          ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
          : "border-[#2a4278] bg-white/[0.05] text-[#c3d3f5] hover:border-[#3b5ca8] hover:text-white",
        className,
      )}
      aria-live="polite"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? copiedLabel : label}
    </button>
  );
}

export function CopyBlock({
  title,
  text,
  hint,
  className,
  children,
}: {
  title: string;
  text: string;
  hint?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("glass-soft p-3", className)}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-white">{title}</h3>
          {hint && <p className="mt-0.5 text-[10.5px] leading-snug text-[#8494bd]">{hint}</p>}
        </div>
        <CopyButton text={text} label="Copy" />
      </div>
      <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[#1c2c55] bg-[#040a1e]/80 p-2.5 text-[11.5px] leading-relaxed text-[#c9d7f5]">
        {children ?? text}
      </pre>
    </div>
  );
}
