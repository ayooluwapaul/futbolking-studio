import { STAGE_DEPS, STAGE_KEYS, type StageKey } from "./types";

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
