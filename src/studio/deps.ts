import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";

export function assertInstalledDependencies(root = process.cwd()): void {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const require = createRequire(path.join(root, "package.json"));
  const missing: string[] = [];
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    try {
      require.resolve(name);
    } catch {
      missing.push(name);
    }
  }
  if (missing.length > 0) {
    throw new Error(`A package is missing (${missing.join(", ")}). Run npm install, or start with ./studio.sh.`);
  }
}
