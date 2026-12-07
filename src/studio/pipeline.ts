import { STAGE_DEPS, STAGE_KEYS, STAGE_LABEL, type StageKey } from "./types";

export function ancestors(stage: StageKey): StageKey[] {
  const found: StageKey[] = [];
  const walk = (key: StageKey) => {
    for (const dep of STAGE_DEPS[key]) {
      if (!found.includes(dep)) {
        found.push(dep);
        walk(dep);
      }
    }
  };
  walk(stage);
  return found;
}

export function dependents(stage: StageKey): StageKey[] {
  return STAGE_KEYS.filter((key) => ancestors(key).includes(stage));
}

export type ApprovedRerun = "regenerate" | "restart" | "request_revision";

/** Copy for the confirmation shown before an approved stage is made again. */
export function approvedRerunNotice(stage: StageKey, action: ApprovedRerun): string {
  const verb = action === "restart" ? "Restarting" : action === "request_revision" ? "Revising" : "Regenerating";
  const later = dependents(stage).map((key) => STAGE_LABEL[key]);
  const laterLine = later.length
    ? `These later stages go back for approval: ${later.join(", ")}.`
    : "No later stage depends on this one.";
  const voice = stage === "script" || stage === "audio" ? " This will spend ElevenLabs characters and re-record the narration." : "";
  return `${verb} ${STAGE_LABEL[stage]}.${voice} ${laterLine}`;
}

export function isEarlier(target: StageKey, from: StageKey): boolean {
  return ancestors(from).includes(target);
}

export function stageProgress(stages: Partial<Record<StageKey, { status: string }>>) {
  const total = STAGE_KEYS.length;
  const current =
    STAGE_KEYS.find((key) => {
      const status = stages[key]?.status;
      return status !== "approved" && status !== "cancelled";
    }) ?? STAGE_KEYS[total - 1];
  return {
    key: current,
    label: STAGE_LABEL[current],
    index: STAGE_KEYS.indexOf(current) + 1,
    total,
  };
}
