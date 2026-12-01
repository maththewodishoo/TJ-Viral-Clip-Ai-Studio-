import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar, SidebarNav } from "./Sidebar";
import { Topbar } from "./Topbar";
import { MobileTabBar } from "@/components/app/MobileTabBar";

export function AppShell() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="min-h-screen">
      <Sidebar />
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[268px] flex-col border-r border-[#1b2c55] bg-[#050d22] animate-fade-up">
            <SidebarNav onNavigate={() => setOpen(false)} onClose={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-[232px]">
        <div className="hidden lg:block">
          <Topbar onMenu={() => setOpen(true)} />
        </div>
        <main className="mx-auto w-full max-w-[1600px] px-3 pb-[92px] pt-3 sm:px-5 sm:pt-4 lg:pb-10">
          <Outlet />
        </main>
      </div>
      <MobileTabBar />
    </div>
  );
}

export function PageHeader({
  title,
  description,
  icon,
  actions,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {icon && (
          <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#2f5aa8]/40 bg-[#12295c]/70 text-[#8fc4ff]">
            {icon}
          </span>
        )}
        <div>
          <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">{title}</h1>
          <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-[#93a7cf]">{description}</p>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
