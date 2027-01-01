/** `renderRigPlanLadder` with `sweep: true`. The rest is in
 *  rig-plan-ladder.test.ts (apart, vitest runs them a worker each). */

import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { composeLayersFromParts } from "../src/compose";
import { findBrowser } from "../src/render-browser";
import { renderRigPlanLadder, type LadderInput } from "../src/rig-plan-ladder";
import { writePartsSet } from "./helpers/parts";

// Temp dirs live UNDER cwd (node_modules is gitignored), as the other tests do.
const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-ladder-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

describe.skipIf(findBrowser() === undefined)(
  "renderRigPlanLadder in a browser",
  () => {
    const fixtures = new Map<string, { layers: { path: string }[] }>();
    async function parts(omit: string[] = []) {
      const key = omit.join(",");
      const cached = fixtures.get(key);
      if (cached) return cached;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iki-ladder-parts-"));
      createdDirs.push(dir);
      await writePartsSet(dir, { omit });
      const work = tmpDir();
      const composed = await composeLayersFromParts({
        partsDir: dir,
        outDir: work,
      });
      if (!composed.ok) throw new Error(composed.error);
      const made = { layers: composed.layers.map((l) => ({ path: l.path })) };
      fixtures.set(key, made);
      return made;
    }

    const ok = async (input: LadderInput) => {
      const r = await renderRigPlanLadder(input);
      if (!r.ok) throw new Error(r.error);
      return r;
    };

    // The two sweeps take up to a minute under CI's coverage run.
    it("returns each value's turn sweep sheet with sweep: true", async () => {
      const { layers } = await parts();
      const r = await ok({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir: tmpDir(),
        sweep: true,
      });
      for (const v of r.values) {
        expect(v.sweepSheet).toBe(path.join(v.dir, "turn", "sheet.png"));
        expect(fs.existsSync(v.sweepSheet!)).toBe(true);
      }
      expect(r.report).toContain("sweep ");
    }, 180_000);

    it("sweeps the nod of a field that is judged on it", async () => {
      const { layers } = await parts();
      const r = await ok({
        layers,
        rigPlan: { turn: { angle: 28 } },
        field: "nod.angle",
        values: [25],
        outDir: tmpDir(),
        sweep: true,
      });
      expect(r.values.map((v) => v.sweepSheet)).toEqual(
        r.values.map((v) => path.join(v.dir, "turn-nod", "sheet.png")),
      );
    }, 180_000);
  },
);
