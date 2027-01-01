/** What the full-body tests share: their directories and the composer's calls. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  composeLayersFromParts,
  type ComposeInput,
  type ComposeResult,
} from "../../src/compose";

const createdDirs: string[] = [];
/** Parts are read-only input, so the fixture lives in the system temp dir. */
export function partsDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "iki-full-body-parts-"));
  createdDirs.push(d);
  return d;
}
/** Output must resolve UNDER cwd to satisfy resolveOutputDir; node_modules is
 *  gitignored, matching the tmpDir helpers in compose.test.ts. */
export function outDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-full-body-"),
  );
  createdDirs.push(d);
  return d;
}
/** Removes what partsDir and outDir made: each file's afterAll. */
export function removeFullBodyDirs(): void {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
}

export type ComposeOk = Extract<ComposeResult, { ok: true }>;

export async function composeOk(input: ComposeInput): Promise<ComposeOk> {
  const result = await composeLayersFromParts(input);
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
  return result;
}

export async function composeError(input: ComposeInput): Promise<string> {
  const result = await composeLayersFromParts(input);
  if (result.ok) throw new Error("expected a failure, got ok");
  return result.error;
}

export const TALL = 3650;
