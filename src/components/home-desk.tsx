"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { when } from "@/lib/utils";

const FEATURES = [
  {
    title: "Trend scout",
    copy: "Big clubs and top nations, ranked by an estimated chance of travel.",
    src: "/images/floodlights.webp",
    alt: "Illustrated floodlights over the edge of a pitch",
  },
  {
    title: "Research",
    copy: "The idea you pick becomes the brief. The desk then checks the dates.",
    src: "/images/pitch-above.webp",
    alt: "Illustrated football pitch seen from above, with the centre circle",
  },
  {
    title: "The film",
    copy: "A paced voice, music you licence, credited Commons stills, and a few original call lines. No crest, and no borrowed commentary.",
    src: "/images/ball-grass.webp",
    alt: "Illustrated football resting on mown grass",
  },
  {
    title: "Your call",
    copy: "Every gate waits. Nothing is uploaded unless you publish it yourself.",
    src: "/images/hero-floodlights.webp",
    alt: "Illustrated empty stadium under floodlights",
  },
] as const;

type WaitingStage = { key: string; label: string };

type Summary = {
  id: string;
  title: string;
  brief: string;
  status: string;
  demo: boolean;
  mode: string;
  updatedAt: string;
  waitingStages: WaitingStage[];
  currentStage: string;
  stageIndex: number;
  stageTotal: number;
};

type Note = { id: string; jobId: string; message: string; title: string; at: string };

type Providers = {
  defaultMode?: string;
  detectedKeys?: string[];
  tools?: { ffmpeg?: boolean; ytdlp?: boolean };
};

const STATUS: Record<string, string> = {
  queued: "Queued",
  running: "In production",
  awaiting_approval: "Needs you",
  paused: "Paused",
  needs_attention: "Needs attention",
  cancelled: "Cancelled",
  ready: "Ready to publish",
};

