"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { money, when } from "@/lib/utils";

type Summary = {
  id: string;
  title: string;
  status: string;
  demo: boolean;
  mode: string;
  updatedAt: string;
  waiting: string[];
  estimatedUsd: number;
  chargedUsd: number;
  checkpointRevision: number;
};

type Note = { id: string; jobId: string; message: string; title: string; at: string };

const STATUS: Record<string, string> = {
  queued: "Queued",
  running: "In production",
  awaiting_approval: "Needs you",
  paused: "Paused",
  needs_attention: "Needs attention",
  cancelled: "Cancelled",
  ready: "Ready for you to publish",
};

export function HomeDesk() {
  const [jobs, setJobs] = useState<Summary[] | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [providers, setProviders] = useState<Record<string, unknown> | null>(null);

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

  const waiting = jobs?.reduce((sum, job) => sum + job.waiting.length, 0) ?? 0;

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-gold">Rundown</p>
          <h1 className="mt-2 font-serif text-4xl tracking-tight sm:text-5xl">What is on the desk</h1>
          <p className="mt-3 max-w-xl text-muted">
            Four desks, one job number. Nothing moves past a gate unless you say so, and nothing is uploaded to YouTube.
          </p>
        </div>
        <Link href="/jobs/new">
          <Button>Start a production</Button>
        </Link>
      </div>

      {providers && (
        <p className="mt-4 text-sm text-muted">
          Mode on this machine: {String(providers.defaultMode)}. Charged providers are only used when a job is set to live and a key is present.{" "}
          {providers.anthropic || providers.elevenlabs ? "Some live keys are set." : "No live keys detected, so the demo stays in mock."}
        </p>
      )}

      {error && <p className="mt-6 rounded-2xl border border-clay/50 bg-clay/10 px-4 py-3 text-sm">{error}</p>}
      {!jobs && !error && <p className="mt-8 text-muted">Opening the rundown…</p>}

      {notes.length > 0 && (
        <section className="mt-6 rounded-2xl border border-gold/30 bg-gold/10 p-4">
          <h2 className="text-sm uppercase tracking-[0.18em] text-gold">{waiting} approval{waiting === 1 ? "" : "s"} waiting</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {notes.slice(0, 4).map((note) => (
              <li key={note.id}>
                <Link className="hover:underline" href={`/jobs/${note.jobId}`}>
                  {note.title}: {note.message}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="mt-6 divide-y divide-line border-y border-line">
        {jobs?.length === 0 && (
          <li className="py-10 text-muted">No programmes in production. Start with the Salah demo, or brief a new story.</li>
        )}
        {jobs?.map((job) => (
          <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-5">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-muted">
                {job.id}
                {job.demo ? " · Demo" : ""} · {job.mode === "mock" ? "Mock" : "Live"} · checkpoint {job.checkpointRevision}
              </p>
              <Link href={`/jobs/${job.id}`} className="mt-1 block font-serif text-2xl tracking-tight hover:text-gold-2">
                {job.title}
              </Link>
              <p className="mt-1 text-sm text-muted">
                {STATUS[job.status] ?? job.status}
                {job.waiting.length ? ` · ${job.waiting.join(", ")}` : ""} · updated {when(job.updatedAt)}
              </p>
            </div>
            <div className="text-right text-sm">
              <p className="text-paper">{money(job.estimatedUsd)} estimated</p>
              <p className="text-muted">{money(job.chargedUsd)} charged</p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
