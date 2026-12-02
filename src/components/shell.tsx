import Link from "next/link";

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-screen max-w-6xl px-4 pb-24 sm:px-6">
      <header className="flex items-center justify-between gap-4 py-5">
        <Link href="/" className="group flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full border border-gold/50 text-gold">
            <Crown />
          </span>
          <span>
            <span className="block font-serif text-lg leading-none tracking-tight">FutbolKing</span>
            <span className="text-[11px] uppercase tracking-[0.22em] text-muted">Studio</span>
          </span>
        </Link>
        <nav className="flex items-center gap-4 text-sm text-muted">
          <a className="hover:text-paper" href="https://www.youtube.com/@FutbolKing08">
            YouTube
          </a>
          <Link className="hover:text-paper" href="/jobs/new">
            New production
          </Link>
        </nav>
      </header>
      {children}
    </div>
  );
}

function Crown() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 12.5h12M3 11l1.2-6 3.3 3.2L8 3l2.5 5.2L13.8 5 15 11" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
