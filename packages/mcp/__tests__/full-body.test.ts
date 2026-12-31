/**
 * The full-body path on script-drawn parts: the composer on a canvas grown
 * downward by `canvasHeight`, and what the measure and the rig make of it.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  armGeometry,
  createLayerSetMeasurer,
  forearmPoseGeometry,
  ROLE_TABLE,
} from "@ikijs/editor";
import { ARM_WIDTH, SHOULDER_DROP } from "../src/compose-arms";
import { coversSteadily } from "../src/custom-gate";
import { formatFoldReport } from "../src/fold-report";
import {
  CANVAS,
  ORDER,
  composeLayersFromParts,
  type ComposeInput,
  type ComposeResult,
} from "../src/compose";
import { parseIkiModel } from "@ikijs/format";
import { decodePng } from "../src/node-images";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createIkiMcpServer } from "../src/server";
import { autoRigFromLayers, type AutoRigInput } from "../src/tools";
import {
  ARM_MARK,
  SKIN,
  SLEEVE,
  writeFullBodyParts,
  writePartsSet,
} from "./helpers/parts";

const createdDirs: string[] = [];
/** Parts are read-only input, so the fixture lives in the system temp dir. */
function partsDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "iki-full-body-parts-"));
  createdDirs.push(d);
  return d;
}
/** Output must resolve UNDER cwd to satisfy resolveOutputDir; node_modules is
 *  gitignored, matching the tmpDir helpers in compose.test.ts. */
function outDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-full-body-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

type ComposeOk = Extract<ComposeResult, { ok: true }>;

async function composeOk(input: ComposeInput): Promise<ComposeOk> {
  const result = await composeLayersFromParts(input);
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
  return result;
}

async function composeError(input: ComposeInput): Promise<string> {
  const result = await composeLayersFromParts(input);
  if (result.ok) throw new Error("expected a failure, got ok");
  return result.error;
}

const TALL = 3650;

describe("compose on a tall canvas", () => {
  let parts: string;
  let square: ComposeOk;
  let tall: ComposeOk;

  beforeAll(async () => {
    parts = partsDir();
    await writePartsSet(parts);
    square = await composeOk({ partsDir: parts, outDir: outDir() });
    tall = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
    });
  }, 120_000);

  const layerOf = (result: ComposeOk, role: string) =>
    result.layers.find((l) => l.role === role)!;

  it("composes byte-identically at canvasHeight 1100", async () => {
    const explicit = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: CANVAS,
    });
    expect(explicit.layers.map((l) => l.role)).toEqual(
      square.layers.map((l) => l.role),
    );
    for (const layer of explicit.layers) {
      const bytes = fs.readFileSync(layer.path);
      expect(
        bytes.equals(fs.readFileSync(layerOf(square, layer.role).path)),
        layer.role,
      ).toBe(true);
    }
    expect(
      fs.readFileSync(explicit.preview).equals(fs.readFileSync(square.preview)),
    ).toBe(true);
  });

  it("grows the canvas downward: every part where the square compose puts it", async () => {
    expect(tall.layers.map((l) => l.role)).toEqual(
      square.layers.map((l) => l.role),
    );
    for (const layer of tall.layers) {
      const meta = await sharp(layer.path).metadata();
      expect([meta.width, meta.height], layer.role).toEqual([CANVAS, TALL]);
      const { width, height, left, top } = layerOf(square, layer.role);
      expect(layer, layer.role).toMatchObject({ width, height, left, top });
    }
    const preview = await sharp(tall.preview).metadata();
    expect([preview.width, preview.height]).toEqual([CANVAS, TALL]);

    const tallFace = await decodePng(layerOf(tall, "face").path);
    const squareFace = await decodePng(layerOf(square, "face").path);
    const squareBytes = CANVAS * CANVAS * 4;
    expect(tallFace.rgba.subarray(0, squareBytes).equals(squareFace.rgba)).toBe(
      true,
    );
    const below = tallFace.rgba.subarray(squareBytes);
    let opaque = 0;
    for (let i = 3; i < below.length; i += 4) if (below[i] !== 0) opaque++;
    expect(opaque).toBe(0);
  });

  it("bounds w by the width and h by the height", async () => {
    const stretched = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: { body: { h: 2000 } },
    });
    expect(layerOf(stretched, "body").height).toBe(2000);

    expect(
      await composeError({
        partsDir: parts,
        outDir: outDir(),
        canvasHeight: TALL,
        layout: { body: { h: TALL + 1 } },
      }),
    ).toBe(`layout.body.h must be an integer in 1..${TALL}, got ${TALL + 1}`);
    expect(
      await composeError({
        partsDir: parts,
        outDir: outDir(),
        canvasHeight: TALL,
        layout: { body: { w: CANVAS + 1 } },
      }),
    ).toBe(
      `layout.body.w must be an integer in 1..${CANVAS}, got ${CANVAS + 1}`,
    );
  });

  it("fits a part taller than 1100 that the square canvas refuses", async () => {
    // compose.test.ts's strip face: a 4x100 part scaled to 100px wide is
    // 2500px tall.
    const strip = partsDir();
    await writePartsSet(strip);
    const rgba = Buffer.alloc(20 * 120 * 4);
    for (let y = 10; y < 110; y++) {
      for (let x = 8; x < 12; x++) {
        const i = (y * 20 + x) * 4;
        rgba[i] = rgba[i + 1] = rgba[i + 2] = 30;
        rgba[i + 3] = 255;
      }
    }
    await sharp(rgba, { raw: { width: 20, height: 120, channels: 4 } })
      .png()
      .toFile(path.join(strip, "face.png"));
    const layout = { face: { w: 100 } };

    expect(
      await composeError({ partsDir: strip, outDir: outDir(), layout }),
    ).toBe(`layout.face.w: resized part 100x2500 exceeds the ${CANVAS} canvas`);
    const result = await composeOk({
      partsDir: strip,
      outDir: outDir(),
      canvasHeight: TALL,
      layout,
    });
    expect(layerOf(result, "face")).toMatchObject({
      width: 100,
      height: 2500,
    });
  });

  it("places a part below row 1100, and refuses one past the last row", async () => {
    const low = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: { body: { cy: 3000 } },
    });
    const body = layerOf(low, "body");
    expect(body.top).toBe(Math.round(3000 - body.height / 2));
    expect(body.top).toBeGreaterThan(CANVAS);

    // Its top on the row past the last one: the part misses the canvas.
    const error = await composeError({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: { body: { cy: TALL + body.height / 2 } },
    });
    expect(error).toBe(
      `layout.body.cx/cy: the placed part (${body.width}x${body.height} at ${body.left},${TALL}) ` +
        `falls entirely outside the ${CANVAS}x${TALL} canvas`,
    );
  });

  it.each([3651, 1098, 4098, 3650.5])(
    "refuses canvasHeight %s before decoding anything",
    async (canvasHeight) => {
      // An empty parts dir: anything decoded first would fail on the
      // missing eyewhite instead.
      const error = await composeError({
        partsDir: partsDir(),
        outDir: outDir(),
        canvasHeight,
      });
      expect(error).toBe(
        `canvasHeight must be an even integer in 1100..4096, got ${canvasHeight}`,
      );
    },
  );
});

