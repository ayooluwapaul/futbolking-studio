import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { ensureStages, type ClipsContent, type JobState } from "./types";

export type Lesson = { id: string; jobId: string | null; note: string; views: number | null; createdAt: string };

export type Store = {
  save: (state: JobState) => void;
  load: (id: string) => JobState | null;
  list: () => JobState[];
  addLesson: (lesson: Lesson) => void;
  listLessons: () => Lesson[];
  close: () => void;
};

export function openStore(dbPath: string): Store {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      title TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      revision INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lessons (
      id TEXT PRIMARY KEY,
      job_id TEXT,
      note TEXT NOT NULL,
      views INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      source_url TEXT NOT NULL,
      uploader TEXT NOT NULL,
      platform TEXT NOT NULL,
      licence TEXT NOT NULL,
      downloaded_at TEXT NOT NULL,
      risk TEXT NOT NULL,
      decision TEXT NOT NULL,
      duration_seconds REAL NOT NULL,
      file_path TEXT NOT NULL
    );
  `);
  const replaceClips = db.prepare("DELETE FROM clips WHERE job_id = ?");
  const insertClip = db.prepare(`
    INSERT INTO clips (id, job_id, version, source_url, uploader, platform, licence, downloaded_at, risk, decision, duration_seconds, file_path)
    VALUES (@id, @job_id, @version, @source_url, @uploader, @platform, @licence, @downloaded_at, @risk, @decision, @duration_seconds, @file_path)
  `);
  const upsert = db.prepare(`
    INSERT INTO jobs (id, status, title, updated_at, revision, data)
    VALUES (@id, @status, @title, @updated_at, @revision, @data)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      title = excluded.title,
      updated_at = excluded.updated_at,
      revision = excluded.revision,
      data = excluded.data
  `);
  return {
    save(state) {
      state.job.checkpointRevision += 1;
      state.job.updatedAt = new Date().toISOString();
      upsert.run({
        id: state.job.id,
        status: state.job.status,
        title: state.job.title,
        updated_at: state.job.updatedAt,
        revision: state.job.checkpointRevision,
        data: JSON.stringify(state),
      });
      syncClips(state);
    },
    load(id) {
      const row = db.prepare("SELECT data FROM jobs WHERE id = ?").get(id) as { data: string } | undefined;
      return row ? ensureStages(JSON.parse(row.data) as JobState) : null;
    },
    list() {
      const rows = db.prepare("SELECT data FROM jobs ORDER BY updated_at DESC").all() as { data: string }[];
      return rows.map((row) => ensureStages(JSON.parse(row.data) as JobState));
    },
    addLesson(lesson) {
      db.prepare("INSERT INTO lessons (id, job_id, note, views, created_at) VALUES (?, ?, ?, ?, ?)").run(
        lesson.id,
        lesson.jobId,
        lesson.note,
        lesson.views,
        lesson.createdAt,
      );
    },
    listLessons() {
      const rows = db.prepare("SELECT id, job_id, note, views, created_at FROM lessons ORDER BY created_at DESC").all() as {
        id: string;
        job_id: string | null;
        note: string;
        views: number | null;
        created_at: string;
      }[];
      return rows.map((row) => ({ id: row.id, jobId: row.job_id, note: row.note, views: row.views, createdAt: row.created_at }));
    },
    close() {
      db.close();
    },
  };

  function syncClips(state: JobState) {
    const versionNumber = state.stages.clips?.currentVersion;
    replaceClips.run(state.job.id);
    if (!versionNumber) return;
    const version = state.versions.find((item) => item.stage === "clips" && item.version === versionNumber);
    const content = version?.content as ClipsContent | undefined;
    if (!content?.clips) return;
    const write = db.transaction((clips: ClipsContent["clips"]) => {
      for (const clip of clips) {
        insertClip.run({
          id: `${state.job.id}:${versionNumber}:${clip.id}`,
          job_id: state.job.id,
          version: versionNumber,
          source_url: clip.sourceUrl,
          uploader: clip.uploader,
          platform: clip.platform,
          licence: clip.licence,
          downloaded_at: clip.downloadedAt,
          risk: clip.risk,
          decision: clip.decision,
          duration_seconds: clip.durationSeconds,
          file_path: clip.file,
        });
      }
    });
    write(content.clips);
  }
}
