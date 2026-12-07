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
