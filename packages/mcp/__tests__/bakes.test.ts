/**
 * `auto_rig_from_layers`'s `bakes` on script-drawn layers, a bust and a full
 * body: the `BAKE` lines the engine's landing gives, the refusals, and that a
 * rig without `bakes` is untouched.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { BakeReport, RigBakes } from "@ikijs/editor";
import { loadIkiModel, type IkiModel } from "@ikijs/format";
import { IkiMotion, landParts } from "@ikijs/engine";
import { checkBakes } from "../src/bake-report";
import { composeLayersFromParts } from "../src/compose";
import { decodePng } from "../src/node-images";
import { landLocated, locatePoints, restMesh, toCanvas } from "../src/probe";
import {
  autoRigFromLayers,
  writeLayerRig,
  type AutoRigCustomPartInput,
  type AutoRigResult,
} from "../src/tools";
import { writeFullBodyParts } from "./helpers/parts";

/** Set by a test to make the generator's echo of what it asked for wrong. */
let doctor = false;
vi.mock("@ikijs/editor", async (importOriginal) => {
  const real = await importOriginal<typeof import("@ikijs/editor")>();
  return {
    ...real,
    generateIkiFromLayerSet: (
      ...[layers, canvas, options]: Parameters<
        typeof real.generateIkiFromLayerSet
      >
    ) =>
      real.generateIkiFromLayerSet(
        layers,
        canvas,
        options?.onBakesApplied === undefined
          ? options
          : {
              ...options,
              onBakesApplied: (reports: BakeReport[]) =>
                options.onBakesApplied!(
                  doctor
                    ? reports.map((r) => ({
                        ...r,
                        wanted: r.wanted.map((w) =>
                          w.map((v, i) => (i === 6 ? v + 0.5 : v)),
                        ),
                      }))
                    : reports,
                ),
            },
      ),
  };
});

type Ok = Extract<AutoRigResult, { ok: true }>;
type Rect = { x: number; y: number; w: number; h: number };

const createdDirs: string[] = [];
/** Output must resolve UNDER cwd; node_modules is gitignored. */
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-bakes-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

