import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { JobState } from "./types";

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
    },
    load(id) {
      const row = db.prepare("SELECT data FROM jobs WHERE id = ?").get(id) as { data: string } | undefined;
      return row ? (JSON.parse(row.data) as JobState) : null;
    },
    list() {
      const rows = db.prepare("SELECT data FROM jobs ORDER BY updated_at DESC").all() as { data: string }[];
      return rows.map((row) => JSON.parse(row.data) as JobState);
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
}