describe("arms", () => {
  // The full body's torso is 160x600 trimmed: at w 600 it is 2250 tall, and
  // cy 1585 puts its top at row 460, under the face.
  const body = { w: 600, cy: 1585 };
  let parts: string;
  let composed: ComposeOk;

  beforeAll(async () => {
    parts = partsDir();
    await writeFullBodyParts(parts);
    composed = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: { body },
    });
  }, 120_000);

  const layerOf = (result: ComposeOk, role: string) =>
    result.layers.find((l) => l.role === role)!;

  /** The mean column of a composed layer's pixels near ARM_MARK. */
  async function markColumn(layerPath: string): Promise<number> {
    const { rgba, width } = await decodePng(layerPath);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] <= 128) continue;
      if (![0, 1, 2].every((c) => Math.abs(rgba[i + c] - ARM_MARK[c]) <= 8))
        continue;
      sum += (i / 4) % width;
      n++;
    }
    if (n === 0) throw new Error("no pixel near ARM_MARK");
    return sum / n;
  }

  /** A composed arm's shoulder pivot as the rig reads it, in canvas px
   *  (pixel x covers [x, x + 1)). */
  async function shoulderOf(result: ComposeOk, role: "arm_L" | "arm_R") {
    const { rgba } = await decodePng(layerOf(result, role).path);
    const layer = createLayerSetMeasurer({ width: CANVAS, height: TALL }).add({
      role,
      fileName: "arm.png",
      rgba,
    })!;
    const { shoulder } = armGeometry(layer, 0);
    return { x: shoulder.x + CANVAS / 2, y: TALL / 2 - shoulder.y };
  }

  it("draws in ROLE_TABLE's order", () => {
    const roles = ROLE_TABLE.map((r) => r.role);
    for (const role of ORDER) expect(roles, role).toContain(role);
    expect(roles.filter((r) => (ORDER as string[]).includes(r))).toEqual(ORDER);
  });

  it("composes arm_R as drawn and arm_L mirrored, and flips both under mirrorParts", async () => {
    // arm.png is the arm on the screen left, its mark in its left half.
    const flipped = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: { body },
      mirrorParts: ["arm.png"],
    });
    for (const [result, sign] of [
      [composed, 1],
      [flipped, -1],
    ] as const) {
      for (const [role, side] of [
        ["arm_R", -1],
        ["arm_L", 1],
      ] as const) {
        const layer = layerOf(result, role);
        const mark = await markColumn(layer.path);
        expect(
          Math.sign(mark - (layer.left + layer.width / 2)),
          `${role}, mirrored: ${sign === -1}`,
        ).toBe(side * sign);
      }
    }
  });

  it("hangs each arm's shoulder pivot on the body box's shoulder corner", async () => {
    const box = layerOf(composed, "body");
    expect(box.width).toBe(body.w);
    const cornerY = box.top + SHOULDER_DROP * box.height;
    for (const [role, cornerX] of [
      ["arm_R", box.left],
      ["arm_L", box.left + box.width],
    ] as const) {
      expect(layerOf(composed, role).width, role).toBe(
        Math.round(ARM_WIDTH * box.width),
      );
      const pivot = await shoulderOf(composed, role);
      expect(Math.abs(pivot.x - cornerX), role).toBeLessThanOrEqual(1);
      expect(Math.abs(pivot.y - cornerY), role).toBeLessThanOrEqual(1);
    }
  });

  it("centres an arm on a set cx/cy and sizes it to a set w", async () => {
    const result = await composeOk({
      partsDir: parts,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: {
        body,
        arm_R: { cx: 300, cy: 1500, w: 100 },
        arm_L: { w: 100 },
      },
    });
    const armR = layerOf(result, "arm_R");
    expect(armR.width).toBe(100);
    expect([armR.left, armR.top]).toEqual([
      250,
      Math.round(1500 - armR.height / 2),
    ]);
    // A set w alone leaves the pivot on the corner.
    const box = layerOf(result, "body");
    expect(layerOf(result, "arm_L").width).toBe(100);
    const pivot = await shoulderOf(result, "arm_L");
    expect(Math.abs(pivot.x - (box.left + box.width))).toBeLessThanOrEqual(1);
    expect(
      Math.abs(pivot.y - (box.top + SHOULDER_DROP * box.height)),
    ).toBeLessThanOrEqual(1);
  });

  it("hangs a long-necked body's arms on SHOULDER_DROP's row and gives both readings", async () => {
    // A 120-row neck: the torso starts 0.2 of the crop down, so SHOULDER_DROP's
    // row (0.12) is the neck. The composer keeps it (row widths cannot tell a
    // neck from shoulders over a garment); the cap check, which fails there,
    // names both readings instead of a cx move onto the neck.
    const dir = partsDir();
    await writeFullBodyParts(dir, { neck: 120 });
    const result = await composeOk({
      partsDir: dir,
      outDir: outDir(),
      canvasHeight: TALL,
      layout: { body },
    });
    const box = layerOf(result, "body");
    for (const [role, cornerX] of [
      ["arm_R", box.left],
      ["arm_L", box.left + box.width],
    ] as const) {
      const pivot = await shoulderOf(result, role);
      expect(Math.abs(pivot.x - cornerX), role).toBeLessThanOrEqual(1);
      expect(
        Math.abs(pivot.y - (box.top + SHOULDER_DROP * box.height)),
        role,
      ).toBeLessThanOrEqual(1);
      const [warning, ...rest] = result.measure.warnings.filter((w) =>
        w.startsWith(`${role}:`),
      );
      expect(rest, role).toEqual([]);
      expect(warning, role).toContain("Read the shoulder line off preview.png");
      expect(warning, role).toContain(`move layout.${role}.cy down`);
      expect(warning, role).toContain(`move layout.${role}.cx`);
    }
  });

  it("never warns an A-line body's arms hung on the dress's edge", async () => {
    // The dress flares to twice the shoulders inside the upper band, so the
    // pivot's row is much narrower than the body below it; an arm placed on
    // its edge passes the cap check, and so gets no warning either way.
    const dir = partsDir();
    await writeFullBodyParts(dir, { aLine: true });
    const input = { partsDir: dir, outDir: outDir(), canvasHeight: TALL };
    const first = await composeOk({ ...input, layout: { body } });
    const box = layerOf(first, "body");
    const row = box.top + SHOULDER_DROP * box.height;
    // Hang each arm's pivot on the dress's edge on that row (cx set, cy unset).
    const { rgba } = await decodePng(layerOf(first, "body").path);
    const bodyLayer = createLayerSetMeasurer({
      width: CANVAS,
      height: TALL,
    }).add({ role: "body", fileName: "body.png", rgba })!;
    const runs = bodyLayer.rowRuns![Math.floor(row) - bodyLayer.bbox.y];
    const layout: Record<string, { cx?: number; w?: number }> = { body };
    for (const [role, edge] of [
      ["arm_R", runs[0]],
      ["arm_L", runs[runs.length - 1]],
    ] as const) {
      const layer = layerOf(first, role);
      const pivot = await shoulderOf(first, role);
      layout[role] = { cx: layer.left + layer.width / 2 + (edge - pivot.x) };
    }
    const result = await composeOk({ ...input, layout });
    for (const role of ["arm_R", "arm_L"] as const) {
      const pivot = await shoulderOf(result, role);
      expect(Math.abs(pivot.y - row), role).toBeLessThanOrEqual(1);
    }
    expect(result.measure.warnings.filter((w) => w.startsWith("arm_"))).toEqual(
      [],
    );
  });

  it("leaves a bust's skipped list as it was, and removes an earlier compose's arms", async () => {
    const dir = partsDir();
    await writeFullBodyParts(dir);
    const out = outDir();
    const input = {
      partsDir: dir,
      outDir: out,
      canvasHeight: TALL,
      layout: { body },
    };
    const withArms = await composeOk(input);
    expect(withArms.layers.map((l) => l.role)).toEqual(
      expect.arrayContaining(["arm_L", "arm_R"]),
    );

    fs.rmSync(path.join(dir, "arm.png"));
    const result = await composeOk(input);
    for (const role of ["arm_L", "arm_R"]) {
      expect(fs.existsSync(path.join(out, `${role}.png`)), role).toBe(false);
    }
    expect(result.layers.filter((l) => l.role.startsWith("arm_"))).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it("refuses an arm without a body, and an arm too short to rig", async () => {
    const noBody = partsDir();
    await writeFullBodyParts(noBody);
    fs.rmSync(path.join(noBody, "body.png"));
    expect(
      await composeError({
        partsDir: noBody,
        outDir: outDir(),
        canvasHeight: TALL,
      }),
    ).toMatch(/^arm\.png: an arm needs body\.png/);

    const squat = partsDir();
    await writeFullBodyParts(squat, { arm: "squat" });
    // arm_L is placed first in ORDER.
    expect(
      await composeError({
        partsDir: squat,
        outDir: outDir(),
        canvasHeight: TALL,
        layout: { body },
      }),
    ).toMatch(/^layout\.arm_L: .*layer "arm\.png": the arm is too short/);
  });

  describe("the pose forearm", () => {
    let poseParts: string;
    let posed: ComposeOk;
    const layout = { body };

    beforeAll(async () => {
      poseParts = partsDir();
      await writeFullBodyParts(poseParts, { pose: true });
      posed = await composeOk({
        partsDir: poseParts,
        outDir: outDir(),
        canvasHeight: TALL,
        layout,
      });
    }, 120_000);

    /** A composed layer as the rig measures it. */
    async function measuredLayer(result: ComposeOk, role: string) {
      const { rgba } = await decodePng(layerOf(result, role).path);
      return createLayerSetMeasurer({ width: CANVAS, height: TALL }).add({
        role,
        fileName: `${role}.png`,
        rgba,
      })!;
    }

    /** A pose forearm's pivot and elbow-end width, and its arm's elbow and
     *  seam run, in canvas px. */
    async function jointOf(
      result: ComposeOk,
      pose: "forearm_pose_L" | "forearm_pose_R",
      arm: "arm_L" | "arm_R",
    ) {
      const a = armGeometry(await measuredLayer(result, arm), 0);
      const b = forearmPoseGeometry(await measuredLayer(result, pose));
      return {
        elbow: { x: a.elbow.x + CANVAS / 2, y: TALL / 2 - a.elbow.y },
        pivot: { x: b.pivot.x + CANVAS / 2, y: TALL / 2 - b.pivot.y },
        armRun: a.seamRun[1] - a.seamRun[0],
        poseRun: 2 * b.radius,
      };
    }

    /** The RGB of a PNG's pixel (x, y). */
    async function rgbAt(file: string, x: number, y: number) {
      const { rgba, width } = await decodePng(file);
      const i = (y * width + x) * 4;
      return [rgba[i], rgba[i + 1], rgba[i + 2]];
    }

    it("composes forearm_pose_R as drawn and forearm_pose_L mirrored, and flips both under mirrorParts", async () => {
      const flipped = await composeOk({
        partsDir: poseParts,
        outDir: outDir(),
        canvasHeight: TALL,
        layout,
        mirrorParts: ["forearm_pose.png"],
      });
      for (const [result, sign] of [
        [posed, 1],
        [flipped, -1],
      ] as const) {
        for (const [role, side] of [
          ["forearm_pose_R", -1],
          ["forearm_pose_L", 1],
        ] as const) {
          const layer = layerOf(result, role);
          const mark = await markColumn(layer.path);
          expect(
            Math.sign(mark - (layer.left + layer.width / 2)),
            `${role}, mirrored: ${sign === -1}`,
          ).toBe(side * sign);
        }
      }
    });

    it("pins each pose forearm's pivot on its arm's elbow, scaled to the elbow run", async () => {
      for (const [pose, arm] of [
        ["forearm_pose_R", "arm_R"],
        ["forearm_pose_L", "arm_L"],
      ] as const) {
        const { elbow, pivot, armRun, poseRun } = await jointOf(
          posed,
          pose,
          arm,
        );
        expect(Math.abs(pivot.x - elbow.x), pose).toBeLessThanOrEqual(1);
        expect(Math.abs(pivot.y - elbow.y), pose).toBeLessThanOrEqual(1);
        expect(Math.abs(poseRun - armRun), pose).toBeLessThanOrEqual(1);
      }
    });

    it("honours a set w and a set cx/cy", async () => {
      const result = await composeOk({
        partsDir: poseParts,
        outDir: outDir(),
        canvasHeight: TALL,
        layout: {
          body,
          forearm_pose_R: { w: 120, cx: 300, cy: 1000 },
          forearm_pose_L: { w: 90 },
        },
      });
      const r = layerOf(result, "forearm_pose_R");
      expect(r.width).toBe(120);
      expect([r.left, r.top]).toEqual([240, Math.round(1000 - r.height / 2)]);
      // A set w alone leaves the pivot on the elbow.
      expect(layerOf(result, "forearm_pose_L").width).toBe(90);
      const { elbow, pivot } = await jointOf(result, "forearm_pose_L", "arm_L");
      expect(Math.abs(pivot.x - elbow.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(pivot.y - elbow.y)).toBeLessThanOrEqual(1);
    });

    it("refuses a pose forearm without its arm", async () => {
      const noArm = partsDir();
      await writeFullBodyParts(noArm, { pose: true });
      fs.rmSync(path.join(noArm, "arm.png"));
      expect(
        await composeError({
          partsDir: noArm,
          outDir: outDir(),
          canvasHeight: TALL,
          layout,
        }),
      ).toBe(
        "forearm_pose.png: a pose forearm needs arm.png — the composer pins it on the arm's elbow, and auto_rig_from_layers hangs it from the arm",
      );
    });

    it("leaves preview.png the rest pose, byte for byte, and swaps the hanging forearm out of preview-pose.png", async () => {
      const bare = partsDir();
      await writeFullBodyParts(bare);
      const without = await composeOk({
        partsDir: bare,
        outDir: outDir(),
        canvasHeight: TALL,
        layout,
      });
      expect(without.previewPose).toBeUndefined();
      expect(
        fs.readFileSync(posed.preview).equals(fs.readFileSync(without.preview)),
      ).toBe(true);
      expect(fs.existsSync(path.join(posed.outDir, "preview-pose.png"))).toBe(
        true,
      );
      expect(posed.previewPose).toBe(
        path.join(posed.outDir, "preview-pose.png"),
      );

      const BG = [245, 245, 248];
      const near = (got: number[], want: number[]) =>
        got.every((c, i) => Math.abs(c - want[i]) <= 3);
      const { elbow } = await jointOf(posed, "forearm_pose_R", "arm_R");
      const pose = layerOf(posed, "forearm_pose_R");
      // On A's run-centre column, from under the pose forearm's rounded end
      // down to A's last painted row there: only the hanging forearm paints
      // there, so the pose preview shows what is under it (the torso or the
      // background) and the rest preview shows the sleeve or the skin.
      const x = Math.round(elbow.x);
      const first = pose.top + pose.height;
      const armLayer = await decodePng(layerOf(posed, "arm_R").path);
      let last = first;
      for (let y = first; y < TALL; y++) {
        if (armLayer.rgba[(y * armLayer.width + x) * 4 + 3] === 255) last = y;
      }
      expect(last).toBeGreaterThan(first + 20);
      for (let y = first; y <= last; y++) {
        const under = await rgbAt(posed.previewPose!, x, y);
        // The torso's edge may run through the column: a blend of the
        // torso and the background, never the sleeve or the skin.
        expect(
          near(under, [...SLEEVE]) || near(under, [...SKIN]),
          `row ${y} ${under}`,
        ).toBe(false);
        expect(
          under.every((c, i) => c >= [20, 20, 30][i] - 3 && c <= BG[i] + 3),
          `row ${y} ${under}`,
        ).toBe(true);
        // The hanging forearm paints there at rest, wherever it is
        // sleeve, skin or the mark on it.
        expect(await rgbAt(posed.preview, x, y), `rest row ${y}`).not.toEqual(
          under,
        );
      }

      // In B's hand: B's skin in the pose preview where nothing else covers
      // it at rest, which shows the background there.
      const { rgba, width } = await decodePng(pose.path);
      const rest = await decodePng(posed.preview);
      let hand: { x: number; y: number } | undefined;
      for (let y = pose.top; y < pose.top + pose.height && !hand; y++) {
        for (let c = pose.left; c < pose.left + pose.width; c++) {
          const i = (y * width + c) * 4;
          if (
            rgba[i + 3] === 255 &&
            near([rgba[i], rgba[i + 1], rgba[i + 2]], [...SKIN]) &&
            near([rest.rgba[i], rest.rgba[i + 1], rest.rgba[i + 2]], BG)
          ) {
            hand = { x: c, y };
            break;
          }
        }
      }
      expect(hand).toBeDefined();
      expect(
        near(await rgbAt(posed.previewPose!, hand!.x, hand!.y), [...SKIN]),
      ).toBe(true);
    }, 120_000);

    it("removes the pose layers and preview-pose.png once forearm_pose.png is gone", async () => {
      const dir = partsDir();
      await writeFullBodyParts(dir, { pose: true });
      const out = outDir();
      const input = { partsDir: dir, outDir: out, canvasHeight: TALL, layout };
      await composeOk(input);
      expect(fs.existsSync(path.join(out, "preview-pose.png"))).toBe(true);

      fs.rmSync(path.join(dir, "forearm_pose.png"));
      const result = await composeOk(input);
      for (const file of [
        "forearm_pose_L.png",
        "forearm_pose_R.png",
        "preview-pose.png",
      ]) {
        expect(fs.existsSync(path.join(out, file)), file).toBe(false);
      }
      expect(result.previewPose).toBeUndefined();
      expect(result.skipped).toEqual([]);
    });
  });
});

describe("end to end", () => {
  it("composes, measures and rigs a 1100x3650 full body with arms", async () => {
    const parts = partsDir();
    await writeFullBodyParts(parts);
    const out = outDir();
    // The torso is 160x600 trimmed: at w 600 it is 2250 tall, and cy 1585
    // puts its top at row 460, under the face, and its feet at row 2710, with
    // 940 rows of margin under them.
    const composed = await composeOk({
      partsDir: parts,
      outDir: out,
      canvasHeight: TALL,
      layout: { body: { w: 600, cy: 1585 } },
    });
    expect(composed.layers).toHaveLength(23);

    const bad = composed.measure.warnings.filter(
      (w) => w.startsWith("arm_") || w.startsWith("body:"),
    );
    expect(bad).toEqual([]);

    const rigged = await autoRigFromLayers({
      layers: composed.layers.map((l) => ({ path: l.path })),
      outputPath: path.join(out, "full-body.iki"),
    });
    if (!rigged.ok) throw new Error(`rig failed: ${rigged.error}`);
    expect(rigged.canvas).toEqual({ width: CANVAS, height: TALL });

    const model = parseIkiModel(
      JSON.parse(fs.readFileSync(rigged.path, "utf8")),
    );
    const partIds = model.parts.map((p) => p.id);
    expect(partIds).toEqual(
      expect.arrayContaining(["elbow_L", "forearm_L", "elbow_R", "forearm_R"]),
    );
    for (const part of model.parts) {
      expect(part.texture, part.id).toBeDefined();
    }
    for (const texture of model.textures ?? []) {
      const meta = await sharp(
        Buffer.from(
          texture.source.slice("data:image/webp;base64,".length),
          "base64",
        ),
      ).metadata();
      expect(meta.width!).toBeLessThanOrEqual(4096);
      expect(meta.height!).toBeLessThanOrEqual(4096);
    }

    const box = composed.layers.find((l) => l.role === "body")!;
    const cornerY = box.top + SHOULDER_DROP * box.height;
    for (const [id, cornerX] of [
      ["armDeformer_R", box.left],
      ["armDeformer_L", box.left + box.width],
    ] as const) {
      const pivot = model.deformers!.find((d) => d.id === id)!.pivot;
      expect(Math.abs(pivot.x + CANVAS / 2 - cornerX), id).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(TALL / 2 - pivot.y - cornerY), id).toBeLessThanOrEqual(1);
    }
  }, 120_000);

  it("rigs a full body with pose forearms and its Wave", async () => {
    const parts = partsDir();
    await writeFullBodyParts(parts, { pose: true });
    const out = outDir();
    const composed = await composeOk({
      partsDir: parts,
      outDir: out,
      canvasHeight: TALL,
      layout: { body: { w: 600, cy: 1585 } },
    });
    expect(composed.layers).toHaveLength(25);
    expect(
      composed.measure.warnings.filter((w) => w.startsWith("forearm_pose_")),
    ).toEqual([]);

    const rigged = await autoRigFromLayers({
      layers: composed.layers.map((l) => ({ path: l.path })),
      outputPath: path.join(out, "full-body.iki"),
    });
    if (!rigged.ok) throw new Error(`rig failed: ${rigged.error}`);
    const model = parseIkiModel(
      JSON.parse(fs.readFileSync(rigged.path, "utf8")),
    );
    const partOf = (id: string) => model.parts.find((p) => p.id === id)!;
    for (const side of ["L", "R"]) {
      for (const id of [`forearm_pose_${side}`, `forearm_${side}`]) {
        expect(
          partOf(id).warps!.map((w) => w.parameter),
          id,
        ).toEqual([`ParamArmPose${side}`]);
      }
    }
    // To the custom gate, what a raise takes away is no cover; the upper arm is.
    for (const id of ["forearm_R", "forearm_pose_R"]) {
      expect(coversSteadily(partOf(id)), id).toBe(false);
    }
    expect(coversSteadily(partOf("arm_R"))).toBe(true);
    expect(model.parameters.map((p) => p.id)).toContain("ParamArmPoseR");
    expect(Object.keys(model.motions ?? {})).toContain("Wave");
    // The raise flattens both forearms by design: a closure, no finding.
    expect(
      rigged.folds.offenders.filter((t) => /forearm/.test(t.target.id)),
    ).toEqual([]);
    expect(formatFoldReport(rigged.folds, model.canvas).join("\n")).toContain(
      "forearm_pose_R 0 off ParamArmPoseR=1",
    );
  }, 120_000);
});

