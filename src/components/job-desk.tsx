"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EDITORIAL_LINE, SCORE_CAPS } from "@/lib/trends/bigClubs";
import { money, waitingFor, when } from "@/lib/utils";
import { ancestors, approvedRerunNotice, type ApprovedRerun } from "@/studio/pipeline";
import {
  AGENT_LABEL,
  STAGE_AGENT,
  STAGE_KEYS,
  STAGE_LABEL,
  type AgentId,
  type AudioContent,
  type ClipsContent,
  type DeliverableVersion,
  type JobState,
  type MetadataContent,
  type PackageContent,
  type QaContent,
  type ResearchContent,
  type ScriptContent,
  type StageKey,
  type StoryboardContent,
  type ThumbnailContent,
  type TrendsContent,
  type VideoContent,
} from "@/studio/types";

const STATUS_WORD: Record<string, string> = {
  pending: "Not started",
  running: "Working",
  awaiting_approval: "Needs you",
  approved: "Approved",
  paused: "Paused",
  invalidated: "Out of date",
  failed: "Failed",
  cancelled: "Cancelled",
};

const STEPS: { id: string; key: StageKey; label: string; anchor: string }[] = [
  { id: "trends", key: "trends", label: "Trend scout", anchor: "stage-panel" },
  { id: "research", key: "research", label: "Research", anchor: "stage-panel" },
  { id: "script", key: "script", label: "Script", anchor: "stage-panel" },
  { id: "fact-check", key: "script", label: "Fact-check", anchor: "fact-check" },
  { id: "voice", key: "audio", label: "Voice", anchor: "stage-panel" },
  { id: "storyboard", key: "storyboard", label: "Storyboard", anchor: "stage-panel" },
  { id: "clips", key: "clips", label: "Clips", anchor: "stage-panel" },
  { id: "edit", key: "video", label: "Edit", anchor: "stage-panel" },
  { id: "thumbnails", key: "thumbnail_concepts", label: "Thumbnails", anchor: "stage-panel" },
  { id: "final-posters", key: "thumbnail", label: "Final posters", anchor: "stage-panel" },
  { id: "metadata", key: "metadata", label: "Metadata", anchor: "stage-panel" },
  { id: "qa", key: "qa", label: "QA", anchor: "stage-panel" },
  { id: "package", key: "package", label: "Package", anchor: "stage-panel" },
];

