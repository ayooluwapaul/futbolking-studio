import path from "node:path";
import { assertInstalledDependencies } from "./deps";
import { openStudio, type Studio } from "./studio";

const globalStore = globalThis as unknown as {
  __futbolking?: Studio;
  __futbolkingTimer?: ReturnType<typeof setInterval>;
};

export function getStudio(): Studio {
  assertInstalledDependencies();
  if (!globalStore.__futbolking) {
    const dataDir = path.resolve(/*turbopackIgnore: true*/ process.env.STUDIO_DATA_DIR || path.join(process.cwd(), "data"));
    const studio = openStudio({
      dataDir,
      media: process.env.STUDIO_MEDIA === "fast" ? "fast" : "full",
    });
    studio.recover();
    if (studio.listJobs().length === 0 && process.env.STUDIO_SEED === "1") {
      const demo = studio.createJob({ demo: true, mode: "mock" });
      void studio.tick(demo.job.id);
    }
    globalStore.__futbolking = studio;
  }
  if (!globalStore.__futbolkingTimer) {
    globalStore.__futbolkingTimer = setInterval(() => {
      const studio = globalStore.__futbolking;
      if (!studio) return;
      for (const state of studio.listJobs()) {
        if (state.job.status === "queued" || state.job.status === "running") {
          void studio.tick(state.job.id);
        }
      }
    }, 1500);
    globalStore.__futbolkingTimer.unref?.();
  }
  return globalStore.__futbolking;
}

export function startWorker() {
  getStudio();
}