describe("drawnArms", () => {
  let out: string;
  let layers: { path: string }[];
  let boxes: Record<
    "arm_L" | "arm_R",
    { left: number; top: number; width: number; height: number }
  >;

  beforeAll(async () => {
    const parts = partsDir();
    await writeFullBodyParts(parts);
    out = outDir();
    const composed = await composeOk({
      partsDir: parts,
      outDir: out,
      canvasHeight: TALL,
      layout: { body: { w: 600, cy: 1585 } },
    });
    layers = composed.layers.map((l) => ({ path: l.path }));
    const boxOf = (role: "arm_L" | "arm_R") =>
      composed.layers.find((l) => l.role === role)!;
    boxes = { arm_L: boxOf("arm_L"), arm_R: boxOf("arm_R") };
  }, 120_000);

  /** The arm layer's top-centre pixel, inside its half-open bbox. */
  const shoulderOf = (role: "arm_L" | "arm_R"): [number, number] => {
    const b = boxes[role];
    return [b.left + Math.floor(b.width / 2), b.top + 2];
  };

  const rig = (name: string, drawnArms?: AutoRigInput["drawnArms"]) =>
    autoRigFromLayers({
      layers,
      outputPath: path.join(out, name),
      ...(drawnArms === undefined ? {} : { drawnArms }),
    });

  it("rigs each drawn arm as one textured part, and reports its shoulder and range", async () => {
    const shoulders = { L: shoulderOf("arm_L"), R: shoulderOf("arm_R") };
    const rigged = await rig("drawn.iki", {
      L: { shoulder: shoulders.L },
      R: { shoulder: shoulders.R },
    });
    if (!rigged.ok) throw new Error(`rig failed: ${rigged.error}`);
    const model = parseIkiModel(
      JSON.parse(fs.readFileSync(rigged.path, "utf8")),
    );
    const ids = model.parts.map((p) => p.id);
    for (const side of ["L", "R"]) {
      expect(
        ids.filter((id) => id.endsWith(`_${side}`) && /arm|elbow/.test(id)),
      ).toEqual([`arm_${side}`]);
      expect(
        model.parts.find((p) => p.id === `arm_${side}`)!.texture,
      ).toBeDefined();
    }
    expect(rigged.drawnArms).toEqual({
      L: { shoulder: shoulders.L, parameter: "ParamArmL", range: [-12, 12] },
      R: { shoulder: shoulders.R, parameter: "ParamArmR", range: [-12, 12] },
    });
  }, 120_000);

  it("rigs a side without an entry as the hanging arm", async () => {
    const rigged = await rig("one.iki", {
      L: { shoulder: shoulderOf("arm_L") },
    });
    if (!rigged.ok) throw new Error(`rig failed: ${rigged.error}`);
    const ids = parseIkiModel(
      JSON.parse(fs.readFileSync(rigged.path, "utf8")),
    ).parts.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining(["arm_L", "arm_R", "forearm_R"]),
    );
    expect(ids).not.toContain("forearm_L");
    expect(Object.keys(rigged.drawnArms!)).toEqual(["L"]);
  }, 120_000);

  it("refuses a shoulder off the canvas with a drawnArms.L.shoulder error and writes nothing", async () => {
    const outPath = path.join(out, "off.iki");
    const rigged = await autoRigFromLayers({
      layers,
      outputPath: outPath,
      drawnArms: { L: { shoulder: [-5, 10] } },
    });
    expect(rigged.ok).toBe(false);
    if (rigged.ok) return;
    expect(rigged.error).toMatch(/^drawnArms\.L\.shoulder/);
    expect(fs.existsSync(outPath)).toBe(false);
  }, 120_000);

  it("writes the same bytes with an empty drawnArms as without it, and reports none", async () => {
    const plain = await rig("plain.iki");
    const empty = await rig("empty.iki", {});
    if (!plain.ok || !empty.ok) throw new Error("rig failed");
    expect(plain.drawnArms).toBeUndefined();
    expect(empty.drawnArms).toEqual({});
    expect(
      fs.readFileSync(empty.path).equals(fs.readFileSync(plain.path)),
    ).toBe(true);
  }, 120_000);

  it("passes armsBehind on: the body hides the upper arm, and a drawn side is refused", async () => {
    const outPath = path.join(out, "behind.iki");
    const rigged = await autoRigFromLayers({
      layers,
      outputPath: outPath,
      armsBehind: ["L", "R"],
    });
    if (!rigged.ok) throw new Error(`rig failed: ${rigged.error}`);
    const { parts } = parseIkiModel(
      JSON.parse(fs.readFileSync(outPath, "utf8")),
    );
    expect(
      parts.filter((p) => p.occlusion?.by[0] === "body").map((p) => p.id),
    ).toEqual(["arm_L", "arm_R"]);

    const refusedPath = path.join(out, "behind-drawn.iki");
    const refused = await autoRigFromLayers({
      layers,
      outputPath: refusedPath,
      drawnArms: { L: { shoulder: shoulderOf("arm_L") } },
      armsBehind: ["L"],
    });
    expect(refused).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^armsBehind\[0\]/),
    });
    expect(fs.existsSync(refusedPath)).toBe(false);
  }, 120_000);

  it("hangs a custom part on the body, and its gate passes", async () => {
    const { width, height } = await sharp(layers[0].path).metadata();
    const box = { left: Math.round(width / 2) - 40, width: 80, height: 40 };
    const top = shoulderOf("arm_L")[1] + 40;
    const png = path.join(out, "bow.png");
    await sharp({
      create: { width, height, channels: 4, background: "#0000" },
    })
      .composite([
        {
          input: await sharp({
            create: { ...box, channels: 4, background: "#c02040" },
          })
            .png()
            .toBuffer(),
          left: box.left,
          top,
        },
      ])
      .png()
      .toFile(png);
    const outPath = path.join(out, "bow.iki");
    const rigged = await autoRigFromLayers({
      layers,
      outputPath: outPath,
      customParts: [
        {
          id: "bow",
          path: png,
          anchor: "body",
          tie: [box.left + 40, top + 10],
          after: "body",
          deformer: "bodyWarp",
        },
      ],
    });
    if (!rigged.ok) throw new Error(`rig failed: ${rigged.error}`);
    expect(rigged.customParts!.gate).toMatchObject({ ok: true, failed: [] });
    const { parts } = parseIkiModel(
      JSON.parse(fs.readFileSync(outPath, "utf8")),
    );
    expect(parts.find((p) => p.id === "bow")!.deformer).toBe("bodyWarp");
  }, 120_000);

  it("prints the DRAWNARMS line right after the RIGPLAN line, and none without the input", async () => {
    const server = createIkiMcpServer();
    const client = new Client({ name: "t", version: "0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const textOf = async (
      name: string,
      drawnArms?: AutoRigInput["drawnArms"],
    ) => {
      const result = await client.callTool({
        name: "auto_rig_from_layers",
        arguments: {
          layers,
          outputPath: path.join(out, name),
          ...(drawnArms === undefined ? {} : { drawnArms }),
        },
      });
      expect(result.isError).toBeFalsy();
      return (result.content as { type: string; text: string }[])[0].text.split(
        "\n",
      );
    };
    const [l, r] = [shoulderOf("arm_L"), shoulderOf("arm_R")];
    const [first, plan, drawn] = await textOf("line.iki", {
      L: { shoulder: l },
      R: { shoulder: r },
    });
    expect(first).toBe(path.join(out, "line.iki"));
    expect(plan).toMatch(/^RIGPLAN: /);
    expect(drawn).toBe(
      `DRAWNARMS: L shoulder ${l[0]},${l[1]} turns on ParamArmL over -12..12, R shoulder ${r[0]},${r[1]} turns on ParamArmR over -12..12`,
    );
    const without = await textOf("none.iki");
    await client.close();
    expect(without.filter((line) => line.startsWith("DRAWNARMS"))).toEqual([]);
  }, 120_000);
});
