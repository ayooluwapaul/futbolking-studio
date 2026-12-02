import { readFileSync } from "node:fs";
import path from "node:path";
import nspell from "nspell";

let checker: ReturnType<typeof nspell> | null = null;

const ALWAYS = [
  "Salah",
  "Mohamed",
  "Liverpool",
  "Chelsea",
  "Roma",
  "Fiorentina",
  "Basel",
  "Klopp",
  "Jürgen",
  "Anfield",
  "Basyoun",
  "Gharbia",
  "Sassuolo",
  "Cuadrado",
  "Genoa",
  "Hellas",
  "Verona",
  "Stamford",
  "Kop",
  "Prem",
  "YouTube",
  "FutbolKing",
  "winger",
  "euros",
];

function spell() {
  if (!checker) {
    const dir = path.join(process.cwd(), "node_modules", "dictionary-en-gb");
    checker = nspell({
      aff: readFileSync(path.join(dir, "index.aff")),
      dic: readFileSync(path.join(dir, "index.dic")),
    });
  }
  return checker;
}

export function misspellings(text: string, extra: string[] = []): string[] {
  const allowed = new Set([...ALWAYS, ...extra].map((word) => word.toLowerCase()));
  const bad = new Set<string>();
  for (const token of text.match(/[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]/g) ?? []) {
    const parts = token.split(/[-'’]/).filter(Boolean);
    const unknown = parts.filter((part) => {
      const lower = part.toLowerCase();
      if (allowed.has(lower)) return false;
      if (/^\d+$/.test(part)) return false;
      return !spell().correct(part) && !spell().correct(lower);
    });
    if (unknown.length === parts.length && unknown.length > 0) bad.add(token);
  }
  return [...bad];
}
