/** `renderPoses` with `sweeps`: several captures, of any preset. See
 *  render-poses.sweep.test.ts. */

import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { findBrowser } from "../src/render-browser";
import { renderPoses } from "../src/render-poses";
import { SHEET_MARGIN, boxAngles, sweepSpec, turnTheta } from "../src/sweep";
import { checkSweep, formatSweepReport } from "../src/sweep-report";
import {
  SWEEP,
  removeRenderDirs,
  rigged,
  sweepOk,
  tmpDir,
} from "./helpers/render-poses";

afterAll(removeRenderDirs);

describe.skipIf(findBrowser() === undefined)("renderPoses in a browser", () => {
  describe("the turn sweep", () => {
    it("renders sweep and sweeps in one call: the turn as before, the box with 180 frames on its stops, no kymograph", async () => {
      const { modelPath } = await rigged();
      const out = tmpDir();
      const r = await renderPoses({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
        sweeps: [{ name: "turn-nod", preset: "turn-nod" }],
      });
      if (!r.ok) throw new Error(r.error);
      expect(r.sweep!.frames).toBe(90);
      expect(fs.existsSync(path.join(r.sweep!.dir, "kymograph.png"))).toBe(
        true,
      );
      expect(r.sweeps).toHaveLength(1);
      const nod = r.sweeps![0];
      expect(nod.dir).toBe(path.join(fs.realpathSync(out), "turn-nod"));
      expect(nod.preset).toBe("turn-nod");
      expect(nod).not.toHaveProperty("kymograph");
      expect(fs.existsSync(path.join(nod.dir, "kymograph.png"))).toBe(false);
      expect(
        fs.readdirSync(nod.dir).filter((f) => /^f\d{3}\.png$/.test(f)),
      ).toHaveLength(180);
      for (const k of [0, 90, 179]) {
        const meta = await sharp(
          path.join(nod.dir, `f${String(k).padStart(3, "0")}.png`),
        ).metadata();
        expect([meta.width, meta.height]).toEqual([560, 560]);
      }
      const manifest = JSON.parse(fs.readFileSync(nod.manifest, "utf8"));
      expect(manifest.version).toBe(2);
      expect(manifest.kymographRow).toBeNull();
      expect(manifest.durationS).toBe(6);
      expect(manifest.parameters).toEqual(["ParamAngleX", "ParamAngleY"]);
      expect(manifest.frames).toHaveLength(180);
      let hairMoved = false;
      for (const f of manifest.frames) {
        const a = boxAngles(f.i / 30);
        expect(f.values.ParamAngleX).toBeCloseTo(a.x, 9);
        expect(f.values.ParamAngleY).toBeCloseTo(a.y, 9);
        if (Math.abs(f.values.ParamHairSwayX ?? 0) > 1e-6) hairMoved = true;
      }
      expect(hairMoved).toBe(true);
      const stops: [number, number, number][] = [
        [18, 0, -30],
        [36, -30, -30],
        [72, -30, 30],
        [108, 30, 30],
        [144, 30, -30],
      ];
      for (const [k, x, y] of stops) {
        expect(manifest.frames[k].values.ParamAngleX).toBeCloseTo(x, 9);
        expect(manifest.frames[k].values.ParamAngleY).toBeCloseTo(y, 9);
      }
      const sheet = await sharp(nod.sheet).metadata();
      expect(sheet.width).toBe(3 * 560 + 2 * SHEET_MARGIN);
      expect(sheet.width!).toBeLessThanOrEqual(2000);
      expect(sheet.height!).toBeLessThanOrEqual(2000);
      const html = fs.readFileSync(nod.flipbook, "utf8");
      expect(html).toContain("f000.png");
      expect(html).toContain("f179.png");
    }, 120_000);

    it("renders a roll through sweeps: ParamAngleZ on the turn's curve, no kymograph, the sweep lines read off the model", async () => {
      const { modelPath, model } = await rigged();
      const out = tmpDir();
      const r = await renderPoses({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweeps: [{ name: "roll", preset: "roll" }],
      });
      if (!r.ok) throw new Error(r.error);
      const roll = r.sweeps![0];
      expect(roll.preset).toBe("roll");
      expect(roll).not.toHaveProperty("kymograph");
      expect(fs.existsSync(path.join(roll.dir, "kymograph.png"))).toBe(false);
      const manifest = JSON.parse(fs.readFileSync(roll.manifest, "utf8"));
      expect(manifest.parameters).toEqual(["ParamAngleZ"]);
      expect(manifest.kymographRow).toBeNull();
      expect(manifest.frames).toHaveLength(90);
      for (const f of manifest.frames) {
        expect(f.values.ParamAngleZ).toBeCloseTo(turnTheta(f.i / 30), 9);
      }
      // The same curve, so the same nine frames as the turn's sheet.
      expect(manifest.sheet.frames).toEqual(
        sweepSpec(model, "turn").sheet.frames,
      );
      expect(manifest.sheet.frames).toHaveLength(9);
      // The lines are read off the model, not the preset.
      expect(formatSweepReport(roll.report)).toEqual(
        formatSweepReport(checkSweep(model)),
      );
    }, 120_000);

    it("clears a sweep dir's other-preset files when a name is reused", async () => {
      const { modelPath } = await rigged();
      const out = tmpDir();
      await renderPoses({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweeps: [{ name: "reuse", preset: "turn-nod" }],
      });
      const { sweep } = await sweepOk({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: { name: "reuse", preset: "turn" },
      });
      expect(
        fs.readdirSync(sweep.dir).filter((f) => /^f\d{3}\.png$/.test(f)),
      ).toHaveLength(90);
      expect(JSON.parse(fs.readFileSync(sweep.manifest, "utf8")).preset).toBe(
        "turn",
      );
    }, 120_000);

    it("renders the box twice to the same bytes", async () => {
      const { modelPath } = await rigged();
      const input = {
        modelPath,
        poses: [{ name: "rest", values: {} }],
        sweeps: [{ name: "turn-nod", preset: "turn-nod" }] as const,
      };
      const dirs: string[] = [];
      for (let i = 0; i < 2; i++) {
        const r = await renderPoses({
          ...input,
          sweeps: [...input.sweeps],
          outDir: tmpDir(),
        });
        if (!r.ok) throw new Error(r.error);
        dirs.push(r.sweeps![0].dir);
      }
      const files = fs.readdirSync(dirs[0]).filter((f) => f.endsWith(".png"));
      expect(files).toHaveLength(181);
      for (const f of files) {
        expect(
          fs
            .readFileSync(path.join(dirs[0], f))
            .equals(fs.readFileSync(path.join(dirs[1], f))),
          f,
        ).toBe(true);
      }
    }, 120_000);
  });
});
