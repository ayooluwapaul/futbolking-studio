"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const DEMO =
  "A single evergreen story in the shape of FutbolKing's best films: how Liverpool wanted Mohamed Salah in January 2014, how Chelsea signed him instead, and how the move to Liverpool was agreed on 22 June 2017. Cold open inside that first missed signing. No tactics board. No invented quotes.";

type Providers = { defaultMode?: string; detectedKeys?: string[] };

export function NewJobForm() {
  const router = useRouter();
  const [brief, setBrief] = useState(DEMO);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"mock" | "live" | null>(null);
  const [keys, setKeys] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    void fetch("/api/jobs", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { providers?: Providers }) => {
        if (stop) return;
        const next = body.providers?.defaultMode === "live" ? "live" : "mock";
        setMode(next);
        setKeys(body.providers?.detectedKeys ?? []);
      })
      .catch(() => {
        if (!stop) setMode("mock");
      });
    return () => {
      stop = true;
    };
  }, []);

  async function submit(demo: boolean) {
    if (!mode) return;
    setBusy(true);
    setError(null);
    const response = await fetch("/api/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief: demo ? DEMO : brief, title, demo, mode }),
    });
    const body = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(body.error ?? "The production could not be opened.");
      return;
    }
    router.push(`/jobs/${body.job.id}`);
  }

  return (
    <main className="max-w-2xl">
      <p className="text-xs uppercase tracking-[0.22em] text-gold">New production</p>
      <h1 className="mt-2 font-serif text-4xl tracking-tight">Brief the desk</h1>
      <p className="mt-3 text-muted">
        One job number carries the film from research to the package. You are asked at every gate. A mock job never spends a key.
      </p>
      <label className="mt-8 block text-sm text-muted" htmlFor="title">
        Working title, if you have one
      </label>
      <input
        id="title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        className="mt-2 w-full rounded-2xl border border-line bg-panel px-4 py-3 outline-none focus:border-gold"
        placeholder="Leave blank and the approved topic will name it"
      />
      <label className="mt-5 block text-sm text-muted" htmlFor="brief">
        What should the film be about?
      </label>
      <textarea
        id="brief"
        value={brief}
        onChange={(event) => setBrief(event.target.value)}
        rows={8}
        className="mt-2 w-full rounded-2xl border border-line bg-panel px-4 py-3 outline-none focus:border-gold"
      />
      <fieldset className="mt-5">
        <legend className="text-sm text-muted">Providers</legend>
        {!mode && <p className="mt-2 text-sm text-muted">Reading the mode on this machine…</p>}
        {mode && (
          <div className="mt-2 flex flex-wrap gap-3">
            <label className={`flex items-center gap-2 rounded-full border px-4 py-2 ${mode === "mock" ? "border-gold" : "border-line"}`}>
              <input type="radio" name="mode" checked={mode === "mock"} onChange={() => setMode("mock")} />
              Mock, no keys
            </label>
            <label className={`flex items-center gap-2 rounded-full border px-4 py-2 ${mode === "live" ? "border-olive" : "border-line"}`}>
              <input type="radio" name="mode" checked={mode === "live"} onChange={() => setMode("live")} />
              Live providers
            </label>
          </div>
        )}
      </fieldset>
      {mode === "live" && (
        <div className="mt-4 rounded-2xl border border-olive/40 bg-olive/10 px-4 py-3 text-sm">
          <p>This machine is in live mode. New productions call the providers below.</p>
          {keys.length > 0 ? (
            <p className="mt-2 font-mono text-xs">{keys.join(" · ")}</p>
          ) : (
            <p className="mt-2 text-clay">No keys detected. A live job will be refused until a language-model key is set.</p>
          )}
        </div>
      )}
      {mode === "mock" && <p className="mt-4 text-sm text-muted">This machine defaults to mock. The demo will not spend a key.</p>}
      {error && <p className="mt-4 text-sm text-clay">{error}</p>}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button disabled={busy || !mode} onClick={() => submit(true)}>
          Open the Salah demo
        </Button>
        <Button variant="outline" disabled={busy || !mode || brief.trim().length < 20} onClick={() => submit(false)}>
          Open this brief
        </Button>
      </div>
    </main>
  );
}