export function JobDesk({ id }: { id: string }) {
  const router = useRouter();
  const [job, setJob] = useState<JobState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<StageKey>("trends");
  const [topicId, setTopicId] = useState<string>("");
  const [favouriteId, setFavouriteId] = useState<string>("");
  const [feedback, setFeedback] = useState("");
  const [rejectTo, setRejectTo] = useState<StageKey | "">("");
  const [ack, setAck] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [panel, setPanel] = useState<"revise" | "reject" | null>(null);
  const [confirm, setConfirm] = useState<ApprovedRerun | null>(null);
  const [booted, setBooted] = useState(false);
  const [stepFocus, setStepFocus] = useState("trends");

  async function load() {
    const response = await fetch(`/api/jobs/${id}`, { cache: "no-store" });
    if (response.status === 404) {
      setMissing(true);
      return;
    }
    if (!response.ok) {
      setError("The production could not be loaded.");
      return;
    }
    const body = (await response.json()) as JobState;
    setJob(body);
    setError(null);
  }

  useEffect(() => {
    let stop = false;
    const run = () => {
      if (!stop) void load();
    };
    run();
    const timer = setInterval(run, job?.job.status === "running" || job?.job.status === "queued" ? 1200 : 4000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
    // Reload faster while a desk is working. The status is read from the latest job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, job?.job.status]);

  const firstWaiting = job?.stages ? STAGE_KEYS.find((key) => job.stages[key].status === "awaiting_approval") : undefined;
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("stage");
    if (requested && (STAGE_KEYS as readonly string[]).includes(requested)) {
      setSelected(requested as StageKey);
      setStepFocus(requested === "script" ? "script" : requested);
      setBooted(true);
      return;
    }
    if (booted || !firstWaiting) return;
    setSelected(firstWaiting);
    setStepFocus(firstWaiting);
    setBooted(true);
  }, [booted, firstWaiting]);

  const version = useMemo(() => {
    if (!job) return null;
    const versions = job.versions.filter((item) => item.stage === selected);
    const number = viewVersion ?? versions.at(-1)?.version ?? null;
    return versions.find((item) => item.version === number) ?? null;
  }, [job, selected, viewVersion]);

  useEffect(() => {
    setViewVersion(null);
    setPanel(null);
    setConfirm(null);
    setFeedback("");
  }, [selected]);

  useEffect(() => {
    if (selected !== "trends" || !version || topicId) return;
    const content = version.content as TrendsContent;
    if (content.ideas[0]) setTopicId(content.ideas[0].id);
  }, [selected, version, topicId]);

  if (missing) {
    return (
      <p className="mt-10">
        That production does not exist. <Link href="/">Back to the rundown.</Link>
      </p>
    );
  }
  if (!job) return <p className="mt-10 text-muted">Opening {id}…</p>;

  const stage = job.stages[selected];
  const versions = job.versions.filter((item) => item.stage === selected);
  const estimated = job.costs.reduce((sum, cost) => sum + cost.estimatedUsd, 0);
  const charged = job.costs.reduce((sum, cost) => sum + cost.chargedUsd, 0);
  const qa = selected === "qa" ? (version?.content as QaContent | undefined) : undefined;
  const qaFailed = Boolean(qa && !qa.passed);
  const trendContent = selected === "trends" ? (version?.content as TrendsContent | undefined) : undefined;
  const chosenTopic = topicId || trendContent?.ideas[0]?.id || "";

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/jobs/${id}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actor: "Owner", stage: selected, ...body }),
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "That decision was not saved.");
      return;
    }
    setJob(payload);
    setPanel(null);
    setFeedback("");
    const next = STAGE_KEYS.find((key) => payload.stages[key].status === "awaiting_approval");
    if (next && body.action === "approve") {
      setSelected(next);
      setStepFocus(next);
    }
  }

  return (
    <main>
      <p className="text-xs uppercase tracking-[0.18em] text-muted">
        <Link href="/" className="hover:text-paper">
          Rundown
        </Link>{" "}
        / {job.job.id} · {job.job.mode === "mock" ? "Mock" : "Live"} · checkpoint {job.job.checkpointRevision}
      </p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <h1 className="max-w-3xl font-serif text-3xl tracking-tight sm:text-4xl">{job.job.title}</h1>
        <div className="flex flex-wrap gap-2">
          {job.job.paused ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "resume", stage: undefined })}>
              Resume
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={busy || job.job.status === "cancelled"} onClick={() => act({ action: "pause", stage: undefined })}>
              Pause
            </Button>
          )}
          <Button size="sm" variant="danger" disabled={busy || job.job.status === "cancelled"} onClick={() => act({ action: "cancel", stage: undefined })}>
            Cancel
          </Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted">
        {money(estimated)} quality-first estimate · {money(charged)} charged
        {job.job.mode === "mock" ? " · this job is mock and stays mock" : " · this job is live"}. Updated {when(job.job.updatedAt)}.
      </p>
      {job.job.mode === "mock" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm">
          <p>This production is mock. It will not start using API keys. Open a separate live job if you want the providers.</p>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void fetch("/api/jobs", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ brief: job.job.brief, title: job.job.title, demo: job.job.demo, mode: "live" }),
              })
                .then(async (response) => {
                  const body = await response.json();
                  if (!response.ok) {
                    setError(body.error ?? "The live production could not be opened.");
                    setBusy(false);
                    return;
                  }
                  router.push(`/jobs/${body.job.id}`);
                })
                .catch(() => {
                  setError("The live production could not be opened.");
                  setBusy(false);
                });
            }}
          >
            Start a live version of this brief
          </Button>
        </div>
      )}

      {firstWaiting && (
        <a
          href="#gate-decision"
          className="sticky top-16 z-20 mt-4 block rounded-2xl border border-accent bg-ink px-4 py-3 text-sm text-accent"
          onClick={(event) => {
            event.preventDefault();
            setSelected(firstWaiting);
            setStepFocus(firstWaiting);
            requestAnimationFrame(() => document.getElementById("gate-decision")?.scrollIntoView({ behavior: "smooth", block: "start" }));
          }}
        >
          Current gate: {STAGE_LABEL[firstWaiting]} — needs your decision
        </a>
      )}

      <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {STEPS.map((step) => {
          const item = job.stages[step.key];
          const active = stepFocus === step.id;
          return (
            <li key={step.id}>
              <button
                type="button"
                onClick={() => {
                  setSelected(step.key);
                  setStepFocus(step.id);
                  requestAnimationFrame(() => document.getElementById(step.anchor)?.scrollIntoView({ behavior: "smooth", block: "start" }));
                }}
                className={`h-full w-full rounded-2xl border px-3 py-2 text-left ${active ? "border-accent bg-accent/10" : "border-line bg-panel"}`}
              >
                <span className="block text-[11px] uppercase tracking-[0.14em] text-muted">{step.label}</span>
                <span className={`text-sm ${item.status === "awaiting_approval" ? "text-accent" : item.status === "failed" ? "text-clay" : "text-paper"}`}>
                  {STATUS_WORD[item.status] ?? item.status}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section id="stage-panel" className="rounded-3xl border border-line bg-panel/80 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl">{STAGE_LABEL[selected]}</h2>
              <p className="text-sm text-muted">
                {AGENT_LABEL[STAGE_AGENT[selected]]}
                {stage.detail ? ` · ${stage.detail}` : ""}
              </p>
            </div>
            {versions.length > 1 && (
              <label className="text-sm text-muted">
                Version{" "}
                <select
                  className="ml-2 rounded-full border border-line bg-ink px-3 py-1"
                  value={version?.version ?? ""}
                  onChange={(event) => setViewVersion(Number(event.target.value))}
                >
                  {versions.map((item) => (
                    <option key={item.id} value={item.version}>
                      {item.version} · {item.source}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {stage.status === "invalidated" && (
            <p className="mt-4 rounded-2xl border border-clay/40 bg-clay/10 px-3 py-2 text-sm">
              Out of date{stage.invalidatedBy ? ` because ${STAGE_LABEL[stage.invalidatedBy]} changed` : ""}. It will be submitted again after that earlier stage is approved.
            </p>
          )}
          {stage.status === "failed" && (
            <div className="mt-4">
              <p className="text-sm text-clay">{stage.error}</p>
              <Button className="mt-3" size="sm" disabled={busy} onClick={() => act({ action: "retry" })}>
                Retry this stage
              </Button>
            </div>
          )}
          {stage.status === "awaiting_approval" && <p className="mt-3 text-sm text-accent">{waitingFor(stage.waitingSince)}</p>}
          <div className="mt-5">
            {version ? (
              <Preview
                id={id}
                selected={selected}
                version={version}
                topicId={topicId}
                setTopicId={setTopicId}
                setFavouriteId={setFavouriteId}
                canDecide={selected === "clips" && (stage.status === "awaiting_approval" || stage.status === "approved")}
                onDecideClip={(clipId, clipDecision) => act({ action: "decide_clip", clipId, clipDecision })}
                onDecidePhoto={(photoId, photoDecision) => act({ action: "decide_photo", photoId, photoDecision })}
                canChangeMusic={selected === "video" && stage.status === "awaiting_approval"}
                onDifferentTrack={() => act({ action: "regenerate", feedback: "skip-music" })}
                onRoughPreview={() => act({ action: "regenerate", feedback: "rough-preview" })}
                onRefresh={() => void load()}
                onFixAspect={() => void fetch(`/api/jobs/${id}/thumbnails/frame`, { method: "POST" }).then(() => load())}
              />
            ) : (
              <p className="text-muted">Nothing here yet. Earlier gates still have to be approved.</p>
            )}
          </div>
          {versions.length > 1 && version && <Compare id={id} selected={selected} current={version} previous={versions.filter((item) => item.version < version.version).at(-1) ?? null} />}

          {stage.status === "awaiting_approval" && (
            <div id="gate-decision" className="mt-6 scroll-mt-28 border-t border-line pt-4">
              {selected === "qa" && qaFailed && (
                <label className="mb-3 block text-sm">
                  Override reason, if you are approving a failed check
                  <textarea value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} rows={3} className="mt-2 w-full rounded-2xl border border-line bg-ink px-3 py-2" />
                </label>
              )}
              {selected === "package" && (
                <label className="mb-3 flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={ack} onChange={(event) => setAck(event.target.checked)} className="mt-1" />
                  <span>I will publish this myself on YouTube. This studio will not upload it. I will not use footage I do not have a licence for.</span>
                </label>
              )}
              {error && <p className="mb-3 text-sm text-clay">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy || (selected === "package" && !ack)}
                  onClick={() =>
                    act({
                      action: "approve",
                      chosenTopicId: selected === "trends" ? chosenTopic : undefined,
                      favouriteConceptId: selected === "thumbnail_concepts" ? favouriteId || undefined : undefined,
                      packageAck: ack,
                      overrideFailures: qaFailed,
                      overrideReason,
                    })
                  }
                >
                  Approve
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => setPanel(panel === "revise" ? null : "revise")}>
                  Request revision
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => act({ action: "regenerate" })}>
                  Regenerate
                </Button>
                <Button variant="danger" disabled={busy || ancestors(selected).length === 0} onClick={() => setPanel(panel === "reject" ? null : "reject")}>
                  Send back
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => act({ action: stage.held ? "resume" : "pause" })}>
                  {stage.held ? "Resume stage" : "Pause stage"}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => act({ action: "restart" })}>
                  Restart stage
                </Button>
              </div>
              {panel === "revise" && (
                <div className="mt-3">
                  <label className="text-sm text-muted" htmlFor="feedback">
                    What should change?
                  </label>
                  <textarea id="feedback" value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={4} className="mt-2 w-full rounded-2xl border border-line bg-ink px-3 py-2" />
                  <Button className="mt-2" size="sm" disabled={busy || feedback.trim().length < 8} onClick={() => act({ action: "request_revision", feedback })}>
                    Send the note
                  </Button>
                </div>
              )}
              {panel === "reject" && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="text-sm text-muted" htmlFor="back">
                    Return to
                  </label>
                  <select id="back" value={rejectTo} onChange={(event) => setRejectTo(event.target.value as StageKey)} className="rounded-full border border-line bg-ink px-3 py-2">
                    <option value="">Choose a stage</option>
                    {ancestors(selected).map((key) => (
                      <option key={key} value={key}>
                        {STAGE_LABEL[key]}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="danger" disabled={busy || !rejectTo} onClick={() => act({ action: "reject", toStage: rejectTo, feedback })}>
                    Send back
                  </Button>
                </div>
              )}
            </div>
          )}
          {stage.status === "approved" && (
            <div id="approved-actions" className="mt-6 scroll-mt-28 border-t border-line pt-4">
              <p className="mb-2 text-sm text-muted">Approved. Making it again sends the later stages back for a decision.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm("regenerate")}>
                  Regenerate
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm("request_revision")}>
                  Request revision
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm("restart")}>
                  Restart stage
                </Button>
              </div>
              {confirm && (
                <div className="mt-3 rounded-2xl border border-line px-3 py-3 text-sm">
                  <p>{approvedRerunNotice(selected, confirm)}</p>
                  {confirm === "request_revision" && (
                    <textarea
                      id="approved-feedback"
                      value={feedback}
                      onChange={(event) => setFeedback(event.target.value)}
                      rows={3}
                      className="mt-2 w-full rounded-2xl border border-line bg-ink px-3 py-2"
                      placeholder="What should change?"
                    />
                  )}
                  <div className="mt-3 flex gap-2">
                    <Button
                      size="sm"
                      disabled={busy || (confirm === "request_revision" && feedback.trim().length < 8)}
                      onClick={() => {
                        const action = confirm;
                        setConfirm(null);
                        if (action === "request_revision") void act({ action, feedback });
                        else void act({ action });
                      }}
                    >
                      Confirm
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          {error && stage.status !== "awaiting_approval" && <p className="mt-3 text-sm text-clay">{error}</p>}
        </section>

        <aside className="space-y-4">
          <AgentCosts job={job} />
          <section className="rounded-3xl border border-line bg-panel p-4">
            <h2 className="text-xs uppercase tracking-[0.16em] text-muted">Approval history</h2>
            <ol className="mt-3 max-h-80 space-y-3 overflow-auto text-sm">
              {job.history.length === 0 && <li className="text-muted">No decisions yet.</li>}
              {[...job.history].reverse().map((item) => (
                <li key={item.id}>
                  <p className="text-paper">
                    {item.actor} · {item.action.replaceAll("_", " ")}
                    {item.stage ? ` · ${STAGE_LABEL[item.stage]}` : ""}
                    {item.toStage ? ` → ${STAGE_LABEL[item.toStage]}` : ""}
                  </p>
                  <p className="text-xs text-muted">{when(item.at)}</p>
                  {item.feedback && <p className="text-muted">{item.feedback}</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </main>
  );
}

function AgentCosts({ job }: { job: JobState }) {
  const agents: AgentId[] = ["scriptwriter", "voice", "editor", "thumbnail"];
  return (
    <section className="rounded-3xl border border-line bg-panel p-4">
      <h2 className="text-xs uppercase tracking-[0.16em] text-muted">Cost by desk</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {agents.map((agent) => {
          const rows = job.costs.filter((cost) => cost.agent === agent);
          const estimate = rows.reduce((sum, cost) => sum + cost.estimatedUsd, 0);
          const active = STAGE_KEYS.find((key) => STAGE_AGENT[key] === agent && job.stages[key].status === "running");
          return (
            <li key={agent} className="flex items-center justify-between gap-2">
              <span>
                {AGENT_LABEL[agent]}
                {active ? <span className="block text-xs text-accent">Working now</span> : null}
              </span>
              <span>{money(estimate)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TrendCards({ content, topicId, setTopicId }: { content: TrendsContent; topicId: string; setTopicId: (value: string) => void }) {
  const [minScore, setMinScore] = useState(0);
  const [shelf, setShelf] = useState<"all" | "days" | "weeks" | "evergreen">("all");
  const ideas = [...content.ideas]
    .filter((idea) => idea.score >= minScore && (shelf === "all" || idea.shelfLife === shelf))
    .sort((a, b) => b.score - a.score);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{content.note}</p>
      <p className="text-sm text-muted">Window: last {content.windowHours} hours from {content.windowStartedAt}. The score is an estimate, not a guarantee.</p>
      <p className="text-sm text-muted">{EDITORIAL_LINE}.</p>
      {content.sample && <p className="rounded-2xl border border-accent/40 bg-accent/10 px-3 py-2 text-sm">Sample trends. No network call was made.</p>}
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm text-muted">
          Minimum score {minScore}
          <input className="mt-1 block" type="range" min={0} max={100} value={minScore} onChange={(event) => setMinScore(Number(event.target.value))} />
        </label>
        <label className="text-sm text-muted">
          Shelf life
          <select className="mt-1 block rounded-full border border-line bg-ink px-3 py-2" value={shelf} onChange={(event) => setShelf(event.target.value as typeof shelf)}>
            <option value="all">All</option>
            <option value="days">Days</option>
            <option value="weeks">Weeks</option>
            <option value="evergreen">Evergreen</option>
          </select>
        </label>
      </div>
      <div className="grid gap-3">
        {ideas.map((idea) => (
          <label key={idea.id} className={`rounded-2xl border p-4 ${topicId === idea.id ? "border-accent" : "border-line"}`}>
            <span className="flex items-start gap-3">
              <input type="radio" name="trend" checked={topicId === idea.id} onChange={() => setTopicId(idea.id)} />
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-serif text-xl">{idea.title}</span>
                  <span className="rounded-full bg-gold px-2.5 py-0.5 text-sm font-medium text-ink">{idea.score}/100</span>
                </span>
                <span className="mt-1 block text-sm">{idea.hook}</span>
                <span className="mt-2 block text-sm text-muted">{idea.whyNow}</span>
                <span className="mt-2 block text-xs text-muted">
                  Momentum {idea.breakdown.momentum}/{SCORE_CAPS.momentum} · Recency {idea.breakdown.recency}/{SCORE_CAPS.recency} · Demand {idea.breakdown.demand}/{SCORE_CAPS.demand} · Fit {idea.breakdown.fit}/{SCORE_CAPS.fit} · Evergreen {idea.breakdown.evergreen}/{SCORE_CAPS.evergreen} · Rights {idea.breakdown.rights}/{SCORE_CAPS.rights} · Reach {idea.breakdown.reach ?? 0}/{SCORE_CAPS.reach} · {idea.shelfLife}
                </span>
                <span className="mt-1 block text-xs text-muted">{idea.estimateNote} {idea.confidence}</span>
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-accent">Sources ({idea.sources.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {idea.sources.map((source) => (
                      <li key={source.url}>
                        <a className="text-accent hover:underline" href={source.url} target="_blank" rel="noreferrer">{source.publisher}: {source.title}</a>
                        <span className="text-muted"> · {source.publishedAt}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </span>
            </span>
          </label>
        ))}
      </div>
      {ideas.length === 0 && <p className="text-sm text-muted">Nothing matches those filters.</p>}
    </div>
  );
}

function Preview({
  id,
  selected,
  version,
  topicId,
  setTopicId,
  setFavouriteId,
  canDecide,
  onDecideClip,
  onDecidePhoto,
  canChangeMusic,
  onDifferentTrack,
  onRoughPreview,
  onRefresh,
  onFixAspect,
}: {
  id: string;
  selected: StageKey;
  version: DeliverableVersion;
  topicId: string;
  setTopicId: (value: string) => void;
  setFavouriteId: (value: string) => void;
  canDecide: boolean;
  onDecideClip: (clipId: string, clipDecision: "approve" | "reject") => void;
  onDecidePhoto: (photoId: string, photoDecision: "approve" | "reject") => void;
  canChangeMusic: boolean;
  onDifferentTrack: () => void;
  onRoughPreview: () => void;
  onRefresh: () => void;
  onFixAspect: () => void;
}) {
  const asset = (kind: string) => version.assets.find((item) => item.kind === kind);
  if (selected === "research") {
    const content = version.content as ResearchContent;
    return (
      <div className="space-y-4 text-sm leading-6">
        <p className="text-accent">{content.modeNote}</p>
        {content.channelLessons?.length > 0 && (
          <div>
            <h3 className="font-serif text-xl">What the last films taught the desk</h3>
            <ul className="mt-2 list-disc pl-5">
              {content.channelLessons.map((lesson) => (
                <li key={lesson}>{lesson}</li>
              ))}
            </ul>
          </div>
        )}
        <p>{content.summary}</p>
        <p>
          Viral read, {content.viralAssessment.score}/100. {content.viralAssessment.verdict}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-muted">
          {content.viralAssessment.matchesHits.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <h3 className="font-serif text-xl text-paper">Check before you publish</h3>
        <ul className="list-disc space-y-1 pl-5">
          {content.verifyBeforePublish.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    );
  }
  if (selected === "trends") {
    return <TrendCards content={version.content as TrendsContent} topicId={topicId} setTopicId={setTopicId} />;
  }
  if (selected === "script") {
    const content = version.content as ScriptContent;
    return (
      <article className="space-y-4 text-sm leading-7">
        <p className="text-muted">
          {content.wordCount} spoken words · about {content.estimatedMinutes} minutes at {content.targetWpm} wpm. {content.quotePolicy}
        </p>
        <p className="text-muted">{content.handover}</p>
        {content.factCheck && (
          <div id="fact-check" className="scroll-mt-28 rounded-2xl border border-line px-4 py-3">
            <p className={content.factCheck.verdict === "fail" ? "text-clay" : "text-olive"}>
              Fact-check ({content.factCheck.model}): {content.factCheck.verdict}
            </p>
            <ul className="mt-2 list-disc pl-5">
              {content.factCheck.findings.map((finding) => (
                <li key={finding.claim}>{finding.claim} — {finding.detail}</li>
              ))}
            </ul>
          </div>
        )}
        <h3 className="font-serif text-xl">Pictures for the editor</h3>
        <ul className="list-disc pl-5">
          {(content.visualNotes ?? []).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
        <h3 className="font-serif text-xl">Cold open</h3>
        {content.coldOpen.split("\n\n").map((paragraph) => (
          <p key={paragraph.slice(0, 24)}>{paragraph}</p>
        ))}
        {content.chapters.map((chapter) => (
          <section key={chapter.id}>
            <h3 className="font-serif text-xl">{chapter.title}</h3>
            {chapter.narration.split("\n\n").map((paragraph) => (
              <p key={paragraph.slice(0, 32)} className="mt-2">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </article>
    );
  }
  if (selected === "audio") {
    const content = version.content as AudioContent;
    const file = asset("audio");
    return (
      <div className="space-y-3 text-sm">
        <p>
          {content.voiceLabel}. Spoken pace {content.spokenWpm} wpm. Programme {Math.round(content.programmeSeconds / 60)} minutes.
        </p>
        <p className="text-muted">{content.inspiration}</p>
        {content.pronunciations?.length > 0 && (
          <ul className="text-muted">
            {content.pronunciations.map((item) => (
              <li key={item.written}>
                {item.written} is spoken “{item.spoken}”.
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted">{content.voiceNote}</p>
        {(content.pacing ?? []).length > 0 && (
          <ul className="text-muted">
            {content.pacing!.map((mark) => (
              <li key={mark.id}>
                {mark.kind}: {mark.label}
              </li>
            ))}
          </ul>
        )}
        {(content.calls ?? []).length > 0 && (
          <ul>
            {content.calls!.map((call) => (
              <li key={call.text}>
                Call line: “{call.text}” · stability {call.stability} · style {call.style}
                {call.voiceId ? ` · voice ${call.voiceId}` : ""}
              </li>
            ))}
          </ul>
        )}
        {file && <audio controls src={`/api/jobs/${id}/assets/${file.path}`} preload="metadata" />}
        {file && (
          <a className="text-accent" href={`/api/jobs/${id}/assets/${file.path}?download=1`}>
            Download the narration
          </a>
        )}
      </div>
    );
  }
  if (selected === "storyboard") {
    const content = version.content as StoryboardContent;
    return (
      <div className="text-sm">
        <p>{content.summary}</p>
        <p className="mt-2 text-clay">{content.footageNote}</p>
        <p className="mt-2">{content.soundtrack}</p>
        <p className="mt-2 text-muted">{content.handover}</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2">#</th>
                <th>Picture</th>
                <th>Rights</th>
              </tr>
            </thead>
            <tbody>
              {content.shots.map((shot) => (
                <tr key={shot.number} className="border-t border-line align-top">
                  <td className="py-2 pr-3">{shot.number}</td>
                  <td className="py-2 pr-3">{shot.picture}</td>
                  <td className={`py-2 ${shot.rights === "needs_licensed_footage" ? "text-clay" : "text-olive"}`}>{shot.rightsNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  if (selected === "clips") {
    const content = version.content as ClipsContent;
    return (
      <div className="space-y-4 text-sm">
        <p>{content.note}</p>
        <p className="text-muted">
          Trim {content.trim.minSeconds}–{content.trim.maxSeconds} seconds. Source audio is muted. Only clips you approve are cut into the film.
        </p>
        <div className="grid gap-4">
          {content.clips.map((clip) => (
            <article key={clip.id} className="rounded-2xl border border-line p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-serif text-xl">{clip.title}</h3>
                <span className={clip.risk === "high" ? "text-clay" : clip.risk === "medium" ? "text-accent" : "text-olive"}>
                  {clip.risk} risk · {clip.decision}
                </span>
              </div>
              <p className="mt-1 text-muted">
                {clip.durationSeconds}s · {clip.platform} · {clip.uploader} · {clip.licence}
              </p>
              <p className="mt-1">{clip.riskReason}</p>
              <p className="mt-1">
                <a className="text-accent" href={clip.sourceUrl} target="_blank" rel="noreferrer">
                  Source
                </a>
                <span className="text-muted"> · downloaded {clip.downloadedAt}</span>
              </p>
              <video className="mt-3 w-full rounded-xl" controls src={`/api/jobs/${id}/assets/${clip.file}`} preload="metadata" />
              {canDecide && (
                <div className="mt-3 flex gap-2">
                  <Button size="sm" disabled={clip.decision === "approve"} onClick={() => onDecideClip(clip.id, "approve")}>
                    Approve clip
                  </Button>
                  <Button size="sm" variant="danger" disabled={clip.decision === "reject"} onClick={() => onDecideClip(clip.id, "reject")}>
                    Reject clip
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
        {(content.photos ?? []).length > 0 && (
          <div className="grid gap-4">
            <h3 className="font-serif text-xl">Commons stills</h3>
            <p className="text-muted">Only a photo you approve is used. A mock stand-in is not a Commons download.</p>
            {(content.photos ?? []).map((photo) => (
              <article key={photo.id} className="rounded-2xl border border-line p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-serif text-xl">{photo.subject}</h3>
                  <span>{photo.decision}</span>
                </div>
                <p className="mt-1">{photo.credit}</p>
                <p className="mt-1 text-muted">
                  {photo.licence}
                  {photo.pageUrl ? (
                    <>
                      {" "}
                      ·{" "}
                      <a className="text-accent" href={photo.pageUrl} target="_blank" rel="noreferrer">
                        File page
                      </a>
                    </>
                  ) : null}
                </p>
                <img className="mt-3 w-full rounded-xl" src={`/api/jobs/${id}/assets/${photo.file}`} alt={photo.credit} />
                {canDecide && (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" disabled={photo.decision === "approve"} onClick={() => onDecidePhoto(photo.id, "approve")}>
                      Approve photo
                    </Button>
                    <Button size="sm" variant="danger" disabled={photo.decision === "reject"} onClick={() => onDecidePhoto(photo.id, "reject")}>
                      Reject photo
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <h3 className="font-serif text-xl">Credits for the description</h3>
        <pre className="whitespace-pre-wrap rounded-2xl bg-ink p-4 text-paper">{content.credits}</pre>
      </div>
    );
  }
  if (selected === "thumbnail_concepts" || selected === "thumbnail") {
    const content = version.content as ThumbnailContent;
    return (
      <div>
        <p className="text-sm text-muted">{content.direction}</p>
        <p className="mt-1 text-sm text-muted">{content.nicheNote}</p>
        <p className="mt-1 text-sm text-muted">{content.likenessNote}</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">YouTube frame 1280×720.</p>
          <Button size="sm" variant="outline" onClick={onFixAspect}>
            Fix aspect ratio
          </Button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {content.variants.map((variant) => (
            <figure key={variant.id} className="overflow-hidden rounded-2xl border border-line">
              {variant.file && (
                <div className="aspect-video overflow-hidden bg-ink">
                  <img className="h-full w-full object-cover" src={`/api/jobs/${id}/assets/${variant.file}`} alt={variant.overlayWords.join(" ")} />
                </div>
              )}
              <figcaption className="px-3 py-2 text-sm">
                {variant.label}: {variant.overlayWords.join(" ")}
                <span className="ml-2 text-muted">1280×720</span>
                {selected === "thumbnail_concepts" && (
                  <button className="ml-2 text-accent" type="button" onClick={() => setFavouriteId(variant.id)}>
                    Favour this
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    );
  }
  if (selected === "metadata") {
    const content = version.content as MetadataContent;
    return (
      <div className="space-y-4 text-sm leading-6">
        <ul>
          {content.titles.map((title) => (
            <li key={title.text} className="border-b border-line py-2">
              <span className="font-serif text-lg text-paper">{title.text}</span>
              {title.recommended ? <span className="ml-2 text-accent">Recommended</span> : null}
              <span className="block text-muted">{title.note}</span>
            </li>
          ))}
        </ul>
        <pre className="whitespace-pre-wrap rounded-2xl bg-ink p-4 text-paper">{content.description}</pre>
        <p>Tags: {content.tags.join(", ")}</p>
        <p>Hashtags: {content.hashtags.join(" ")}</p>
        <h3 className="font-serif text-xl">Publishing, by you</h3>
        <p>{content.publishing.when}</p>
        <ul className="list-disc pl-5 text-muted">
          {content.publishing.doNot.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <h3 className="font-serif text-xl">Rights</h3>
        <p>{content.licensing.verdict}</p>
        <p className="text-muted">{content.licensing.footage}</p>
      </div>
    );
  }
  if (selected === "video") {
    const content = version.content as VideoContent;
    const file = asset("video");
    return (
      <div className="space-y-3 text-sm">
        <p>{content.previewNote}</p>
        {content.handoffZip && (
          <div className="flex flex-wrap gap-3">
            <a className="text-accent" href={`/api/jobs/${id}/assets/${content.handoffZip}?download=1`}>
              Download pack (.zip)
            </a>
            <button className="text-accent" type="button" onClick={() => void fetch(`/api/jobs/${id}/handoff/open`, { method: "POST" })}>
              Open folder
            </button>
            <Button size="sm" variant="outline" onClick={onRoughPreview}>
              Rough preview
            </Button>
          </div>
        )}
        {(content.warnings ?? []).length > 0 && (
          <ul className="text-clay">
            {content.warnings!.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        {(content.packFiles ?? []).length > 0 && (
          <ul className="max-h-48 overflow-auto text-muted">
            {content.packFiles!.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        )}
        <label className="block">
          Upload final edit
          <input
            className="mt-2 block text-sm"
            type="file"
            accept="video/mp4,.mp4"
            onChange={async (event) => {
              const chosen = event.target.files?.[0];
              if (!chosen) return;
              const body = new FormData();
              body.set("file", chosen);
              await fetch(`/api/jobs/${id}/final`, { method: "POST", body });
              onRefresh();
            }}
          />
        </label>
        {content.finalCut && <p className="text-olive">Finished film uploaded.</p>}
        {(content.musicTitle || content.musicCredit) && (
          <div className="rounded-2xl border border-line px-3 py-2">
            {content.musicTitle && <p>Track: {content.musicTitle}{content.musicArtist ? ` — ${content.musicArtist}` : ""}</p>}
            {content.musicSource && <p>Source: {content.musicSource}</p>}
            {content.musicLicence && (
              <p>
                Licence: {content.musicLicence}
                {content.musicLicenceUrl ? (
                  <>
                    {" "}
                    ·{" "}
                    <a className="text-accent" href={content.musicLicenceUrl} target="_blank" rel="noreferrer">
                      deed
                    </a>
                  </>
                ) : null}
              </p>
            )}
            {content.musicSourceUrl && (
              <p>
                <a className="text-accent" href={content.musicSourceUrl} target="_blank" rel="noreferrer">
                  {content.musicSourceUrl}
                </a>
              </p>
            )}
            {content.musicCredit && <p className="text-muted">{content.musicCredit}</p>}
            {canChangeMusic && content.musicId && (
              <Button className="mt-2" size="sm" variant="outline" onClick={onDifferentTrack}>
                Use a different track
              </Button>
            )}
          </div>
        )}
        {(content.photoCredits ?? []).length > 0 && (
          <ul className="text-muted">
            {content.photoCredits!.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {file && <video controls src={`/api/jobs/${id}/assets/${file.path}`} preload="metadata" />}
        {file && (
          <a className="text-accent" href={`/api/jobs/${id}/assets/${file.path}?download=1`}>
            Download the programme
          </a>
        )}
      </div>
    );
  }
  if (selected === "qa") {
    const content = version.content as QaContent;
    return (
      <div className="text-sm">
        <p className={content.passed ? "text-olive" : "text-clay"}>{content.recommendation}</p>
        <ul className="mt-3 space-y-2">
          {content.checks.map((check) => (
            <li key={check.id} className="rounded-2xl border border-line px-3 py-2">
              <span className={check.status === "fail" ? "text-clay" : check.status === "warn" ? "text-accent" : "text-olive"}>
                {check.status} · {check.label}
              </span>
              <span className="mt-1 block text-muted">{check.detail}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const content = version.content as PackageContent;
  const zip = version.assets[0];
  return (
    <div className="text-sm">
      <p>The package is on disk. Approving it does not upload anything.</p>
      <ol className="mt-3 list-decimal space-y-1 pl-5">
        {content.publishSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {zip && (
        <a className="mt-4 inline-block text-accent" href={`/api/jobs/${id}/assets/${zip.path}?download=1`}>
          Download the full package
        </a>
      )}
      <LessonForm id={id} />
      <ul className="mt-4 space-y-1 text-muted">
        {content.files.map((file) => (
          <li key={file.archivePath}>
            {file.archivePath} · {Math.ceil(file.bytes / 1024)} KB
          </li>
        ))}
      </ul>
    </div>
  );
}

function LessonForm({ id }: { id: string }) {
  const [note, setNote] = useState("");
  const [views, setViews] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    const response = await fetch(`/api/jobs/${id}/lessons`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ note, views: views ? Number(views) : undefined }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error ?? "The note was not saved.");
      return;
    }
    setSaved("Saved. The next research pack will carry this.");
    setNote("");
  }

  return (
    <form
      className="mt-6 border-t border-line pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3 className="font-serif text-xl">After you publish</h3>
      <p className="mt-1 text-muted">Views, retention, or a sentence on what worked. The next film’s research will read it. This is not a YouTube connection.</p>
      <label className="mt-3 block text-sm" htmlFor="views">
        Views, if you have them
      </label>
      <input id="views" inputMode="numeric" value={views} onChange={(event) => setViews(event.target.value)} className="mt-1 w-40 rounded-full border border-line bg-ink px-3 py-2" />
      <label className="mt-3 block text-sm" htmlFor="lesson">
        What should the next film learn?
      </label>
      <textarea id="lesson" value={note} onChange={(event) => setNote(event.target.value)} rows={3} className="mt-1 w-full rounded-2xl border border-line bg-ink px-3 py-2" />
      {error && <p className="mt-2 text-clay">{error}</p>}
      {saved && <p className="mt-2 text-olive">{saved}</p>}
      <Button className="mt-3" size="sm" type="submit" disabled={note.trim().length < 8}>
        Save for the next job
      </Button>
    </form>
  );
}

function Compare({
  id,
  selected,
  current,
  previous,
}: {
  id: string;
  selected: StageKey;
  current: DeliverableVersion;
  previous: DeliverableVersion | null;
}) {
  if (!previous) return null;
  if (selected === "script") {
    const a = previous.content as ScriptContent;
    const b = current.content as ScriptContent;
    return (
      <div className="mt-6 grid gap-3 border-t border-line pt-4 md:grid-cols-2">
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-xs text-muted">Version {previous.version} · {a.wordCount} words{"\n"}{a.spokenText.slice(0, 1600)}</pre>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-xs">Version {current.version} · {b.wordCount} words{"\n"}{b.spokenText.slice(0, 1600)}</pre>
      </div>
    );
  }
  if (selected === "thumbnail" || selected === "thumbnail_concepts") {
    const older = (previous.content as ThumbnailContent).variants[0];
    return older?.file ? (
      <p className="mt-4 text-sm text-muted">
        Previous variant: <img className="mt-2 max-w-xs rounded-xl" alt="" src={`/api/jobs/${id}/assets/${older.file}`} />
      </p>
    ) : null;
  }
  return <p className="mt-4 text-sm text-muted">Comparing with version {previous.version}.</p>;
}
