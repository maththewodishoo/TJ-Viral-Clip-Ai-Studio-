import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Cloud, Cpu, Ellipsis, History, Home, X } from "lucide-react";
import { NAV_ITEMS } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/", label: "Home", icon: Home, match: ["/"] },
  { to: "/library", label: "History", icon: History, match: ["/library"] },
  { to: "/providers", label: "AI Models", icon: Cpu, match: ["/providers"] },
  { to: "/settings", label: "API", icon: Cloud, match: ["/settings"] },
];

export function MobileTabBar() {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setMoreOpen(false), [location.pathname]);
  useEffect(() => {
    document.body.style.overflow = moreOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [moreOpen]);

  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMoreOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[82vh] overflow-y-auto rounded-t-3xl border-t border-[#24407a] bg-[#061027] pb-safe animate-fade-up">
            <div className="sticky top-0 flex items-center justify-between border-b border-[#1b2c55] bg-[#061027]/95 px-4 py-3 backdrop-blur">
              <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-white">All studio tools</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close"
                className="grid h-8 w-8 place-items-center rounded-lg border border-[#2a4278] text-[#9fb6e4]"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 p-3">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2 rounded-xl border p-2.5 text-[12px] font-medium transition",
                      isActive
                        ? "border-[#3d63c9] bg-[#122a5f] text-white"
                        : "border-[#1d2f58] bg-[#0a1734]/70 text-[#b7c9ec]",
                    )
                  }
                >
                  <item.icon size={15} className="shrink-0 text-[#7fb0ff]" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        </div>
      )}

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#1d3160] bg-[#040c20]/96 pb-safe backdrop-blur-xl lg:hidden"
        aria-label="App navigation"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {TABS.map((tab) => {
            const active = tab.match.includes(location.pathname);
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === "/"}
                className={cn(
                  "relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[10px] font-semibold transition",
                  active ? "text-[#8fc4ff]" : "text-[#8598bf]",
                )}
              >
                {active && (
                  <span className="absolute inset-x-4 top-0 h-[2px] rounded-full bg-[linear-gradient(90deg,#3DDCFF,#7B3BFF)]" />
                )}
                <tab.icon
                  size={20}
                  className={active ? "drop-shadow-[0_0_10px_rgba(90,160,255,0.9)]" : ""}
                  strokeWidth={active ? 2.4 : 1.9}
                />
                <span>{tab.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn(
              "relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[10px] font-semibold transition",
              moreOpen ? "text-[#8fc4ff]" : "text-[#8598bf]",
            )}
            aria-haspopup="dialog"
          >
            <Ellipsis size={20} strokeWidth={2.2} />
            <span>More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
