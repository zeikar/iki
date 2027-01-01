/** What the `renderPoses` tests share: the scratch directories, a hand-built
 *  model, one rigged bust a file, and the reads of a PNG's pixels. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { parseIkiModel, type IkiModel } from "@ikijs/format";
import { composeLayersFromParts } from "../../src/compose";
import { renderPoses, type RenderPosesInput } from "../../src/render-poses";
import { autoRigFromLayers } from "../../src/tools";
import { writePartsSet } from "./parts";

export const part = (id: string, x: number, y: number) => ({
  id,
  color: [1, 1, 1, 1] as [number, number, number, number],
  width: 10,
  height: 10,
  transform: { x, y },
  order: 0,
});

export const model = (
  width: number,
  height: number,
  ids: string[] = [],
  parts = [part("mouth", 0, 0)],
): IkiModel => ({
  version: 1,
  name: "t",
  canvas: { width, height },
  parameters: ids.map((id) => ({ id, min: 0, max: 1, default: 0 })),
  parts,
});

// Temp dirs live UNDER cwd (node_modules is gitignored) so they satisfy the
// output-dir confinement to the working directory.
export const createdDirs: string[] = [];
export function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-render-"),
  );
  createdDirs.push(d);
  return d;
}
/** Removes what tmpDir made: each file's afterAll. */
export function removeRenderDirs(): void {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
}

// One pixel of a PNG, the top-left corner unless `at` says otherwise.
export async function corner(
  file: string,
  at: { left: number; top: number } = { left: 0, top: 0 },
): Promise<number[]> {
  const { data } = await sharp(file)
    .ensureAlpha()
    .extract({ ...at, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [...data];
}

// The first fully opaque pixel of a PNG: a pixel of the model's paint.
export async function opaquePixel(
  file: string,
): Promise<{ at: { left: number; top: number }; pixel: number[] }> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < info.width * info.height; i++) {
    if (data[i * 4 + 3] === 255) {
      return {
        at: { left: i % info.width, top: Math.floor(i / info.width) },
        pixel: [...data.subarray(i * 4, i * 4 + 4)],
      };
    }
  }
  throw new Error(`${file} has no opaque pixel`);
}

let fixture: { modelPath: string; model: IkiModel } | undefined;

/** The composed parts fixture, rigged: a bust, made once a file. */
export async function rigged() {
  if (fixture) return fixture;
  const parts = fs.mkdtempSync(path.join(os.tmpdir(), "iki-sweep-parts-"));
  createdDirs.push(parts);
  await writePartsSet(parts);
  const work = tmpDir();
  const composed = await composeLayersFromParts({
    partsDir: parts,
    outDir: work,
  });
  if (!composed.ok) throw new Error(composed.error);
  const modelPath = path.join(work, "bust.iki");
  const done = await autoRigFromLayers({
    layers: composed.layers.map((l) => ({ path: l.path })),
    outputPath: modelPath,
  });
  if (!done.ok) throw new Error(done.error);
  fixture = {
    modelPath,
    model: parseIkiModel(JSON.parse(fs.readFileSync(modelPath, "utf8"))),
  };
  return fixture;
}

export const SWEEP = { name: "turn", preset: "turn" } as const;
export const sweepOk = async (input: RenderPosesInput) => {
  const r = await renderPoses(input);
  if (!r.ok) throw new Error(r.error);
  if (!r.sweep) throw new Error("no sweep in the result");
  return { r, sweep: r.sweep };
};
