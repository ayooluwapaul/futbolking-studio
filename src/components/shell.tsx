"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-screen max-w-6xl px-4 pb-24 sm:px-6">
      <StudioNav />
      {children}
    </div>
  );
}

function StudioNav() {
  const pathname = usePathname();
  const jobId = pathname.match(/^\/jobs\/(?!new$)([^/]+)/)?.[1] ?? null;
  const [title, setTitle] = useState<string | null>(null);

  useEffect(() => {
    if (!jobId) {
      setTitle(null);
      return;
    }
    let stop = false;
    void fetch(`/api/jobs/${jobId}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!stop) setTitle(body?.job?.title ?? null);
      })
      .catch(() => {
        if (!stop) setTitle(null);
      });
    return () => {
      stop = true;
    };
  }, [jobId]);

  const home = pathname === "/";
  const creating = pathname.startsWith("/jobs/new");

  return (
    <header className="sticky top-0 z-40 -mx-4 mb-8 border-b border-line bg-ink/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full border border-gold/50 text-gold">
            <Crown />
          </span>
          <span>
            <span className="block font-serif text-lg leading-none tracking-tight">FutbolKing</span>
            <span className="text-[11px] uppercase tracking-[0.22em] text-muted">Studio</span>
          </span>
        </Link>
        <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Studio">
          <NavItem href="/" active={home}>
            Home
          </NavItem>
          <NavItem href="/jobs/new" active={creating}>
            New production
          </NavItem>
          <a className="rounded-full px-3 py-2 text-muted hover:text-paper" href="https://www.youtube.com/@FutbolKing08">
            YouTube
          </a>
        </nav>
      </div>
      {jobId && (
        <p className="mt-3 flex min-w-0 items-center gap-2 text-sm">
          <Link href="/" className="shrink-0 text-accent hover:text-accent-2">
            ← All productions
          </Link>
          <span className="text-muted">/</span>
          <span className="truncate font-serif text-base text-paper">{title || jobId}</span>
        </p>
      )}
    </header>
  );
}

function NavItem({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-2 ${active ? "bg-accent-fill text-white" : "text-paper hover:bg-white/5"}`}
    >
      {children}
    </Link>
  );
}

function Crown() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 12.5h12M3 11l1.2-6 3.3 3.2L8 3l2.5 5.2L13.8 5 15 11" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
