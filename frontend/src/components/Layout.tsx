import { useEffect, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { track } from "../lib/offline";
import { useSession } from "../lib/session";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
const TABS: { to: string; label: string; icon: ReactNode }[] = [
  { to: "/", label: "Home", icon: icon("M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z") },
  { to: "/search", label: "Search", icon: icon("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5") },
  { to: "/map", label: "Map", icon: icon("M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14") },
  { to: "/saved", label: "Saved", icon: icon("M6 3h12v18l-6-4-6 4z") },
  { to: "/settings", label: "Settings", icon: icon("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15.1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z") },
];

export default function Layout() {
  const { online, pending } = useSession();
  const location = useLocation();
  useEffect(() => track("page_view", { path: location.pathname, offline: !navigator.onLine }), [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[2000] focus:bg-white focus:p-2">Skip to content</a>
      {/* Bottom tab bar on phones, side rail on larger screens. */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-[1000] border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:static md:w-24 md:border-r md:border-t-0 md:pt-4">
        <ul className="grid grid-cols-5 md:grid-cols-1 md:gap-2">
          {TABS.map((t) => (
            <li key={t.to}>
              <NavLink to={t.to} end={t.to === "/"}
                className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${isActive ? "text-sky-800" : "text-slate-600"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700`}>
                {({ isActive }) => <><span className={isActive ? "rounded-full bg-sky-100 px-4 py-0.5" : "px-4 py-0.5"}>{t.icon}</span>{t.label}</>}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex-1 pb-20 md:pb-0">
        <header className="sticky top-0 z-[900] flex items-center gap-2 border-b border-slate-200 bg-sky-900 px-4 py-3 text-white">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <span className="font-bold">FieldLens</span>
          <span role="status" aria-live="polite" className="ml-auto text-xs">
            {!online ? <span className="rounded-full bg-amber-400 px-2 py-1 font-semibold text-amber-950">Offline{pending ? ` · ${pending} to sync` : ""}</span>
              : pending ? <span className="rounded-full bg-sky-700 px-2 py-1">Syncing {pending}…</span> : null}
          </span>
        </header>
        <main id="main" className="mx-auto max-w-3xl px-3 py-4"><Outlet /></main>
      </div>
    </div>
  );
}

export function CacheNotice({ fromCache, savedAt }: { fromCache: boolean; savedAt: number | null }) {
  if (!fromCache || !savedAt) return null;
  return <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Showing saved data from {new Date(savedAt).toLocaleString()}.</p>;
}

export function PartyTag({ party }: { party: string }) {
  const style = party.startsWith("D") ? "bg-blue-100 text-blue-900" : party.startsWith("R") ? "bg-red-100 text-red-900" : "bg-slate-100 text-slate-800";
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${style}`}>{party[0]}</span>;
}
