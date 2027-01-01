/**
 * The full-body path on script-drawn parts, past the composer
 * (full-body.test.ts): what the measure and the rig make of it, and arms drawn
 * as layers of their own.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { SHOULDER_DROP } from "../src/compose-arms";
import { coversSteadily } from "../src/custom-gate";
import { formatFoldReport } from "../src/fold-report";
import { CANVAS } from "../src/compose";
import { parseIkiModel } from "@ikijs/format";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createIkiMcpServer } from "../src/server";
import { autoRigFromLayers, type AutoRigInput } from "../src/tools";
import {
  composeOk,
  outDir,
  partsDir,
  removeFullBodyDirs,
  TALL,
} from "./helpers/full-body";
import { writeFullBodyParts } from "./helpers/parts";

afterAll(removeFullBodyDirs);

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