async function writeLayer(
  dir: string,
  name: string,
  rect: Rect,
  size: { width: number; height: number },
  color = { r: 200, g: 120, b: 60 },
): Promise<string> {
  const filePath = path.join(dir, name);
  const overlay = await sharp({
    create: {
      width: rect.w,
      height: rect.h,
      channels: 4,
      background: { ...color, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  await sharp({
    create: {
      ...size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: overlay, left: rect.x, top: rect.y }])
    .png()
    .toFile(filePath);
  return filePath;
}

/** The bust's role set: the face, eyes, mouth, nose and bangs. */
async function writeBustRoles(dir: string): Promise<{ path: string }[]> {
  const files = [
    ["face.png", { x: 20, y: 20, w: 60, h: 60 }],
    ["eye_L.png", { x: 30, y: 35, w: 12, h: 8 }],
    ["eye_R.png", { x: 58, y: 35, w: 12, h: 8 }],
    ["mouth.png", { x: 42, y: 60, w: 16, h: 8 }],
    ["nose.png", { x: 46, y: 44, w: 8, h: 8 }],
    ["hair_front.png", { x: 10, y: 25, w: 80, h: 31 }],
  ] as const;
  return Promise.all(
    files.map(async ([name, rect]) => ({
      path: await writeLayer(dir, name, rect, { width: 100, height: 100 }),
    })),
  );
}

interface Fixture {
  dir: string;
  layers: { path: string }[];
  tail: AutoRigCustomPartInput;
  /** The tail's rest box, canvas px. */
  box: Rect;
}

/** A tail hanging from the middle of the face, tied inside both boxes. */
async function fixtureOf(
  dir: string,
  layers: { path: string }[],
): Promise<Fixture> {
  const face = await decodePng(
    layers.find((l) => l.path.endsWith("face.png"))!.path,
  );
  const size = { width: face.width, height: face.height };
  const w = Math.round(face.width * 0.2);
  const h = Math.round(face.width * 0.45);
  const box = {
    x: Math.round(face.width * 0.5 - w / 2),
    y: Math.round(face.width * 0.3),
    w,
    h,
  };
  return {
    dir,
    layers,
    box,
    tail: {
      id: "tail",
      path: await writeLayer(dir, "tail.png", box, size, {
        r: 40,
        g: 90,
        b: 200,
      }),
      anchor: "face",
      tie: [box.x + box.w / 2, box.y + 5],
      after: "hair_front",
    },
  };
}

/** A smooth lattice over `box` that is `by` px at the centre. */
function lattice(
  cols: number,
  rows: number,
  by: [number, number],
): [number, number][] {
  const out: [number, number][] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const k = (r / rows) * 0.7 + (c / cols) * 0.3;
      out.push([by[0] * k, by[1] * (1 - k / 2)]);
    }
  }
  return out;
}

/** Targets on two parameters, the second with two stops and a mirror. */
function bakesFor(box: Rect): RigBakes {
  const s = box.w / 5;
  return {
    targets: [
      {
        id: "turn",
        param: "ParamAngleX",
        parts: ["tail"],
        grid: { cols: 2, rows: 3 },
        stops: {
          "-30": lattice(2, 3, [-1.5 * s, 0.5 * s]),
          "30": lattice(2, 3, [2 * s, -0.5 * s]),
        },
      },
      {
        id: "roll",
        param: "ParamAngleZ",
        parts: ["tail"],
        grid: { cols: 1, rows: 2 },
        stops: { "30": lattice(1, 2, [s, 2 * s]) },
        mirror: true,
      },
    ],
  };
}

async function rig(f: Fixture, name: string, extra: object): Promise<Ok> {
  const r = await autoRigFromLayers({
    layers: f.layers,
    outputPath: path.join(f.dir, name),
    customParts: [f.tail],
    ...extra,
  });
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r;
}

const readModel = (dir: string, name: string): IkiModel =>
  loadIkiModel(fs.readFileSync(path.join(dir, name), "utf8"));

it("drops empty mesh cells but keeps a transparent tie, faint paint and their baked motion", async () => {
  const dir = tmpDir();
  const f = await fixtureOf(dir, await writeBustRoles(dir));
  // Two opaque corners set the box. A third corner has a single pixel
  // below every segmentation threshold. The tie is in the empty middle.
  const rgba = Buffer.alloc(100 * 100 * 4);
  rgba[4 * (100 * 2 + 2) + 3] = 255;
  rgba[4 * (100 * 97 + 97) + 3] = 255;
  rgba[4 * (100 * 97 + 2) + 3] = 1;
  await sharp(rgba, { raw: { width: 100, height: 100, channels: 4 } })
    .png()
    .toFile(f.tail.path);
  const bakes = bakesFor(f.box);
  const full = await writeLayerRig(
    {
      layers: f.layers,
      customParts: [f.tail],
      bakes,
      outputPath: path.join(dir, "dense.iki"),
    },
    "editable",
  );
  if (!full.ok) throw new Error(full.error);
  const compact = await rig(f, "compact.iki", { bakes });
  const dense = readModel(dir, "dense.iki");
  const saved = readModel(dir, "compact.iki");
  const tail = (m: IkiModel) => m.parts.find((p) => p.id === "tail")!.mesh!;
  const before = tail(dense);
  const after = tail(saved);
  expect(after.vertices.length).toBeLessThan(before.vertices.length);
  // UVs may serialize with fewer digits. The player must receive exactly
  // the same pair of floats for each surviving vertex.
  for (let i = 0; i < after.vertices.length; i += 2) {
    const j = before.vertices.findIndex(
      (x, k) =>
        k % 2 === 0 &&
        x === after.vertices[i] &&
        before.vertices[k + 1] === after.vertices[i + 1],
    );
    expect(new Float32Array(after.uvs.slice(i, i + 2))).toEqual(
      new Float32Array(before.uvs.slice(j, j + 2)),
    );
  }
  for (const b of compact.bakes!) {
    expect(b.vertices).toBe(after.vertices.length / 2);
    expect(b.errorPx).toBeLessThan(0.1);
  }
  const pose = { ParamAngleX: 17, ParamAngleY: 25, ParamAngleZ: -19 };
  const positions = (m: IkiModel) => {
    const points = locatePoints(restMesh(m, new Map(), "tail"), [
      f.tail.tie,
      [2.5, 2.5],
      [97.5, 97.5],
      [2.5, 97.5],
    ]);
    const posed = toCanvas(m, landParts(m, pose, ["tail"]).get("tail")!);
    return points.map((at) => landLocated(posed, at));
  };
  expect(positions(saved)).not.toContain(null);
  expect(positions(saved)).toEqual(positions(dense));

  // Bakes are measured on the rig without them, and a lattice has points
  // in the gaps of a drawing too: that rig keeps its empty cells.
  await rig(f, "bare.iki", {});
  const inGap = (name: string) =>
    locatePoints(restMesh(readModel(dir, name), new Map(), "tail"), [
      [80, 20],
    ])[0];
  expect(inGap("compact.iki")).toBeNull();
  expect(inGap("bare.iki")).not.toBeNull();
});

/** The largest `BAKE` error a test read, for the report. */
let largest = 0;

describe.each([
  [
    "a bust",
    async () => {
      const dir = tmpDir();
      return fixtureOf(dir, await writeBustRoles(dir));
    },
  ],
  [
    "a full body",
    async () => {
      const parts = fs.mkdtempSync(path.join(os.tmpdir(), "iki-bakes-parts-"));
      createdDirs.push(parts);
      await writeFullBodyParts(parts);
      const dir = tmpDir();
      const composed = await composeLayersFromParts({
        partsDir: parts,
        outDir: dir,
        canvasHeight: 3650,
        layout: { body: { w: 600, cy: 1585 } },
      });
      if (!composed.ok) throw new Error(composed.error);
      return fixtureOf(
        dir,
        composed.layers.map((l) => ({ path: l.path })),
      );
    },
  ],
])("bakes on %s", (_name, make) => {
  let f: Fixture;
  let bakes: RigBakes;
  let bare: Ok;
  let baked: Ok;

  beforeAll(async () => {
    f = await make();
    bakes = bakesFor(f.box);
    bare = await rig(f, "bare.iki", {});
    baked = await rig(f, "baked.iki", { bakes });
  }, 120_000);

  it("reads one BAKE line per part and parameter, each under 0.1 px", () => {
    const checks = baked.bakes!;
    expect(checks.map((b) => [b.part, b.param, b.stops])).toEqual([
      ["tail", "ParamAngleX", [-30, 30]],
      ["tail", "ParamAngleZ", [-30, 30]],
    ]);
    for (const b of checks) {
      expect(b.vertices).toBeGreaterThan(4);
      expect(b.errorPx).toBeLessThan(0.1);
      largest = Math.max(largest, b.errorPx);
    }
  });

  it("moves the tail as the bake asked, through the engine", () => {
    const model = readModel(f.dir, "baked.iki");
    const rest = landParts(model, {}, ["tail"]).get("tail")!;
    const posed = landParts(model, { ParamAngleX: 30 }, ["tail"]).get("tail")!;
    const unbaked = landParts(
      readModel(f.dir, "bare.iki"),
      { ParamAngleX: 30 },
      ["tail"],
    ).get("tail")!;
    // The bake's total (stop) differs from the head's own carry alone.
    let moved = 0;
    for (let i = 0; i < rest.length; i++) {
      moved = Math.max(moved, Math.abs(posed[i] - unbaked[i]));
    }
    expect(moved).toBeGreaterThan(0.5);
  });

  it("updates the custom part’s warps and diagonal tip and changes nothing else", async () => {
    const bareModel = readModel(f.dir, "bare.iki");
    expect(bareModel.parts.find((p) => p.id === "tail")!.warps).toBeUndefined();
    expect(bare.bakes).toBeUndefined();
    expect(bare.customParts).not.toHaveProperty("bakes");

    // The bare rig is written whole. Read the baked one before its export
    // drops the empty cells.
    const whole = await writeLayerRig(
      {
        layers: f.layers,
        customParts: [f.tail],
        bakes,
        outputPath: path.join(f.dir, "baked-whole.iki"),
      },
      "editable",
    );
    if (!whole.ok) throw new Error(whole.error);
    const model = readModel(f.dir, "baked-whole.iki");
    const bareTip = bareModel.parts.find((p) => p.id === "tail")!.warp2d;
    expect(model.parts.find((p) => p.id === "tail")!.warp2d).not.toEqual(
      bareTip,
    );
    const stripped: IkiModel = {
      ...model,
      parts: model.parts.map((p) =>
        p.id === "tail" ? { ...p, warps: undefined, warp2d: bareTip } : p,
      ),
    };
    expect(JSON.parse(JSON.stringify(stripped))).toEqual(
      JSON.parse(JSON.stringify(bareModel)),
    );
  });
});

const LIFT = { id: "ParamLift", name: "Lift", min: -1, max: 1, default: 0 };
/** One displacement for every control point. */
const flat = (dx: number, dy: number): [number, number][] => [
  [dx, dy],
  [dx, dy],
  [dx, dy],
  [dx, dy],
];
const roleTarget = (part: string, dx: number, dy = 0) => ({
  param: "ParamLift",
  parts: [part],
  grid: { cols: 1, rows: 1 },
  stops: { "1": flat(dx, dy) },
});

describe("bakes on a declared parameter", () => {
  let bust: Fixture;
  let full: Fixture;
  beforeAll(async () => {
    const dir = tmpDir();
    bust = await fixtureOf(dir, await writeBustRoles(dir));
    const parts = fs.mkdtempSync(path.join(os.tmpdir(), "iki-bakes-parts-"));
    createdDirs.push(parts);
    await writeFullBodyParts(parts);
    const fdir = tmpDir();
    const composed = await composeLayersFromParts({
      partsDir: parts,
      outDir: fdir,
      canvasHeight: 3650,
      layout: { body: { w: 600, cy: 1585 } },
    });
    if (!composed.ok) throw new Error(composed.error);
    full = await fixtureOf(
      fdir,
      composed.layers.map((l) => ({ path: l.path })),
    );
  }, 120_000);

  const go = (f: Fixture, name: string, extra: object) =>
    autoRigFromLayers({
      layers: f.layers,
      outputPath: path.join(f.dir, name),
      ...extra,
    });

  it("moves hair_front with no customParts, and reports the checks at the top level", async () => {
    const r = await go(bust, "hair.iki", {
      extraParameters: [LIFT],
      bakes: { targets: [roleTarget("hair_front", 3, -2)] },
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.bakes!.map((b) => [b.part, b.param, b.stops])).toEqual([
      ["hair_front", "ParamLift", [1]],
    ]);
    expect(r.bakes![0].errorPx).toBeLessThan(0.1);
    expect(r).not.toHaveProperty("customParts");
    expect(
      readModel(bust.dir, "hair.iki").parameters.find(
        (p) => p.id === "ParamLift",
      ),
    ).toEqual({ id: "ParamLift", name: "Lift", min: -1, max: 1, default: 0 });
  });

  it("moves the body on a full body, and refuses a stop past the lattice with no file", async () => {
    const r = await go(full, "body.iki", {
      extraParameters: [LIFT],
      bakes: { targets: [roleTarget("body", 2)] },
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.bakes!.map((b) => b.part)).toEqual(["body"]);
    expect(r.bakes![0].errorPx).toBeLessThan(0.1);

    const out = path.join(full.dir, "body-past.iki");
    const past = await go(full, "body-past.iki", {
      extraParameters: [LIFT],
      bakes: { targets: [roleTarget("body", 80)] },
    });
    expect(past.ok).toBe(false);
    if (!past.ok) expect(past.error).toMatch(/^bakes\.targets\[0\]/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it("declares a parameter with no bakes at all, and returns no bakes", async () => {
    const r = await go(bust, "declared.iki", { extraParameters: [LIFT] });
    if (!r.ok) throw new Error(r.error);
    expect(r.bakes).toBeUndefined();
    expect(
      readModel(bust.dir, "declared.iki").parameters.map((p) => p.id),
    ).toContain("ParamLift");
  });

  it("refuses an extraParameters the rig refuses, as ok: false at extraParameters[0], with no file", async () => {
    const out = path.join(bust.dir, "bad-extra.iki");
    const r = await go(bust, "bad-extra.iki", {
      extraParameters: [{ ...LIFT, id: "ParamAngleX" }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^extraParameters\[0\]/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it("lands the same channel again after a rigPlan retune", async () => {
    const input = {
      extraParameters: [LIFT],
      bakes: { targets: [roleTarget("hair_front", 3, -2)] },
    };
    const a = await go(bust, "plan-a.iki", input);
    const b = await go(bust, "plan-b.iki", {
      ...input,
      rigPlan: { turn: { amount: 0.8 } },
    });
    if (!a.ok || !b.ok) throw new Error("expected ok");
    expect(b.bakes!.map((c) => [c.part, c.param, c.stops])).toEqual(
      a.bakes!.map((c) => [c.part, c.param, c.stops]),
    );
    expect(b.bakes![0].errorPx).toBeLessThan(0.1);
  });

  it("lists every entry at the top level beside custom parts, and customParts is { parts, gate }", async () => {
    const r = await go(bust, "both.iki", {
      customParts: [bust.tail],
      extraParameters: [LIFT],
      bakes: {
        targets: [
          ...bakesFor(bust.box).targets,
          roleTarget("hair_front", 3, -2),
        ],
      },
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.bakes!.map((b) => [b.part, b.param])).toEqual([
      ["tail", "ParamAngleX"],
      ["tail", "ParamAngleZ"],
      ["hair_front", "ParamLift"],
    ]);
    expect(Object.keys(r.customParts!).sort()).toEqual(["gate", "parts"]);
  });

  describe("a spring of extraPhysics", () => {
    const LAG = {
      id: "liftLag",
      inputs: [{ parameter: "ParamAngleX", weight: 1, mode: "lag" }],
      output: { parameter: "ParamLift", scale: 1 },
      mass: 1,
      stiffness: 34,
      damping: 3.6,
    };
    // Both sides keyed: the trail (side -1) needs a stop of its own.
    const baked = {
      targets: [{ ...roleTarget("hair_front", 3), mirror: true }],
    };
    const lagTarget = (r: AutoRigResult & { ok: true }) =>
      r.physics.targets.find((t) => t.rig.id === "liftLag");

    it("is ok when its parameter moves hair_front: the target is last, and the rig's own are as without it", async () => {
      const r = await go(bust, "spring.iki", {
        extraParameters: [LIFT],
        extraPhysics: [LAG],
        bakes: baked,
      });
      if (!r.ok) throw new Error(r.error);
      const base = await go(bust, "spring-base.iki", {
        extraParameters: [LIFT],
        bakes: baked,
      });
      if (!base.ok) throw new Error(base.error);
      const last = r.physics.targets[r.physics.targets.length - 1];
      expect(last.rig).toEqual({ kind: "spring", id: "liftLag" });
      expect(last.input).toEqual(["ParamAngleX"]);
      expect(last.kind).toBe("ok");
      expect(last.drives.map((d) => d.id)).toEqual(["hair_front"]);
      expect(Math.abs(last.step.peak + 1)).toBeLessThan(0.05);
      expect(Math.abs(last.step.final)).toBeLessThan(0.01);
      expect(last.step.displacementPx).toBeGreaterThan(2.5);
      expect(last.step.displacementPx).toBeLessThan(3.1);
      expect(r.physics.targets.slice(0, -1)).toEqual(base.physics.targets);
      expect(r.physics.targets).toHaveLength(base.physics.targets.length + 1);
      const phys = readModel(bust.dir, "spring.iki").physics!;
      expect(phys[phys.length - 1]).toEqual(LAG);
    });

    it("with no bake is ok with the file written, and reads frozen: drives nothing", async () => {
      const r = await go(bust, "spring-frozen.iki", {
        extraParameters: [LIFT],
        extraPhysics: [LAG],
      });
      if (!r.ok) throw new Error(r.error);
      expect(fs.existsSync(path.join(bust.dir, "spring-frozen.iki"))).toBe(
        true,
      );
      const t = lagTarget(r)!;
      expect(t.kind).toBe("frozen");
      expect(t.why).toMatch(/drives nothing/);
    });

    it("a slow spring with a large scale is ok with the file written, and reads unstable: pinned", async () => {
      const r = await go(bust, "spring-pinned.iki", {
        extraParameters: [LIFT],
        extraPhysics: [
          {
            ...LAG,
            stiffness: 1,
            damping: 2,
            output: { parameter: "ParamLift", scale: 50 },
          },
        ],
        bakes: baked,
      });
      if (!r.ok) throw new Error(r.error);
      expect(fs.existsSync(path.join(bust.dir, "spring-pinned.iki"))).toBe(
        true,
      );
      const t = lagTarget(r)!;
      expect(t.kind).toBe("unstable");
      expect(t.why).toMatch(/^pinned at/);
    });

    it("refuses an output on a rig parameter and constants the step cannot hold, with no file", async () => {
      const out = path.join(bust.dir, "spring-refused.iki");
      const onRig = await go(bust, "spring-refused.iki", {
        extraParameters: [LIFT],
        extraPhysics: [
          { ...LAG, output: { parameter: "ParamAngleX", scale: 1 } },
        ],
      });
      expect(onRig.ok).toBe(false);
      if (!onRig.ok) {
        expect(onRig.error).toMatch(/^extraPhysics\[0\]\.output\.parameter/);
      }
      const heavy = await go(bust, "spring-refused.iki", {
        extraParameters: [LIFT],
        extraPhysics: [{ ...LAG, mass: 0.01 }],
      });
      expect(heavy.ok).toBe(false);
      if (!heavy.ok) {
        expect(heavy.error).toMatch(
          /^extraPhysics\[0\]: spring step map radius/,
        );
      }
      expect(fs.existsSync(out)).toBe(false);
    });

    it("on the real IkiMotion: still at rest under no input, swings against a held step, and a host's write is overwritten", async () => {
      const r = await go(bust, "spring-drive.iki", {
        extraParameters: [LIFT],
        extraPhysics: [LAG],
        bakes: baked,
      });
      if (!r.ok) throw new Error(r.error);
      const model = readModel(bust.dir, "spring-drive.iki");
      // Keep IkiMotion's own writes to the one input out of the store, so
      // the idle's seed never enters the reading.
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const values = new Map(model.parameters.map((p) => [p.id, p.default]));
      const motion = new IkiMotion(
        model,
        (id) => values.get(id) ?? 0,
        (id, v) => {
          if (id === "ParamAngleX") return;
          values.set(id, v);
        },
      );
      const FRAME_MS = 1000 / 60;
      let now = 0;
      const step = () => {
        motion.update(now);
        now += FRAME_MS;
        return values.get("ParamLift")!;
      };
      values.set("ParamAngleX", 0);
      for (let i = 0; i < 30; i++) expect(step()).toBe(0);

      values.set("ParamAngleX", 30);
      const seen: number[] = [];
      for (let i = 0; i < 3; i++) seen.push(step());
      expect(Math.min(...seen)).toBeLessThan(-0.9);
      for (let i = 3; i < 150; i++) step();
      for (let i = 150; i < 300; i++) {
        expect(Math.abs(step())).toBeLessThan(0.02);
      }

      values.set("ParamLift", 0.8);
      expect(step()).not.toBe(0.8);
      expect(Math.abs(values.get("ParamLift")!)).toBeLessThan(0.02);
      vi.restoreAllMocks();
    });
  });
});

describe("refusals write nothing", () => {
  let f: Fixture;
  beforeAll(async () => {
    const dir = tmpDir();
    f = await fixtureOf(dir, await writeBustRoles(dir));
  });

  it("a BakeError is ok: false with its bakes path", async () => {
    const out = path.join(f.dir, "refused.iki");
    const r = await autoRigFromLayers({
      layers: f.layers,
      outputPath: out,
      customParts: [f.tail],
      bakes: {
        targets: [{ ...bakesFor(f.box).targets[0], param: "ParamNope" }],
      },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(
        /^bakes\.targets\[0\]\.param must be a parameter the model declares/,
      );
    }
    expect(fs.existsSync(out)).toBe(false);
  });

  it("bakes without customParts is refused by name", async () => {
    const out = path.join(f.dir, "no-custom.iki");
    const r = await autoRigFromLayers({
      layers: f.layers,
      outputPath: out,
      bakes: bakesFor(f.box),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^bakes needs customParts/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it("a doctored wanted displacement is a BAKE ERROR and no file", async () => {
    const out = path.join(f.dir, "doctored.iki");
    doctor = true;
    try {
      const r = await autoRigFromLayers({
        layers: f.layers,
        outputPath: out,
        customParts: [f.tail],
        bakes: bakesFor(f.box),
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toMatch(
          /^BAKE ERROR tail ParamAngleX=-30: vertex 3 lands 0\.5\d* px from the displacement the bake asked for/,
        );
      }
      expect(fs.existsSync(out)).toBe(false);
    } finally {
      doctor = false;
    }
  });
});

describe("checkBakes", () => {
  let model: IkiModel;
  beforeAll(async () => {
    const dir = tmpDir();
    const f = await fixtureOf(dir, await writeBustRoles(dir));
    await rig(f, "baked.iki", { bakes: bakesFor(f.box) });
    model = readModel(dir, "baked.iki");
  });

  /** The report asking for exactly what `m` lands at ParamAngleX 30. */
  function landedReport(m: IkiModel): BakeReport {
    const rest = landParts(m, {}, ["tail"]).get("tail")!;
    const posed = landParts(m, { ParamAngleX: 30 }, ["tail"]).get("tail")!;
    const wanted: number[] = [];
    for (let i = 0; i < rest.length; i += 2) {
      wanted.push(posed[i] - rest[i], -(posed[i + 1] - rest[i + 1]));
    }
    return {
      part: "tail",
      param: "ParamAngleX",
      stops: [30],
      vertexCount: rest.length / 2,
      wanted: [wanted],
      ends: [],
    };
  }

  it("passes what the engine lands and refuses a gap over 0.1 px", () => {
    const report = (extra: number): BakeReport => {
      const r = landedReport(model);
      return {
        ...r,
        wanted: [r.wanted[0].map((v, i) => (i === 0 ? v + extra : v))],
      };
    };
    expect(checkBakes(model, [report(0.05)])[0].errorPx).toBeCloseTo(0.05, 3);
    expect(() => checkBakes(model, [report(0.11)])).toThrow(
      /^BAKE ERROR tail ParamAngleX=30: vertex 0 lands 0\.11\d* px.*report this as a bug in the packages$/,
    );
  });

  it("lands a range end through the engine too and refuses a gap there", () => {
    const r = landedReport(model);
    const end = (extra: number): BakeReport => ({
      ...r,
      stops: [],
      wanted: [],
      ends: [
        {
          value: 30,
          wanted: r.wanted[0].map((v, i) => (i === 0 ? v + extra : v)),
        },
      ],
    });
    expect(checkBakes(model, [end(0.05)])[0].errorPx).toBeCloseTo(0.05, 3);
    expect(() => checkBakes(model, [end(0.11)])).toThrow(
      /^BAKE ERROR tail ParamAngleX=30: vertex 0 lands 0\.11\d* px/,
    );
  });

  it("refuses a part the bake moves at rest, though every stop carries the same shift", () => {
    const shifted = structuredClone(model);
    for (const warp of shifted.parts.find((p) => p.id === "tail")!.warps!) {
      for (const kf of warp.keyforms) {
        for (let i = 0; i < kf.offsets.length; i += 2) kf.offsets[i] += 0.05;
      }
    }
    // The report asks for what the shifted model lands, so every stop passes.
    expect(() => checkBakes(shifted, [landedReport(shifted)])).toThrow(
      /^BAKE ERROR tail at rest: the part moved [\d.]+ px, where the bake must leave it.*report this as a bug in the packages$/,
    );
  });
});

afterAll(() => {
  // Read in the run's output: the report quotes it.
  console.log(`largest BAKE error read: ${largest.toFixed(4)} px`);
});
