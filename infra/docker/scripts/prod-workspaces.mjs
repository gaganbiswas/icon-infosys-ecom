// Usage (inside a Docker build stage, never on a developer machine):
//   node prod-workspaces.mjs <workspace-dir>     e.g. apps/api
//
// Rewrites the manifests so `npm prune --omit=dev --omit=peer` leaves only what <workspace-dir> needs
// at runtime. npm's lockfile keeps a single dev/prod flag per package across ALL workspaces, so a
// workspace-scoped `npm ci --omit=dev` still installs other apps' and tooling packages.
//   1. Keep the target plus the workspaces it depends on (runtime `dependencies` only).
//   2. Drop every devDependencies block, so nothing tries to resolve dropped workspaces.
//   3. Print the workspace dirs to delete, one per line.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const target = process.argv[2];
if (!target) throw new Error("usage: node prod-workspaces.mjs <workspace-dir>");

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

const root = readJson("package.json");
// Supports the two forms this repo uses: "dir/*" and an explicit "dir/name".
const dirs = root.workspaces.flatMap((pattern) => {
  if (!pattern.endsWith("/*")) return [pattern];
  const parent = pattern.slice(0, -2);
  return readdirSync(parent, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(path.join(parent, entry.name, "package.json")),
    )
    .map((entry) => `${parent}/${entry.name}`);
});
const byName = new Map(dirs.map((dir) => [readJson(path.join(dir, "package.json")).name, dir]));

const keep = new Set();
const visit = (dir) => {
  if (keep.has(dir)) return;
  keep.add(dir);
  for (const dep of Object.keys(readJson(path.join(dir, "package.json")).dependencies ?? {})) {
    const local = byName.get(dep);
    if (local) visit(local);
  }
};
visit(target);

delete root.devDependencies;
root.workspaces = [...keep];
writeJson("package.json", root);
for (const dir of keep) {
  const manifest = readJson(path.join(dir, "package.json"));
  delete manifest.devDependencies;
  writeJson(path.join(dir, "package.json"), manifest);
}
process.stdout.write(dirs.filter((dir) => !keep.has(dir)).join("\n") + "\n");
