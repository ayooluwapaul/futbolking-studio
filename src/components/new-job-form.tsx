"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Providers = { defaultMode?: string; detectedKeys?: string[] };

export function NewJobForm() {
  const router = useRouter();
  const [brief, setBrief] = useState("");
  const [focus, setFocus] = useState("");
  const [windowHours, setWindowHours] = useState(72);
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

  async function submit(ownBrief: boolean) {
    if (!mode) return;
    setBusy(true);
    setError(null);
    const response = await fetch("/api/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        brief: ownBrief ? brief : "",
        focus,
        windowHours,
        ownBrief,
        demo: false,
        mode,
      }),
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
      <p className="text-xs uppercase tracking-[0.22em] text-pitch">New production</p>
      <h1 className="mt-2 font-serif text-4xl tracking-tight">Find a story worth telling</h1>
      <p className="mt-3 text-muted">
        Trend scout looks at the last few days of football and ranks ideas by an estimated chance of travel. You pick one. A mock job uses labelled samples and never spends a key.
      </p>
      <label className="mt-8 block text-sm text-muted" htmlFor="focus">
        Optional focus
      </label>
      <input
        id="focus"
        value={focus}
        onChange={(event) => setFocus(event.target.value)}
        className="mt-2 w-full rounded-2xl border border-line bg-panel px-4 py-3 outline-none focus:border-accent"
        placeholder="Club, league, or player. Leave blank for all football."
      />
      <label className="mt-5 block text-sm text-muted" htmlFor="window">
        Time window, hours
      </label>
      <input
        id="window"
        type="number"
        min={6}
        max={336}
        value={windowHours}
        onChange={(event) => setWindowHours(Number(event.target.value) || 72)}
        className="mt-2 w-32 rounded-2xl border border-line bg-panel px-4 py-3 outline-none focus:border-accent"
      />
      <fieldset className="mt-5">
        <legend className="text-sm text-muted">Providers</legend>
        {!mode && <p className="mt-2 text-sm text-muted">Reading the mode on this machine…</p>}
        {mode && (
          <div className="mt-2 flex flex-wrap gap-3">
            <label className={`flex items-center gap-2 rounded-full border px-4 py-2 ${mode === "mock" ? "border-accent" : "border-line"}`}>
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
      {mode === "mock" && <p className="mt-4 text-sm text-muted">This machine defaults to mock. Sample trends are labelled and do not use the network.</p>}
      {error && <p className="mt-4 text-sm text-clay">{error}</p>}
      <div className="mt-6">
        <Button disabled={busy || !mode} onClick={() => submit(false)}>
          Find trending topics
        </Button>
      </div>
      <details className="mt-6 rounded-2xl border border-line px-4 py-3">
        <summary className="cursor-pointer text-sm text-muted">Write my own brief</summary>
        <label className="mt-4 block text-sm text-muted" htmlFor="brief">
          What should the film be about?
        </label>
        <textarea
          id="brief"
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          rows={6}
          className="mt-2 w-full rounded-2xl border border-line bg-panel px-4 py-3 outline-none focus:border-accent"
          placeholder="A sentence is enough. The research desk will deepen it."
        />
        <Button className="mt-4" variant="outline" disabled={busy || !mode || brief.trim().length < 20} onClick={() => submit(true)}>
          Use this brief
        </Button>
      </details>
    </main>
  );
}
