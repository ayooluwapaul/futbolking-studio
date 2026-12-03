import { readFileSync } from "node:fs";
import path from "node:path";

const cache = new Map<string, string>();

export function loadSkill(name: string): string {
  const hit = cache.get(name);
  if (hit) return hit;
  const file = path.join(process.cwd(), "src/studio/skills", `${name}.md`);
  const text = readFileSync(file, "utf8");
  cache.set(name, text);
  return text;
}

export function clearSkillCache() {
  cache.clear();
}
