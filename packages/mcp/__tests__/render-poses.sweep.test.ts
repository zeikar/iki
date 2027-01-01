/** `renderPoses` with `sweep`: one capture of the turn. Those with `sweeps` are in
 *  render-poses.sweeps.test.ts, the stills and what is refused in
 *  render-poses.test.ts (apart, vitest runs them a worker each). */

import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { findBrowser } from "../src/render-browser";
import { SHEET_MARGIN, turnTheta } from "../src/sweep";
import { formatNodReport, formatSweepReport } from "../src/sweep-report";
import {
  SWEEP,
  corner,
  model,
  opaquePixel,
  removeRenderDirs,
  rigged,
  sweepOk,
  tmpDir,
} from "./helpers/render-poses";

afterAll(removeRenderDirs);

describe.skipIf(findBrowser() === undefined)("renderPoses in a browser", () => {
  describe("the turn sweep", () => {
    it("writes 90 frames, a manifest on the capture rule, the sheet, the kymograph and the flipbook, with the hair moving", async () => {
      const { modelPath } = await rigged();
      const out = tmpDir();
      const { r, sweep } = await sweepOk({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });

      expect(sweep.dir).toBe(path.join(fs.realpathSync(out), "turn"));
      expect(
        fs.readdirSync(sweep.dir).filter((f) => /^f\d{3}\.png$/.test(f)),
      ).toHaveLength(90);
      for (const k of [0, 44, 89]) {
        const meta = await sharp(
          path.join(sweep.dir, `f${String(k).padStart(3, "0")}.png`),
        ).metadata();
        expect([meta.width, meta.height]).toEqual([560, 560]);
      }
      const manifest = JSON.parse(fs.readFileSync(sweep.manifest, "utf8"));
      expect(manifest.version).toBe(2);
      expect(manifest.parameters).toEqual(["ParamAngleX"]);
      expect(manifest.kymographRow.at).toBe("eye row");
      expect(manifest.fps).toBe(30);
      expect(manifest.frames).toHaveLength(90);
      let hairMoved = false;
      for (const f of manifest.frames) {
        expect(f.t).toBeCloseTo(f.i / 30, 12);
        expect(f).not.toHaveProperty("theta");
        expect(f.values.ParamAngleX).toBeCloseTo(turnTheta(f.t), 9);
        if (Math.abs(f.values.ParamHairSwayX ?? 0) > 1e-6) hairMoved = true;
      }
      expect(hairMoved).toBe(true);

      const sheet = await sharp(sweep.sheet).metadata();
      expect(sheet.width).toBe(3 * 560 + 2 * SHEET_MARGIN);
      expect(sheet.width).toBeLessThanOrEqual(2000);
      expect(sheet.height).toBeLessThanOrEqual(2000);
      const kymo = await sharp(sweep.kymograph!).metadata();
      expect([kymo.width, kymo.height]).toEqual([560, 270]);
      const html = fs.readFileSync(sweep.flipbook, "utf8");
      expect(html).toContain("f000.png");
      expect(html).toContain("f089.png");

      expect(sweep.report).not.toHaveProperty("unavailable");
      if ("unavailable" in sweep.report) return;
      expect(sweep.report.landmarks).toHaveLength(3);
      for (const l of sweep.report.landmarks) {
        expect(l.amplitude).toBeGreaterThan(0);
      }
      expect(
        formatSweepReport(sweep.report).some((l) =>
          l.startsWith("SWEEP turn eye_L:"),
        ),
      ).toBe(true);
      expect(sweep.nod).not.toHaveProperty("unavailable");
      if ("unavailable" in sweep.nod) return;
      expect(sweep.nod.nod[0].id).toBe("eyes");
      const nodLines = formatNodReport(sweep.nod);
      expect(nodLines.some((l) => l.startsWith("SWEEP nod eyes:"))).toBe(true);
      expect(nodLines.some((l) => l.startsWith("SWEEP corner eye_L:"))).toBe(
        true,
      );
      // The stills went where they always do.
      expect(r.poses.map((p) => p.name)).toEqual(["rest"]);
    }, 120_000);

    it("paints the background under the model, the sweep's frames, the sheet's cells and the kymograph", async () => {
      const { modelPath } = await rigged();
      const bare = tmpDir();
      const a = await sweepOk({
        modelPath,
        outDir: bare,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });
      const out = tmpDir();
      const { sweep } = await sweepOk({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
        background: "#101014",
      });
      const ground = [0x10, 0x10, 0x14, 255];
      expect(await corner(path.join(sweep.dir, "f044.png"))).toEqual(ground);
      expect(
        await corner(sweep.sheet, { left: SHEET_MARGIN, top: SHEET_MARGIN }),
      ).toEqual(ground);
      expect(await corner(sweep.kymograph!)).toEqual(ground);

      // The ground goes under the model: a pixel of its paint is unchanged.
      for (const [bareFile, paintedFile] of [
        [path.join(bare, "rest.png"), path.join(out, "rest.png")],
        [path.join(a.sweep.dir, "f044.png"), path.join(sweep.dir, "f044.png")],
      ]) {
        const on = await opaquePixel(bareFile);
        expect(on.pixel[3]).toBe(255);
        expect(await corner(paintedFile, on.at)).toEqual(on.pixel);
        expect(on.pixel).not.toEqual(ground);
      }
    }, 120_000);

    it("frames a sweep by a crop, and keeps the sheet within 2000 px on both sides", async () => {
      const { modelPath, model: m } = await rigged();
      const face = m.parts.find((p) => p.id === "face")!;
      const fw = face.width;
      const { width: W, height: H } = m.canvas;
      const left = W / 2 + face.transform.x - face.width / 2 - fw / 2;
      const top = H / 2 - face.transform.y - face.height / 2 - fw / 2;
      const { sweep } = await sweepOk({
        modelPath,
        outDir: tmpDir(),
        poses: [{ name: "rest", values: {} }],
        sweep: {
          ...SWEEP,
          crop: { x: left, y: top, w: face.width + fw, h: face.height + fw },
        },
      });
      const frame = await sharp(path.join(sweep.dir, "f000.png")).metadata();
      expect(frame.width).toBe(720);
      expect(frame.height!).toBeGreaterThan(frame.width!);
      const sheet = await sharp(sweep.sheet).metadata();
      expect(sheet.width!).toBeLessThanOrEqual(2000);
      expect(sheet.height!).toBeLessThanOrEqual(2000);
    }, 120_000);

    it("shows the spring where the model's Idle loop keys its output", async () => {
      const { modelPath } = await rigged();
      const m = JSON.parse(fs.readFileSync(modelPath, "utf8"));
      m.loops = {
        ...m.loops,
        Idle: [
          {
            description: "hair held aside",
            duration: 1,
            curves: [{ parameter: "ParamHairSwayX", keys: [[0, 15]] }],
          },
        ],
      };
      const dir = tmpDir();
      const heldPath = path.join(dir, "held.iki");
      fs.writeFileSync(heldPath, JSON.stringify(m));
      const { sweep } = await sweepOk({
        modelPath: heldPath,
        outDir: dir,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });
      const { frames } = JSON.parse(fs.readFileSync(sweep.manifest, "utf8"));
      const sway = frames.map(
        (f: { values: Record<string, number> }) => f.values.ParamHairSwayX,
      );
      // At rest through the warm-up, then behind the turn.
      expect(sway[0]).toBeCloseTo(0, 1);
      expect(Math.min(...sway)).toBeLessThan(-0.1);
      expect(Math.max(...sway)).toBeGreaterThan(0.1);
    }, 120_000);

    it("renders the same model twice to the same bytes, the unchanged A/B pair", async () => {
      const { modelPath } = await rigged();
      const input = {
        modelPath,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      };
      const a = (await sweepOk({ ...input, outDir: tmpDir() })).sweep.dir;
      const b = (await sweepOk({ ...input, outDir: tmpDir() })).sweep.dir;
      const files = fs.readdirSync(a).filter((f) => f.endsWith(".png"));
      expect(files).toHaveLength(92);
      for (const f of files) {
        expect(
          fs
            .readFileSync(path.join(a, f))
            .equals(fs.readFileSync(path.join(b, f))),
          f,
        ).toBe(true);
      }
    }, 120_000);

    it("reads a kink on one eye and a pop on the other off a hand-built model", async () => {
      const quad = {
        vertices: [-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5],
        uvs: [0, 0, 1, 0, 0, 1, 1, 1],
        indices: [0, 1, 2, 1, 3, 2],
      };
      const shift = (dx: number) => [dx, 0, dx, 0, dx, 0, dx, 0];
      const warp = (keyforms: { value: number; offsets: number[] }[]) => [
        { parameter: "ParamAngleX", keyforms },
      ];
      const line = (deg: number) => shift((0.5 * deg) / 30);
      const quadPart = (
        id: string,
        x: number,
        size: number,
        warps: ReturnType<typeof warp>,
      ) => ({
        id,
        color: [1, 1, 1, 1] as [number, number, number, number],
        width: size,
        height: size,
        transform: { x, y: id === "face" ? 0 : 20 },
        order: 0,
        mesh: quad,
        warps,
      });
      const m = {
        ...model(400, 400, [], []),
        parameters: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }],
        parts: [
          quadPart(
            "face",
            0,
            200,
            warp([
              { value: -30, offsets: shift(-0.075) },
              { value: 0, offsets: shift(0) },
              { value: 30, offsets: shift(0.075) },
            ]),
          ),
          quadPart(
            "eye_L",
            -50,
            60,
            warp([
              { value: -30, offsets: shift(-0.25) },
              { value: 0, offsets: shift(0) },
              { value: 30, offsets: shift(0.5) },
            ]),
          ),
          quadPart(
            "eye_R",
            50,
            60,
            warp([
              { value: -30, offsets: line(-30) },
              { value: -16, offsets: line(-16) },
              { value: -15, offsets: shift(-0.25 + 1) },
              { value: -14, offsets: line(-14) },
              { value: 0, offsets: shift(0) },
              { value: 30, offsets: line(30) },
            ]),
          ),
        ],
      };
      const dir = tmpDir();
      const modelPath = path.join(dir, "kink.iki");
      fs.writeFileSync(modelPath, JSON.stringify(m));
      const { sweep } = await sweepOk({
        modelPath,
        outDir: dir,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });
      const lines = formatSweepReport(sweep.report);
      expect(lines.find((l) => l.startsWith("SWEEP turn eye_L:"))).toContain(
        "x kink 0.50",
      );
      const eyeR = lines.find((l) => l.startsWith("SWEEP turn eye_R:"))!;
      expect(Number(/pop (\d+\.\d+)/.exec(eyeR)![1])).toBeGreaterThan(5);
    }, 120_000);
  });
});