export function HomeDesk() {
  const router = useRouter();
  const [jobs, setJobs] = useState<Summary[] | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [providers, setProviders] = useState<Providers | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const response = await fetch("/api/jobs", { cache: "no-store" });
        if (!response.ok) throw new Error("The rundown could not be loaded.");
        const body = await response.json();
        if (stop) return;
        setJobs(body.jobs);
        setNotes(body.notifications);
        setProviders(body.providers);
        setError(null);
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : "The rundown could not be loaded.");
      }
    }
    void load();
    const timer = setInterval(load, 4000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  const decisions =
    jobs?.flatMap((job) => job.waitingStages.map((stage) => ({ job, stage }))) ?? [];
  const live = providers?.defaultMode === "live";
  const keys = providers?.detectedKeys ?? [];

  async function startLive(job: Summary) {
    setBusyId(job.id);
    setLiveError(null);
    const response = await fetch("/api/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        brief: job.brief,
        title: job.title,
        focus: job.title,
        mode: "live",
        ownBrief: job.brief.trim().length >= 20,
      }),
    });
    const body = await response.json();
    setBusyId(null);
    if (!response.ok) {
      setLiveError(body.error ?? "The live production could not be opened.");
      return;
    }
    router.push(`/jobs/${body.job.id}`);
  }

  return (
    <main className="space-y-8">
      <section className="overflow-hidden rounded-3xl border border-line bg-panel">
        <div className="relative h-72 sm:h-[28rem]">
          <Image
            src="/images/hero-floodlights.webp"
            alt="Illustrated empty pitch under floodlights, with no players and no club marks"
            fill
            priority
            sizes="(min-width: 1152px) 1100px, 100vw"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/80 to-ink/15" />
          <div className="relative flex h-full flex-col justify-end p-6 sm:p-10">
            <p className="text-xs uppercase tracking-[0.22em] text-pitch">Rundown</p>
            <h1 className="mt-2 max-w-xl font-serif text-4xl tracking-tight sm:text-5xl">What is on the desk</h1>
            <p className="mt-3 max-w-xl text-paper">Nothing moves past a gate unless you say so, and nothing is uploaded to YouTube.</p>
            <div className="mt-6">
              <Link href="/jobs/new">
                <Button>Find trending topics</Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section aria-label="How a production moves" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((feature) => (
          <article key={feature.title} className="overflow-hidden rounded-3xl border border-line bg-panel">
            <div className="relative h-36">
              <Image src={feature.src} alt={feature.alt} fill sizes="(min-width: 1024px) 260px, (min-width: 640px) 50vw, 100vw" className="object-cover" />
            </div>
            <div className="p-4">
              <h2 className="font-serif text-xl tracking-tight">{feature.title}</h2>
              <p className="mt-2 text-sm text-muted">{feature.copy}</p>
            </div>
          </article>
        ))}
      </section>
      <p className="text-xs text-muted">Illustrations are original. Commons photos are credited and freely licensed. No club crests, league marks, or agency pictures.</p>

      {error && <p className="rounded-2xl border border-clay/50 bg-clay/10 px-4 py-3 text-sm">{error}</p>}
      {liveError && <p className="rounded-2xl border border-clay/50 bg-clay/10 px-4 py-3 text-sm">{liveError}</p>}
      {!jobs && !error && <p className="text-muted">Opening the rundown…</p>}

      <section aria-labelledby="needs-you">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="needs-you" className="font-serif text-2xl tracking-tight">
            Needs your decision
          </h2>
          <p className="text-sm text-muted">{decisions.length === 0 ? "None open" : `${decisions.length} open`}</p>
        </div>
        {jobs && decisions.length === 0 && (
          <p className="rounded-2xl border border-line bg-panel px-4 py-5 text-sm text-muted">No production is waiting at a gate.</p>
        )}
        {decisions.length > 0 && (
          <ul className="grid gap-3">
            {decisions.map(({ job, stage }) => (
              <li key={`${job.id}-${stage.key}`} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent/40 bg-panel px-4 py-4">
                <div className="min-w-0">
                  <p className="truncate font-serif text-xl tracking-tight">{job.title}</p>
                  <p className="mt-1 text-sm text-accent">{stage.label}</p>
                </div>
                <Link href={`/jobs/${job.id}?stage=${stage.key}`}>
                  <Button>Review</Button>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-labelledby="productions">
          <h2 id="productions" className="mb-3 font-serif text-2xl tracking-tight">
            Productions
          </h2>
          {jobs && jobs.length === 0 && (
            <div className="rounded-3xl border border-line bg-panel px-6 py-12 text-center">
              <p className="font-serif text-2xl">No productions yet</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-muted">Find what football is talking about, then pick one story.</p>
              <Link href="/jobs/new" className="mt-6 inline-block">
                <Button>Find trending topics</Button>
              </Link>
            </div>
          )}
          {jobs && jobs.length > 0 && (
            <div className="overflow-hidden rounded-3xl border border-line">
              <div className="hidden grid-cols-[minmax(0,1.5fr)_5.5rem_minmax(0,1.1fr)_8.5rem_5.5rem] items-center gap-3 border-b border-line px-4 py-2 text-[11px] uppercase tracking-[0.16em] text-muted md:grid">
                <span>Title</span>
                <span>Mode</span>
                <span>Stage</span>
                <span>Updated</span>
                <span className="text-right">Open</span>
              </div>
              <ul>
                {jobs.map((job) => (
                  <li key={job.id} className="grid gap-3 border-b border-line px-4 py-4 last:border-b-0 md:grid-cols-[minmax(0,1.5fr)_5.5rem_minmax(0,1.1fr)_8.5rem_5.5rem] md:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-serif text-xl tracking-tight">{job.title}</p>
                      <p className="mt-1 text-xs uppercase tracking-[0.14em] text-muted">
                        {job.id}
                        {job.demo ? " · Demo" : ""} · {STATUS[job.status] ?? job.status}
                      </p>
                      {job.mode === "mock" && (
                        <button
                          type="button"
                          className="mt-2 text-sm text-accent hover:text-accent-2 disabled:opacity-40"
                          disabled={busyId === job.id}
                          onClick={() => void startLive(job)}
                        >
                          Start a live version of this brief
                        </button>
                      )}
                    </div>
                    <div>
                      <ModeBadge mode={job.mode} />
                    </div>
                    <div>
                      <p className="text-sm">{job.currentStage}</p>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
                        <div className="h-full bg-pitch" style={{ width: `${Math.round((job.stageIndex / job.stageTotal) * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        Stage {job.stageIndex} of {job.stageTotal}
                      </p>
                    </div>
                    <p className="text-sm text-muted">{when(job.updatedAt)}</p>
                    <div className="md:text-right">
                      <Link href={`/jobs/${job.id}`}>
                        <Button size="sm" variant="outline">
                          Open
                        </Button>
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="mt-4 rounded-2xl border border-line bg-panel px-4 py-3">
            <summary className="cursor-pointer text-sm text-muted">Notes ({notes.length})</summary>
            {notes.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No unread notes.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {notes.map((note) => (
                  <li key={note.id}>
                    <Link className="hover:text-accent" href={`/jobs/${note.jobId}`}>
                      {note.title}: {note.message}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </section>

        <aside className="rounded-3xl border border-line bg-panel p-4 lg:sticky lg:top-24" aria-labelledby="studio-status">
          <h2 id="studio-status" className="font-serif text-2xl tracking-tight">
            Studio status
          </h2>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="text-xs uppercase tracking-[0.16em] text-muted">Effective mode</dt>
              <dd className="mt-1">
                <ModeBadge mode={live ? "live" : "mock"} />
                <p className="mt-2 text-muted">New productions open in this mode. A job already opened as mock stays mock.</p>
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.16em] text-muted">Keys detected</dt>
              <dd className="mt-1">
                {keys.length === 0 ? (
                  <p className="text-muted">None. Live jobs that need a model will be refused until you add one.</p>
                ) : (
                  <ul className="space-y-1">
                    {keys.map((name) => (
                      <li key={name} className="font-mono text-xs text-paper">
                        {name}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.16em] text-muted">Tools</dt>
              <dd className="mt-1 space-y-1">
                <ToolLine name="ffmpeg" present={Boolean(providers?.tools?.ffmpeg)} />
                <ToolLine name="yt-dlp" present={Boolean(providers?.tools?.ytdlp)} />
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </main>
  );
}

function ModeBadge({ mode }: { mode: string }) {
  const live = mode === "live";
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs uppercase tracking-[0.14em] ${live ? "border-olive/60 text-olive" : "border-accent/50 text-accent"}`}>
      {live ? "Live" : "Mock"}
    </span>
  );
}

function ToolLine({ name, present }: { name: string; present: boolean }) {
  return (
    <p className="flex items-center justify-between gap-3">
      <span>{name}</span>
      <span className={present ? "text-olive" : "text-clay"}>{present ? "Present" : "Missing"}</span>
    </p>
  );
}
