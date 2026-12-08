import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..");
export const UI_ROOT = path.join(REPO_ROOT, "packages", "ui");

/** npm runs workspace scripts inside the workspace; resolve user paths against where npm was invoked. */
export function resolveUserPath(input: string): string {
  return path.resolve(process.env.INIT_CWD ?? process.cwd(), input);
}

export function repoRelative(file: string): string {
  return path.relative(REPO_ROOT, file).split(path.sep).join("/");
}

export function out(line = ""): void {
  process.stdout.write(`${line}\n`);
}

export function fail(message: string): never {
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
}

export interface Logo {
  file: string;
  bytes: Buffer;
  sha256: string;
  width: number;
  height: number;
}

/** §18.1: PNG only, with a transparent background, at least 512 px wide. */
export async function loadLogo(args: readonly string[], usage: string): Promise<Logo> {
  const input = args.find((a) => !a.startsWith("--"));
  if (!input) fail(`missing logo path.\nUsage: ${usage}`);
  const file = resolveUserPath(input);
  const bytes = await readFile(file).catch(() => fail(`cannot read ${file}`));
  const meta = await sharp(bytes)
    .metadata()
    .catch(() => fail(`${file} is not an image`));
  if (meta.format !== "png") fail(`the logo must be a PNG (got ${meta.format}).`);
  if (!meta.hasAlpha)
    fail("the logo PNG must have a transparent background (no alpha channel found).");
  if (meta.width < 512) fail(`the logo must be at least 512 px wide (got ${meta.width}).`);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { file, bytes, sha256, width: meta.width, height: meta.height };
}
