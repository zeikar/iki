/** What the illustration-cut.face-features*.test.ts files share. */

import { expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  cutLayersFromIllustration,
  type CutLayersFromIllustrationResult,
} from "../../src/illustration-cut";
import {
  characterLandmarks,
  EYE,
  writeFaceFeatures,
} from "./illustration-character";
import { layer, outDir, type Ok } from "./illustration-cut";

export type Written = Awaited<ReturnType<typeof writeFaceFeatures>>;
export async function cutWith(
  imagePath: string,
  faceFeatures: unknown,
  decomposition?: unknown,
  landmarks: Record<string, any> = characterLandmarks(),
): Promise<CutLayersFromIllustrationResult> {
  return cutLayersFromIllustration({
    imagePath,
    landmarks,
    outputDir: outDir(),
    faceFeatures,
    decomposition,
  });
}

export async function cutOk(
  imagePath: string,
  faceFeatures: unknown,
  decomposition?: unknown,
): Promise<Ok> {
  const r = await cutWith(imagePath, faceFeatures, decomposition);
  if (!r.ok) throw new Error(r.error);
  return r;
}

/** Every file under `dir`, by path relative to it. */
export function filesOf(dir: string, rel = ""): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const e of fs.readdirSync(path.join(dir, rel), {
    withFileTypes: true,
  })) {
    const at = path.join(rel, e.name);
    if (e.isDirectory()) {
      for (const [k, v] of filesOf(dir, at)) out.set(k, v);
    } else out.set(at, fs.readFileSync(path.join(dir, at)));
  }
  return out;
}

export const raw = (file: string) => sharp(file).ensureAlpha().raw().toBuffer();
export const rawOf = (r: Ok, role: string) => raw(layer(r, role).path);
export const SIDES = { R: EYE.R, L: EYE.L } as const;
export const FEATURE_ROLES = [
  "eye_L",
  "eye_R",
  "iris_L",
  "iris_R",
  "lash_L",
  "lash_R",
  "lash_lower_L",
  "lash_lower_R",
  "brow_L",
  "brow_R",
];
export const PART_CHECKS = [
  "creases",
  "whites",
  "irises",
  "lashes_lower",
  "lashes_upper",
  "brows",
].map((p) => `faceFeatures.${p}`);

/** The roles' files of two cuts differ nowhere but in `except`. */
export async function sameFilesBut(a: Ok, b: Ok, except: string[]) {
  const fa = filesOf(a.outputDir);
  const fb = filesOf(b.outputDir);
  expect([...fa.keys()].sort()).toEqual([...fb.keys()].sort());
  for (const [file, bytes] of fa) {
    if (except.includes(file.replace(/\.png$/, ""))) continue;
    expect(bytes.equals(fb.get(file)!), file).toBe(true);
  }
}
