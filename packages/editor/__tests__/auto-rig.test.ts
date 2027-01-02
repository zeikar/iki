import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  StandardParameter as P,
  parseIkiModel,
  type IkiModel,
  type IkiWarp,
} from "@ikijs/format";
import {
  generateIkiFromLayerSet,
  parseLayerRoles,
  partIdsOfRole,
  type LayerInput,
} from "@ikijs/editor";
import { hairHang, lashShape } from "../src/auto-rig/drivers";
import { boxOfLayer } from "../src/auto-rig/layout";
import { AMPLITUDE, ROLL_DEG } from "../src/auto-rig/profile";
import { ROLE_TABLE } from "../src/auto-rig/roles";
import { CANVAS, character } from "./helpers/character";
import {
  landVertices,
  landedXAt,
  landedCentroidX,
  parallaxPlan,
  parallaxRig,
  rig,
  signedAreas,
  HH,
  withEars,
} from "./helpers/head-rig";
import * as oracle from "./helpers/render-oracle";

const hero = rig();
describe("parseLayerRoles", () => {
  const base = ["face.png", "eye_L.png", "eye_R.png", "mouth.png"];

  it("names each layer's role by its file name, with or without an extension", () => {
    expect(
      parseLayerRoles(["face.png", "eye_L.PNG", "eye_R", "mouth.png"]),
    ).toEqual([
      { role: "face", fileName: "face.png" },
      { role: "eye_L", fileName: "eye_L.PNG" },
      { role: "eye_R", fileName: "eye_R" },
      { role: "mouth", fileName: "mouth.png" },
    ]);
  });

  it("normalises case and separators: Eye-L.png is eye_L, Brow_R.png brow_R", () => {
    const roles = parseLayerRoles([
      "Face.png",
      "Eye-L.png",
      "EYE R.png",
      "mouth.png",
      "Brow_R.png",
      "Hair-Front.png",
    ]).map((p) => p.role);
    expect(roles).toEqual([
      "face",
      "eye_L",
      "eye_R",
      "mouth",
      "brow_R",
      "hair_front",
    ]);
  });

  for (const [fileName, role] of [
    ["eyebrow_L.png", "brow_L"],
    ["eyebrow_R.png", "brow_R"],
    ["eye_white_L.png", "eye_L"],
    ["eye_white_R.png", "eye_R"],
  ]) {
    it(`reads the alias ${fileName} as ${role}`, () => {
      const files = [...base.filter((f) => f !== `${role}.png`), fileName];
      expect(
        parseLayerRoles(files).find((p) => p.fileName === fileName)?.role,
      ).toBe(role);
    });
  }

  it("refuses an unknown role, a role named twice, and a missing required role", () => {
    expect(() => parseLayerRoles([...base, "banana.png"])).toThrow(/banana/);
    expect(() => parseLayerRoles([...base, "Face.png"])).toThrow(/twice/);
    expect(() => parseLayerRoles(base.slice(1))).toThrow(/face/);
    expect(() => parseLayerRoles(base.slice(0, 3))).toThrow(
      /missing required role mouth \(or the lip set/,
    );
  });

  it("reads the side locks, and refuses one without the front hair, in the role parse and in the generator", () => {
    expect(
      parseLayerRoles([
        ...base,
        "hair_front.png",
        "hair_side_L.png",
        "Hair-Side-R.png",
      ]).map((p) => p.role),
    ).toEqual([
      ...base.map((f) => f.slice(0, -4)),
      "hair_front",
      "hair_side_L",
      "hair_side_R",
    ]);
    expect(() => parseLayerRoles([...base, "hair_side_R.png"])).toThrow(
      /hair_side_R needs a hair_front layer/,
    );
    // The bust's front hair relabelled as a lock: a lock and no front hair.
    const { layers, options } = character();
    expect(() =>
      generateIkiFromLayerSet(
        layers.map((l) =>
          l.role === "hair_front" ? { ...l, role: "hair_side_R" } : l,
        ),
        CANVAS,
        options,
      ),
    ).toThrow(/hair_side_R needs a hair_front layer/);
  });
});

describe("generateIkiFromLayerSet: the model", () => {
  const { model } = hero;

  it("is a valid .iki whose parts are the roles, back to front", () => {
    expect(() => parseIkiModel(model)).not.toThrow();
    expect(model.parts.map((p) => p.id)).toEqual([
      "hair_back",
      "body",
      "face",
      "nose",
      "mouth",
      "mouth_open",
      "eye_L",
      "eye_R",
      "iris_L",
      "iris_R",
      "lash_L",
      "lash_closed_L",
      "lash_smile_L",
      "lash_R",
      "lash_closed_R",
      "lash_smile_R",
      "brow_L",
      "brow_R",
      "hair_front",
    ]);
    model.parts.forEach((p, i) => expect(p.order).toBe(i));
    expect(model.parts.find((p) => p.id === "iris_L")!.clip).toEqual({
      masks: ["eye_L"],
    });
  });

  it("names the parts each role layer becomes: one per role but an arm's two, and refuses an unknown role", () => {
    const roles = new Set(character().layers.map((l) => l.role));
    expect(model.parts.map((p) => p.id)).toEqual(
      ROLE_TABLE.filter((r) => roles.has(r.role)).flatMap((r) =>
        partIdsOfRole(r.role),
      ),
    );
    expect(partIdsOfRole("face")).toEqual(["face"]);
    expect(partIdsOfRole("arm_L")).toEqual(["elbow_L", "forearm_L", "arm_L"]);
    expect(() => partIdsOfRole("nope")).toThrow(/unknown role "nope"/);
  });

  it("rests exactly on the art", () => {
    const { layers } = character();
    // The open mouth rests invisible, shut along its top lip.
    for (const l of layers.filter((l) => l.role !== "mouth_open")) {
      const v = landVertices(model, l.role);
      const x0 = l.bbox.x - 500;
      const x1 = x0 + l.bbox.w;
      const y1 = 500 - l.bbox.y;
      const y0 = y1 - l.bbox.h;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < v.length; i += 2) {
        minX = Math.min(minX, v[i]);
        maxX = Math.max(maxX, v[i]);
        minY = Math.min(minY, v[i + 1]);
        maxY = Math.max(maxY, v[i + 1]);
      }
      expect([minX, maxX, minY, maxY], l.role).toEqual([
        expect.closeTo(x0, 2),
        expect.closeTo(x1, 2),
        expect.closeTo(y0, 2),
        expect.closeTo(y1, 2),
      ]);
    }
  });

  it("declares the standard parameters it drives, and hair sway physics with bangs", () => {
    const ids = model.parameters.map((p) => p.id);
    for (const id of [
      P.AngleX,
      P.AngleY,
      P.AngleZ,
      P.BodyAngleX,
      P.BodyAngleY,
      P.BodyAngleZ,
      P.EyeOpenLeft,
      P.EyeOpenRight,
      P.EyeballX,
      P.EyeballY,
      P.MouthOpen,
      P.MouthForm,
      P.BrowLeftY,
      P.BrowLeftAngle,
      P.BrowRightY,
      P.BrowRightAngle,
      P.Breath,
      P.HairSwayX,
      P.HairSwayZ,
      P.HairBackSway,
      P.HairBackWave,
      P.HairBackLift,
      P.HairBackLiftWave,
      P.HairFrontLift,
      P.HairFrontLiftB,
      P.AmbientSway,
    ]) {
      expect(ids).toContain(id);
    }
    expect(model.parameters.find((p) => p.id === P.AmbientSway)).toEqual({
      id: P.AmbientSway,
      name: "Ambient Sway",
      min: -1,
      max: 1,
      default: 0,
    });
    // The turn and the tilt lag (a held one returns the hair to rest); the
    // idle's ambient sway is followed. The strands' springs, tuned to their
    // length, are in `auto-rig-hair-swing.test.ts`.
    const spring = { mass: 1, stiffness: 77, damping: 7 };
    expect(model.physics!.slice(0, 2)).toEqual([
      {
        id: "hairSway",
        inputs: [
          { parameter: P.AngleX, weight: 1, mode: "lag" },
          { parameter: P.AmbientSway, weight: 0.25 },
        ],
        output: { parameter: P.HairSwayX, scale: 14 },
        ...spring,
      },
      {
        id: "hairTilt",
        input: { parameter: P.AngleZ, weight: 1, mode: "lag" },
        output: { parameter: P.HairSwayZ, scale: 9 },
        ...spring,
      },
    ]);
    expect(model.physics!.map((r) => r.id)).toEqual([
      "hairSway",
      "hairTilt",
      "hairBack",
      "hairBackWave",
      "hairBackLift",
      "hairBackLiftWave",
      "hairFrontLift",
      "hairFrontLiftB",
    ]);
    // Front hair without a back layer: the bangs' springs only.
    const noBack = character();
    const frontOnly = generateIkiFromLayerSet(
      noBack.layers.filter((l) => l.role !== "hair_back"),
      CANVAS,
      {
        ...noBack.options,
        headEdges: {
          left: noBack.options.headEdges!.left.filter(
            (e) => e.role !== "hair_back",
          ),
          right: noBack.options.headEdges!.right.filter(
            (e) => e.role !== "hair_back",
          ),
        },
      },
    );
    expect(frontOnly.physics!.map((r) => r.id)).toEqual([
      "hairSway",
      "hairTilt",
      "hairFrontLift",
      "hairFrontLiftB",
    ]);
    expect(frontOnly.parameters.map((p) => p.id)).not.toContain(P.HairBackSway);
    const bald = rig({ hair: false }).model;
    expect(bald.physics).toBeUndefined();
    const baldIds = bald.parameters.map((p) => p.id);
    expect(baldIds).not.toContain(P.HairSwayX);
    expect(baldIds).not.toContain(P.HairBackSway);
    expect(baldIds).not.toContain(P.AmbientSway);
  });

  it("is deterministic", () => {
    expect(rig().model).toEqual(model);
  });
});

describe("extreme combined poses", () => {
  // The projected far side narrows in perspective. Keep the original
  // parallax floor, and exercise the projection above the 10% fold gate.
  it.each([
    ["parallax", parallaxRig, 0.4],
    ["projected", rig, 0.15],
  ] as const)(
    "keeps %s triangles open through turn, nod, tilt and sway",
    (_, build, floor) => {
      const S = [-30, -15, 0, 15, 30];
      const all = ["face", "hair_front", "hair_back"];
      for (const name of [
        "default",
        "fullBack",
        "tuft",
        "wideBack",
        "crownGap",
        "faceGap",
        "besideFaceGap",
        "narrowCap",
        "tightLock",
        "sideLocks",
        "withEars",
      ]) {
        const model =
          name === "withEars"
            ? withEars(
                {},
                {},
                undefined,
                build === parallaxRig ? parallaxPlan() : undefined,
              ).m
            : build(name === "default" ? {} : { [name]: true }).model;
        const ids =
          name === "withEars"
            ? ["face"]
            : name === "sideLocks"
              ? [...all, "hair_side_L", "hair_side_R"]
              : all;
        const swings = model
          .physics!.map((r) => r.output.parameter)
          .filter((id) => id !== P.HairSwayZ);
        for (const id of ids) {
          const part = model.parts.find((p) => p.id === id)!;
          const rest = signedAreas(landVertices(model, id), part.mesh!.indices);
          let worst = Infinity;
          for (const x of S)
            for (const y of S)
              for (const z of S)
                for (const s of [-20, 0, 20]) {
                  const pose = {
                    [P.AngleX]: x,
                    [P.AngleY]: y,
                    [P.AngleZ]: z,
                    ...Object.fromEntries(swings.map((id) => [id, s])),
                  };
                  const areas = signedAreas(
                    landVertices(model, id, pose),
                    part.mesh!.indices,
                  );
                  areas.forEach(
                    (a, i) => (worst = Math.min(worst, a / rest[i])),
                  );
                }
          expect(worst, `${name} ${id}`).toBeGreaterThan(floor);
        }
      }
    },
  );
});

describe("the other drivers", () => {
  const { model } = hero;

  /** The line a shut eye closes on, by the eye part's rest box: its ends
   *  AMPLITUDE.blink of its height down, its middle 0.16 of its width lower. */
  const closedLineOf = (m: IkiModel, side: "L" | "R") => {
    const eye = m.parts.find((p) => p.id === `eye_${side}`)!;
    const top = eye.transform.y + eye.height / 2;
    return (x: number) => {
      const u = (x - eye.transform.x) / (eye.width / 2);
      return (
        top -
        AMPLITUDE.blink * eye.height -
        0.16 * eye.width * (1 - Math.min(1.15, Math.abs(u)) ** 2)
      );
    };
  };

  /** The arch a smiling eye shuts on, by the eye part's rest box: its middle
   *  where the closed line's ends are, its ends 0.16 of its width lower. */
  const smileLineOf = (m: IkiModel, side: "L" | "R") => {
    const eye = m.parts.find((p) => p.id === `eye_${side}`)!;
    const top = eye.transform.y + eye.height / 2;
    return (x: number) => {
      const u = (x - eye.transform.x) / (eye.width / 2);
      return (
        top -
        AMPLITUDE.blink * eye.height -
        0.16 * eye.width * Math.min(1.15, Math.abs(u)) ** 2
      );
    };
  };

  /** The lower lid's line along the bottom of the white, in its frame. */
  const lowerLashLayer = (
    layers: LayerInput[],
    side: "L" | "R",
  ): LayerInput => {
    const eye = layers.find((l) => l.role === `eye_${side}`)!;
    return {
      ...eye,
      role: `lash_lower_${side}`,
      fileName: `lash_lower_${side}.png`,
      bbox: { ...eye.bbox, y: eye.bbox.y + 46, h: 20 },
      cropH: 20,
    };
  };

  /** A part's landed y by column (x to 0.1), as [x, ys] pairs. */
  const columnsOf = (v: Float32Array): [number, number[]][] => {
    const columns = new Map<number, number[]>();
    for (let i = 0; i < v.length; i += 2) {
      const x = Math.round(v[i] * 10) / 10;
      columns.set(x, [...(columns.get(x) ?? []), v[i + 1]]);
    }
    return [...columns];
  };

  it("folds the eye white shut onto a line that sags at its middle, the lash coming down onto it", () => {
    const shut = { [P.EyeOpenLeft]: 0 };
    const line = closedLineOf(model, "L");
    const v = landVertices(model, "eye_L", shut);
    for (let i = 0; i < v.length; i += 2) {
      expect(v[i + 1]).toBeCloseTo(line(v[i]), 1);
    }
    // The upper lid comes down AMPLITUDE.blink of the eye's height at its
    // ends (it rests at y 100, 66 px tall), and further at its middle.
    const eye = model.parts.find((p) => p.id === "eye_L")!;
    expect(line(eye.transform.x - eye.width / 2)).toBeCloseTo(
      100 - AMPLITUDE.blink * 66,
      1,
    );
    expect(line(eye.transform.x)).toBeCloseTo(
      100 - AMPLITUDE.blink * 66 - 0.16 * eye.width,
      1,
    );
    // Shut, the lash lies on the line with no height left: the shut lashes
    // are what show.
    const lash = model.parts.find((p) => p.id === "lash_L")!;
    const spread = (open: number) => {
      const v = landVertices(model, "lash_L", { [P.EyeOpenLeft]: open });
      let most = 0;
      for (let i = 0; i < v.length; i += 2) {
        most = Math.max(most, Math.abs(v[i + 1] - line(v[i])));
      }
      return most;
    };
    expect(spread(0)).toBeCloseTo(0, 1);
    // It holds 0.85 of its thickness until the eye is a quarter open (its
    // middle three quarters of the way down by then) and 0.6 until a tenth.
    expect(
      lash
        .warps!.find((w) => w.parameter === P.EyeOpenLeft)!
        .keyforms.map((k) => k.value),
    ).toEqual([0, 0.1, 0.25, 1]);
    const quarter = landVertices(model, "lash_L", { [P.EyeOpenLeft]: 0.25 });
    const rest = landVertices(model, "lash_L");
    let top = -Infinity;
    let bottom = Infinity;
    for (let i = 0; i < quarter.length; i += 2) {
      // The column on the eye's axis... every column keeps the same share.
      if (Math.abs(quarter[i] - rest[0]) > 0.01) continue;
      top = Math.max(top, quarter[i + 1]);
      bottom = Math.min(bottom, quarter[i + 1]);
    }
    expect(top - bottom).toBeCloseTo(0.85 * lash.height, 1);
    // The right eye stays open: each eye is its own parameter.
    const right = landVertices(model, "eye_R", shut);
    expect(right).toEqual(landVertices(model, "eye_R"));
  });

  it("lays a closed lash over each upper lash: the lash's body mirrored, on the line when shut, unseen when open", () => {
    const line = closedLineOf(model, "L");
    const lash = model.parts.find((p) => p.id === "lash_L")!;
    const closed = model.parts.find((p) => p.id === "lash_closed_L")!;
    expect(closed.order).toBe(lash.order + 1);
    expect(closed.deformer).toBe(lash.deformer);
    expect(closed.transform).toEqual(lash.transform);
    // (1 - open)^6: nothing at rest, whole when shut. And out under a smile.
    const fades = closed.bindings!.filter((b) => b.channel === "opacity");
    expect(fades).toEqual([
      ...Array(6).fill({
        parameter: P.EyeOpenLeft,
        channel: "opacity",
        from: 1,
        to: 0,
      }),
      { parameter: P.EyeSmileLeft, channel: "opacity", from: 1, to: 0 },
    ]);
    // Mirrored about the body's middle: its top row samples the crop's
    // bottom (this lash was measured without runs, so its body is its box).
    const { vertices, uvs } = closed.mesh!;
    const topRow = vertices
      .map((y, i) => ({ y, i }))
      .filter(({ i }) => i % 2 === 1)
      .reduce((a, b) => (b.y > a.y ? b : a));
    expect(uvs[topRow.i]).toBeGreaterThan(0.5);
    // Shut, it straddles the line column by column.
    const shut = landVertices(model, "lash_closed_L", { [P.EyeOpenLeft]: 0 });
    const columns = new Map<number, number[]>();
    for (let i = 0; i < shut.length; i += 2) {
      const x = Math.round(shut[i] * 10) / 10;
      columns.set(x, [...(columns.get(x) ?? []), shut[i + 1]]);
    }
    expect(columns.size).toBeGreaterThan(4);
    for (const [x, ys] of columns) {
      expect(Math.min(...ys)).toBeLessThan(line(x));
      expect(Math.max(...ys)).toBeGreaterThan(line(x));
    }
    // Open, it rides where the lash is drawn.
    const open = landVertices(model, "lash_closed_L");
    const top = lash.transform.y + lash.height / 2;
    const bottom = lash.transform.y - lash.height / 2;
    for (let i = 1; i < open.length; i += 2) {
      expect(open[i]).toBeGreaterThanOrEqual(bottom - 0.01);
      expect(open[i]).toBeLessThanOrEqual(top + 0.01);
    }
  });

  it("shuts into a smiling lash under EyeSmile: the drawn lash whole on an arch, in place of the closed lash, an open eye unchanged", () => {
    const lash = model.parts.find((p) => p.id === "lash_L")!;
    const closed = model.parts.find((p) => p.id === "lash_closed_L")!;
    const smile = model.parts.find((p) => p.id === "lash_smile_L")!;
    expect(smile.order).toBe(closed.order + 1);
    expect(smile.deformer).toBe(lash.deformer);
    expect(smile.mesh).toEqual(lash.mesh);
    // EyeSmile is declared with the lash, 0 at rest, and is the whole swap.
    expect(model.parameters.find((p) => p.id === P.EyeSmileLeft)).toEqual({
      id: P.EyeSmileLeft,
      name: "Eye L Smile",
      min: 0,
      max: 1,
      default: 0,
    });
    // The drawn lash carries no opacity binding, so an open eye is the same
    // at any smile; the two shut lashes show at (1 - open)^6, the closed one
    // also at (1 - smile), the smiling one at smile.
    const shutting = Array(6).fill({
      parameter: P.EyeOpenLeft,
      channel: "opacity",
      from: 1,
      to: 0,
    });
    const onSmile = (from: number, to: number) => ({
      parameter: P.EyeSmileLeft,
      channel: "opacity",
      from,
      to,
    });
    expect(lash.bindings ?? []).toEqual([]);
    expect(closed.bindings).toEqual([...shutting, onSmile(1, 0)]);
    expect(smile.bindings).toEqual([...shutting, onSmile(0, 1)]);
    // Open, it is the lash where it is drawn.
    expect(landVertices(model, "lash_smile_L")).toEqual(
      landVertices(model, "lash_L"),
    );
    // Shut at smile 1, it keeps its height and lies on an arch: its middle
    // AMPLITUDE.blink of the eye's height down, its ends 0.16 of the eye's
    // width lower (this lash was measured without runs, so its middle is its
    // box's).
    const eye = model.parts.find((p) => p.id === "eye_L")!;
    const arch = smileLineOf(model, "L");
    const rest = landVertices(model, "lash_smile_L");
    const shut = landVertices(model, "lash_smile_L", {
      [P.EyeOpenLeft]: 0,
      [P.EyeSmileLeft]: 1,
    });
    for (let i = 0; i < shut.length; i += 2) {
      expect(shut[i + 1] - arch(shut[i])).toBeCloseTo(
        rest[i + 1] - lash.transform.y,
        1,
      );
    }
    expect(arch(eye.transform.x)).toBeGreaterThan(
      arch(eye.transform.x + eye.width / 2),
    );
    // A set without an upper lash declares no smile.
    const { layers, options } = character();
    const bare = generateIkiFromLayerSet(
      layers.filter((l) => !l.role.startsWith("lash_")),
      CANVAS,
      options,
    );
    expect(bare.parameters.some((p) => p.id === P.EyeSmileLeft)).toBe(false);
  });

  it("rigs a canvas of odd width: the closed lash's columns stay on its crop", () => {
    // No options: the fixture's measured edges are in the even canvas's frame.
    const { layers } = character();
    const odd = { width: CANVAS.width + 1, height: CANVAS.height };
    const m = generateIkiFromLayerSet(
      layers.map((l) => ({ ...l, canvasW: odd.width })),
      odd,
    );
    expect(() => parseIkiModel(m)).not.toThrow();
    for (const v of m.parts.find((p) => p.id === "lash_closed_L")!.mesh!.uvs) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it("mirrors the lash's body alone: a lid crease drawn apart above it stays out of the closed lash", () => {
    const { layers, options } = character();
    const withRuns = layers.map((l) => {
      if (l.role !== "lash_L") return l;
      // A 4 px crease on the crop's top rows, a gap, then the body below.
      const { x, w, h } = l.bbox;
      return {
        ...l,
        rowRuns: Array.from({ length: h }, (_, k) =>
          k < 4 || k >= 12 ? [x, x + w] : [],
        ),
      };
    });
    const m = generateIkiFromLayerSet(withRuns, CANVAS, options);
    const lash = withRuns.find((l) => l.role === "lash_L")!;
    const { uvs } = m.parts.find((p) => p.id === "lash_closed_L")!.mesh!;
    // The mesh samples from the body's top (2 px spare) down: never the crease.
    let minV = Infinity;
    for (let i = 1; i < uvs.length; i += 2) minV = Math.min(minV, uvs[i]);
    expect(minV).toBeCloseTo((12 - 2) / lash.bbox.h, 2);
  });

  describe("the lash's body", () => {
    // 16 px thick and 150 columns long, falling 1 px a column over its outer
    // 40, with whatever else `also` paints.
    const top = (c: number) => 24 + Math.max(0, 40 - c, c - 109);
    const inBody = (c: number, r: number) =>
      c < 150 && r >= top(c) && r < top(c) + 16;
    /** How far the read body's edges lie from the drawn ones, at worst. */
    const worst = (w: number, also: (c: number, r: number) => boolean) => {
      const [h, x0, y0] = [90, 600, 400];
      const rowRuns = Array.from({ length: h }, (_, r) => {
        const on = (c: number) =>
          c >= 0 && c < w && (inBody(c, r) || also(c, r));
        const runs: number[] = [];
        for (let c = 0; c <= w; c++) if (on(c) !== on(c - 1)) runs.push(x0 + c);
        return runs;
      });
      const layer = {
        ...character().layers.find((l) => l.role === "lash_L")!,
        bbox: { x: x0, y: y0, w, h },
        rowRuns,
      };
      const b = boxOfLayer(layer);
      const { body } = lashShape(layer, b);
      let most = 0;
      for (let c = 0; c < 150; c++) {
        const [up, down] = body(b.x0 + c + 0.5)!;
        const [du, dd] = [b.y1 - up - top(c), b.y1 - down - (top(c) + 16)];
        most = Math.max(most, Math.abs(du), Math.abs(dd));
      }
      return most;
    };

    it("leaves the flicks out, however wide the picture draws them, and keeps its sloping ends", () => {
      const flick = (c: number, r: number) =>
        Math.abs(c - 90) <= 5 && r >= 2 && r < 30;
      const wing = (c: number, r: number) =>
        Math.abs(c - 60) <= 6 && r >= 30 && r < 80;
      // The bend beside the wing comes out up to 3 px softer; left in, the
      // flick would be 22 px off and the wing 40.
      expect(worst(150, (c, r) => flick(c, r) || wing(c, r))).toBeLessThan(4);
    });

    it("keeps its sloping end when a speck lies past a gap beside it", () => {
      const speck = (c: number, r: number) => c >= 172 && r >= 40 && r < 43;
      expect(worst(175, speck)).toBeLessThan(2);
    });
  });

  describe("the lower lash", () => {
    const { layers, options } = character();
    const lower = (side: "L" | "R") => lowerLashLayer(layers, side);
    const without = generateIkiFromLayerSet(layers, CANVAS, options);
    const model = generateIkiFromLayerSet(
      [...layers, lower("L"), lower("R")],
      CANVAS,
      options,
    );
    const minY = (v: Float32Array) => {
      let m = Infinity;
      for (let i = 1; i < v.length; i += 2) m = Math.min(m, v[i]);
      return m;
    };

    it("draws over the iris and under the lash, unclipped", () => {
      const ids = model.parts.map((p) => p.id);
      expect(
        ids.slice(ids.indexOf("iris_R") + 1, ids.indexOf("lash_L")),
      ).toEqual(["lash_lower_L", "lash_lower_R"]);
      expect(model.parts.find((p) => p.id === "lash_lower_L")!.clip).toBe(
        undefined,
      );
    });

    it("leaves every other part, deformer and parameter as it was", () => {
      const strip = (m: IkiModel) => ({
        ...m,
        parts: m.parts
          .filter((p) => !p.id.startsWith("lash_lower_"))
          .map(({ order: _order, ...p }) => p),
      });
      expect(strip(model)).toEqual(strip(without));
    });

    it("folds with the white onto its line", () => {
      const shut = { [P.EyeOpenLeft]: 0 };
      const line = closedLineOf(model, "L");
      const v = landVertices(model, "lash_lower_L", shut);
      for (let i = 0; i < v.length; i += 2) {
        expect(v[i + 1]).toBeCloseTo(line(v[i]), 1);
      }
      // Half shut, its bottom row stays on the white's (to the offsets'
      // rounding: the two meshes' columns meet the line at different x).
      const half = { [P.EyeOpenLeft]: 0.5 };
      expect(minY(landVertices(model, "lash_lower_L", half))).toBeCloseTo(
        minY(landVertices(model, "eye_L", half)),
        2,
      );
      expect(landVertices(model, "lash_lower_R", shut)).toEqual(
        landVertices(model, "lash_lower_R"),
      );
    });
  });

  describe("the lid crease", () => {
    const { layers, options } = character();
    const crease = (side: "L" | "R"): LayerInput => {
      const eye = layers.find((l) => l.role === `eye_${side}`)!;
      return {
        ...eye,
        role: `crease_${side}`,
        fileName: `crease_${side}.png`,
        bbox: { ...eye.bbox, y: eye.bbox.y - 24, h: 12 },
        cropH: 12,
      };
    };
    const without = generateIkiFromLayerSet(layers, CANVAS, options);
    const model = generateIkiFromLayerSet(
      [...layers, crease("L"), crease("R")],
      CANVAS,
      options,
    );
    const part = (m: IkiModel, id: string) => m.parts.find((p) => p.id === id)!;

    it("lies under the eye, on the eye's grid", () => {
      const ids = model.parts.map((p) => p.id);
      expect(ids.slice(ids.indexOf("eye_L") - 2, ids.indexOf("eye_L"))).toEqual(
        ["crease_L", "crease_R"],
      );
      for (const side of ["L", "R"]) {
        expect(part(model, `crease_${side}`).deformer).toBe(`eyeWarp_${side}`);
      }
    });

    it("fades to a half with its own lid", () => {
      for (const [side, open] of [
        ["L", P.EyeOpenLeft],
        ["R", P.EyeOpenRight],
      ] as const) {
        expect(part(model, `crease_${side}`).bindings).toEqual([
          { parameter: open, channel: "opacity", from: 0.5, to: 1 },
        ]);
      }
    });

    /** A crease 3 px thick on an arch 20 px deep, its outer 12 columns each
     *  side too soft to have runs. */
    const arched = (side: "L" | "R"): LayerInput => {
      const eye = layers.find((l) => l.role === `eye_${side}`)!;
      const { x, y, w } = eye.bbox;
      const h = 23;
      const top = (c: number) =>
        Math.round(20 * (((c + 0.5) / w) * 2 - 1) ** 2);
      return {
        ...eye,
        role: `crease_${side}`,
        fileName: `crease_${side}.png`,
        bbox: { x, y: y - 34, w, h },
        cropH: h,
        rowRuns: Array.from({ length: h }, (_, r) => {
          const on = (c: number) =>
            c >= 12 && c < w - 12 && r >= top(c) && r < top(c) + 3;
          const runs: number[] = [];
          for (let c = 0; c <= w; c++)
            if (on(c) !== on(c - 1)) runs.push(x + c);
          return runs;
        }),
      };
    };
    const bent = generateIkiFromLayerSet(
      [...layers, arched("L"), arched("R")],
      CANVAS,
      options,
    );
    const SIDES = [
      ["L", P.EyeOpenLeft, P.EyeSmileLeft, P.EyeFormLeft],
      ["R", P.EyeOpenRight, P.EyeSmileRight, P.EyeFormRight],
    ] as const;

    it.each(SIDES)(
      "lies %s's drawn arch along the shut line, soft ends too, and on its arch in a smile",
      (side, open, smile) => {
        const id = `crease_${side}`;
        const box = part(bent, id);
        const rest = landVertices(bent, id, {});
        /** The crease's middle over `under`, at the columns of its mesh. */
        const over = (at: Float32Array, under: (x: number) => number) =>
          Array.from({ length: rest.length / 2 }, (_, i) => {
            const u = ((rest[2 * i] - box.transform.x) / box.width) * 2;
            const drawn = box.transform.y + box.height / 2 - 1.5 - 20 * u * u;
            return (
              at[2 * i + 1] - (rest[2 * i + 1] - drawn) - under(rest[2 * i])
            );
          });
        const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
        const line = closedLineOf(bent, side);
        const shut = over(landVertices(bent, id, { [open]: 0 }), line);
        expect(spread(shut)).toBeLessThan(2);
        // As far over the line as over the lash, whose box is its body here,
        // at the median of its columns with runs.
        const lash = part(bent, `lash_${side}`).transform.y;
        const top = box.transform.y + box.height / 2 - 1.5;
        const w = box.width;
        const gaps = Array.from({ length: w - 24 }, (_, k) => {
          const u = ((k + 12.5) / w) * 2 - 1;
          return top - 20 * u * u - lash;
        }).sort((a, b) => a - b);
        const mean = shut.reduce((a, b) => a + b, 0) / shut.length;
        expect(Math.abs(mean - gaps[gaps.length >> 1])).toBeLessThan(1.5);
        // As drawn it arches the other way.
        expect(spread(over(rest, line))).toBeGreaterThan(20);
        const smiling = over(
          landVertices(bent, id, { [open]: 0, [smile]: 1 }),
          smileLineOf(bent, side),
        );
        expect(spread(smiling)).toBeLessThan(2);
        expect(Math.min(...smiling)).toBeCloseTo(Math.min(...shut), 0);
      },
    );

    it.each(SIDES)(
      "slants %s with the lash, and comes to one shut line at any slant",
      (side, open, _smile, form) => {
        const id = `crease_${side}`;
        const at = (pose: Record<string, number>, of = id) =>
          landVertices(bent, of, pose);
        /** Each vertex's rest x and how far it drops at `value`. */
        const drops = (of: string, value: number) => {
          const [rest, bentAt] = [at({}, of), at({ [form]: value }, of)];
          return Array.from({ length: rest.length / 2 }, (_, i) => ({
            x: rest[2 * i],
            drop: rest[2 * i + 1] - bentAt[2 * i + 1],
          }));
        };
        for (const value of [-1, 1]) {
          // The lash's drop is straight in x between its columns.
          const lash = drops(`lash_${side}`, value).sort((a, b) => a.x - b.x);
          for (const { x, drop } of drops(id, value)) {
            const k = lash.findIndex((v) => v.x >= x);
            const [a, b] = [lash[Math.max(0, k - 1)], lash[k]];
            const t = b.x > a.x ? (x - a.x) / (b.x - a.x) : 0;
            expect(
              Math.abs(drop - (a.drop + t * (b.drop - a.drop))),
            ).toBeLessThan(0.5);
          }
          expect(Math.max(...lash.map((v) => v.drop))).toBeGreaterThan(5);
          expect(at({ [open]: 0, [form]: value })).toEqual(at({ [open]: 0 }));
        }
      },
    );

    it("moves no column past its own crop when a few steep runs make a wild curve", () => {
      const crease = arched("L");
      const { x, w, h } = crease.bbox;
      const at = x + Math.round(w / 2);
      const steep = {
        ...crease,
        rowRuns: Array.from({ length: h }, (_, r) =>
          r < 2 ? [at - 7, at] : r >= h - 2 ? [at, at + 7] : [],
        ),
      };
      const m = generateIkiFromLayerSet([...layers, steep], CANVAS, options);
      const [rest, shut] = [{}, { [P.EyeOpenLeft]: 0 }].map((pose) =>
        landVertices(m, "crease_L", pose),
      );
      const line = closedLineOf(m, "L");
      const down = Array.from(
        { length: rest.length / 2 },
        (_, i) => rest[2 * i + 1] - shut[2 * i + 1] + line(rest[2 * i]),
      );
      expect(Math.max(...down) - Math.min(...down)).toBeLessThanOrEqual(
        h + 0.1,
      );
    });

    it("leaves every other part and the parameters as they were", () => {
      const others = (m: IkiModel) =>
        m.parts
          .filter((p) => !p.id.startsWith("crease_"))
          .map(({ order: _order, ...p }) => p);
      expect(others(model)).toEqual(others(without));
      expect(model.parameters).toEqual(without.parameters);
    });
  });

  describe("the upper lid slants with EyeForm", () => {
    const { layers: baseLayers, options } = character();
    const m = generateIkiFromLayerSet(
      [
        ...baseLayers,
        lowerLashLayer(baseLayers, "L"),
        lowerLashLayer(baseLayers, "R"),
      ],
      CANVAS,
      options,
    );
    const SIDES = [
      ["L", P.EyeOpenLeft, P.EyeFormLeft, P.EyeSmileLeft, -1],
      ["R", P.EyeOpenRight, P.EyeFormRight, P.EyeSmileRight, 1],
    ] as const;
    const slanted = ["eye", "lash", "lash_lower", "lash_closed", "lash_smile"];
    const partOf = (id: string) => m.parts.find((p) => p.id === id)!;
    /** Each vertex's drop between two poses, by its rest x from the eye's
     *  centre over its half width, + toward the viewer's right. */
    const drops = (
      id: string,
      from: Record<string, number>,
      to: Record<string, number>,
    ) => {
      const eye = partOf(id.replace(/^.*_(?=[LR]$)/, "eye_"));
      const [a, b] = [landVertices(m, id, from), landVertices(m, id, to)];
      return Array.from({ length: a.length / 2 }, (_, i) => {
        expect(b[2 * i], id).toBeCloseTo(a[2 * i], 4);
        return {
          u: (a[2 * i] - eye.transform.x) / (eye.width / 2),
          drop: a[2 * i + 1] - b[2 * i + 1],
        };
      });
    };

    it.each(SIDES)(
      "brings %s's inner end down at -1 and its outer at +1, straight along the lash",
      (side, _open, form, _smile, inner) => {
        expect(m.parameters.find((p) => p.id === form)).toMatchObject({
          min: -1,
          max: 1,
          default: 0,
        });
        for (const [value, end] of [
          [-1, inner],
          [1, -inner],
        ] as const) {
          const d = drops(`lash_${side}`, {}, { [form]: value });
          // The drop is a line in x: none at the end that stays.
          const slope = Math.max(...d.map(({ drop }) => drop)) / 2;
          expect(slope).toBeGreaterThan(1);
          const full = Math.max(
            ...d.map(({ u, drop }) => drop / Math.max(0.5, 1 + end * u)),
          );
          for (const { u, drop } of d) {
            expect(drop, `${value} at ${u}`).toBeCloseTo(
              full * Math.max(0, 1 + end * u),
              0,
            );
          }
        }
      },
    );

    it.each(SIDES)(
      "takes %s's white and lower lash down by their rows, the lower lid still, no triangle turned over",
      (side, _open, form) => {
        const line = closedLineOf(m, side);
        for (const value of [-1, 1]) {
          for (const id of [`eye_${side}`, `lash_lower_${side}`]) {
            const rest = landVertices(m, id, {});
            const at = landVertices(m, id, { [form]: value });
            for (let i = 0; i < rest.length; i += 2) {
              if (rest[i + 1] <= line(rest[i])) {
                expect(at[i + 1], id).toBeCloseTo(rest[i + 1], 3);
              } else {
                expect(at[i + 1], id).toBeGreaterThan(line(rest[i]) - 1e-3);
              }
            }
            const { indices } = partOf(id).mesh!;
            const area = (v: Float32Array, t: number) => {
              const [a, b, c] = indices.slice(t, t + 3).map((k) => 2 * k);
              return (
                (v[b] - v[a]) * (v[c + 1] - v[a + 1]) -
                (v[c] - v[a]) * (v[b + 1] - v[a + 1])
              );
            };
            for (let t = 0; t < indices.length; t += 3) {
              expect(area(at, t) * area(rest, t), id).toBeGreaterThan(0);
            }
          }
        }
      },
    );

    it.each(SIDES)(
      "leaves %s's shut eye and its rest alone: only the two open corners are keyed",
      (side, open, form, smile) => {
        for (const role of slanted) {
          const id = `${role}_${side}`;
          const [w, ...more] = partOf(id).warps2d!;
          expect(more).toEqual([]);
          expect([w.parameter, w.parameterY]).toEqual([open, form]);
          expect([w.valuesX, w.valuesY]).toEqual([
            [0, 1],
            [-1, 0, 1],
          ]);
          w.keyforms2d.forEach(({ offsets }, k) => {
            const moves = offsets.some((v) => v !== 0);
            expect(moves, `${id} corner ${k}`).toBe(k === 1 || k === 5);
          });
          for (const arch of [0, 1]) {
            const shut = { [open]: 0, [smile]: arch };
            expect(landVertices(m, id, { ...shut, [form]: -1 }), id).toEqual(
              landVertices(m, id, shut),
            );
          }
        }
        for (const id of [`iris_${side}`, `pupil_${side}`]) {
          const part = m.parts.find((p) => p.id === id);
          if (part !== undefined) expect("warps2d" in part, id).toBe(false);
        }
      },
    );

    it("is declared only where the side has an upper lash", () => {
      const { layers, options } = character();
      const oneSided = generateIkiFromLayerSet(
        layers.filter((l) => l.role !== "lash_R"),
        CANVAS,
        options,
      );
      const ids = oneSided.parameters.map((p) => p.id);
      expect(ids).toContain(P.EyeFormLeft);
      expect(ids).not.toContain(P.EyeFormRight);
      const carrying = oneSided.parts.filter((p) => "warps2d" in p);
      expect(carrying.length).toBeGreaterThan(0);
      expect(carrying.every((p) => p.id.endsWith("_L"))).toBe(true);
    });

    it("holds the lower lid still until the eye is half shut", () => {
      const line = closedLineOf(m, "L");
      const rest = landVertices(m, "lash_lower_L", {});
      const half = landVertices(m, "lash_lower_L", { [P.EyeOpenLeft]: 0.5 });
      const late = landVertices(m, "lash_lower_L", { [P.EyeOpenLeft]: 0.25 });
      let under = 0;
      for (let i = 0; i < rest.length; i += 2) {
        if (rest[i + 1] > line(rest[i])) continue;
        under++;
        expect(half[i + 1]).toBeCloseTo(rest[i + 1], 3);
        expect(late[i + 1]).toBeCloseTo((rest[i + 1] + line(rest[i])) / 2, 1);
      }
      expect(under).toBeGreaterThan(4);
    });
  });

  describe("the shut line bends with EyeSmile", () => {
    const { layers: baseLayers, options: baseOptions } = character();
    const lowerModel = generateIkiFromLayerSet(
      [
        ...baseLayers,
        lowerLashLayer(baseLayers, "L"),
        lowerLashLayer(baseLayers, "R"),
      ],
      CANVAS,
      baseOptions,
    );
    const sha = (v: unknown) =>
      createHash("sha256").update(JSON.stringify(v)).digest("hex");
    const lattices = (m: IkiModel) =>
      sha(m.deformers!.filter((d) => /^eyeWarp_[LR]$/.test(d.id)));
    const plain = (m: IkiModel): IkiModel => ({
      ...m,
      parts: m.parts.map(({ warp2d: _w, ...p }) => p),
    });

    it("keeps the original parallax eye grids at an explicit zero turn", () => {
      expect(lattices(parallaxRig().model)).toBe(
        "0496d5a707d1a1041a7c6860269446bc9c34b56c0e3f6a7cce62c8239d364b05",
      );
    });
    // Includes the projected turn and the reduced sideways swing when
    // looking up on a diagonal, including the samples between nod stops.
    // Adding a lower lash must leave both grids identical.
    const LAT =
      "b6744206bc815175d9c336cefc0dcfeaa9136bd607f4597812253f185cb14aef";
    it.each([
      ["the fixture", hero.model],
      ["with a lower lash", lowerModel],
    ])("preserves the reference eye grids, %s", (_name, m) => {
      expect(lattices(m)).toBe(LAT);
    });
    const heroPlain = plain(hero.model);
    const lowerPlain = plain(lowerModel);
    const bent = ["eye", "lash", "lash_closed"] as const;
    const idsOf = (side: "L" | "R", lower: boolean) => [
      ...bent.map((r) => `${r}_${side}`),
      ...(lower ? [`lash_lower_${side}`] : []),
    ];
    const part = (m: IkiModel, id: string) => m.parts.find((p) => p.id === id)!;

    it.each([
      ["L", P.EyeOpenLeft, P.EyeSmileLeft],
      ["R", P.EyeOpenRight, P.EyeSmileRight],
    ] as const)(
      "carries a warp2d on (EyeOpen, EyeSmile), %s: the lift at one corner, and on the parts with a lower lid at half shut too, in y",
      (side, open, smile) => {
        for (const [m, lower] of [
          [hero.model, false],
          [lowerModel, true],
        ] as const) {
          const keyed = (id: string, opens: number[], moving: number[]) => {
            const w = part(m, id).warp2d!;
            const n = part(m, id).mesh!.vertices.length;
            expect(w.parameter, id).toBe(open);
            expect(w.parameterY, id).toBe(smile);
            expect(w.valuesX).toEqual(opens);
            expect(w.valuesY).toEqual([0, 1]);
            expect(w.keyforms2d, id).toHaveLength(2 * opens.length);
            w.keyforms2d.forEach((k, j) => {
              expect(k.offsets, id).toHaveLength(n);
              if (!moving.includes(j)) {
                expect(
                  k.offsets.every((v) => Object.is(v, 0)),
                  `${id} corner ${j}`,
                ).toBe(true);
              } else {
                for (let i = 0; i < n; i += 2) {
                  expect(Object.is(k.offsets[i], 0), id).toBe(true);
                }
                expect(
                  k.offsets.some((v) => v !== 0),
                  id,
                ).toBe(true);
              }
            });
            return w;
          };
          for (const id of idsOf(side, lower)) {
            if (/^(eye|lash_lower)_/.test(id)) keyed(id, [0, 0.5, 1], [3, 4]);
            else keyed(id, [0, 1], [2]);
          }
          keyed(`lash_smile_${side}`, [0, 1], [0]);
          // Where the arch is above the closed line (across the eye's middle)
          // the corner lifts, and where it is below (toward the corners) it
          // lowers; the smiling
          // lash's is the lift taken back.
          const up = part(m, `lash_closed_${side}`).warp2d!.keyforms2d[2];
          const back = part(m, `lash_smile_${side}`).warp2d!.keyforms2d[0];
          expect(Math.max(...up.offsets)).toBeGreaterThan(0);
          expect(Math.min(...back.offsets)).toBeLessThan(0);
          for (const id of ["iris", "pupil", "highlight"]) {
            const other = m.parts.find((p) => p.id === `${id}_${side}`);
            if (other !== undefined) {
              expect("warp2d" in other, `${id}_${side}`).toBe(false);
            }
          }
        }
      },
    );

    it.each([
      ["L", P.EyeOpenLeft, P.EyeSmileLeft],
      ["R", P.EyeOpenRight, P.EyeSmileRight],
    ] as const)(
      "lies on the arch at open 0, smile 1, %s: the white and both lashes, the closed lash straddling it",
      (side, open, smile) => {
        for (const [m, lower] of [
          [hero.model, false],
          [lowerModel, true],
        ] as const) {
          const arch = smileLineOf(m, side);
          const shut = { [open]: 0, [smile]: 1 };
          for (const id of idsOf(side, lower).filter(
            (id) => !id.startsWith("lash_closed"),
          )) {
            const v = landVertices(m, id, shut);
            for (let i = 0; i < v.length; i += 2) {
              expect(v[i + 1], id).toBeCloseTo(arch(v[i]), 1);
            }
          }
          const columns = columnsOf(
            landVertices(m, `lash_closed_${side}`, shut),
          );
          expect(columns.length).toBeGreaterThan(4);
          for (const [x, ys] of columns) {
            expect(Math.min(...ys)).toBeLessThan(arch(x));
            expect(Math.max(...ys)).toBeGreaterThan(arch(x));
          }
        }
      },
    );

    it("lies, at open 0, on the line that share of the way from the closed line to the arch: the white and each shut lash's column middles", () => {
      const m = hero.model;
      const closedAt = closedLineOf(m, "L");
      const arch = smileLineOf(m, "L");
      const middles = (id: string, params: Record<string, number>) =>
        columnsOf(landVertices(m, id, params)).map(([x, ys]) => ({
          x,
          y: ys.reduce((a, b) => a + b, 0) / ys.length,
        }));
      for (const s of [0.25, 0.5, 0.75]) {
        const params = { [P.EyeOpenLeft]: 0, [P.EyeSmileLeft]: s };
        const on = (x: number) => closedAt(x) + s * (arch(x) - closedAt(x));
        const v = landVertices(m, "eye_L", params);
        for (let i = 0; i < v.length; i += 2) {
          expect(v[i + 1], `smile ${s}`).toBeCloseTo(on(v[i]), 1);
        }
        for (const id of ["lash_closed_L", "lash_smile_L"]) {
          for (const { x, y } of middles(id, params)) {
            expect(y, `${id} smile ${s}`).toBeCloseTo(on(x), 2);
          }
        }
      }
    });

    // 0.4 of the width is where the closed line meets the eye's bottom.
    it.each([1, 0.8, 0.6, 0.45])(
      "leaves the lower lid over the eye's bottom through a smiling blink, and turns nothing over, on an eye %s as tall",
      (tall) => {
        const { layers } = character();
        const model = generateIkiFromLayerSet(
          [
            ...layers,
            lowerLashLayer(layers, "L"),
            lowerLashLayer(layers, "R"),
          ].map((l) => {
            if (!/^(eye|lash|lash_lower)_[LR]$/.test(l.role)) return l;
            const eye = layers.find((e) => e.role === `eye_${l.role.at(-1)}`)!;
            const y = Math.round(eye.bbox.y + (l.bbox.y - eye.bbox.y) * tall);
            const h = Math.round(l.bbox.h * tall);
            return { ...l, bbox: { ...l.bbox, y, h }, cropH: h };
          }),
          CANVAS,
          baseOptions,
        );
        for (const id of ["eye_L", "lash_lower_L"]) {
          const { indices } = part(model, id).mesh!;
          const eye = part(model, "eye_L");
          const bottom = eye.transform.y - eye.height / 2;
          const rest = landVertices(model, id, {});
          const area = (v: Float32Array, t: number) => {
            const [a, b, c] = indices.slice(t, t + 3).map((k) => 2 * k);
            return (
              (v[b] - v[a]) * (v[c + 1] - v[a + 1]) -
              (v[c] - v[a]) * (v[b + 1] - v[a + 1])
            );
          };
          for (const open of [0.85, 0.7, 0.5, 0.3, 0.1]) {
            const v = landVertices(model, id, {
              [P.EyeOpenLeft]: open,
              [P.EyeSmileLeft]: 1,
            });
            for (let i = 1; i < v.length; i += 2) {
              expect(v[i], `${id} open ${open}`).toBeGreaterThan(
                Math.min(rest[i], bottom) - 0.05,
              );
            }
            for (let t = 0; t < indices.length; t += 3) {
              expect(area(v, t) * area(rest, t), id).toBeGreaterThan(0);
            }
          }
        }
      },
    );

    it("is the part's 1D warps alone where the corner it adds is not reached", () => {
      for (const [m, plainModel, ids] of [
        [hero.model, heroPlain, idsOf("L", false)],
        [lowerModel, lowerPlain, idsOf("L", true)],
      ] as const) {
        for (const id of ids) {
          for (const open of [0, 0.1, 0.25, 0.5, 1]) {
            const at = { [P.EyeOpenLeft]: open };
            expect(landVertices(m, id, at), `${id} open ${open}`).toEqual(
              landVertices(plainModel, id, at),
            );
          }
          for (const smile of [0, 0.5, 1]) {
            const at = { [P.EyeOpenLeft]: 1, [P.EyeSmileLeft]: smile };
            expect(landVertices(m, id, at), `${id} smile ${smile}`).toEqual(
              landVertices(plainModel, id, at),
            );
          }
        }
        for (const open of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
          const at = { [P.EyeOpenLeft]: open, [P.EyeSmileLeft]: 1 };
          expect(landVertices(m, "lash_smile_L", at), `open ${open}`).toEqual(
            landVertices(plainModel, "lash_smile_L", at),
          );
        }
        for (const smile of [0, 0.5, 1]) {
          const at = { [P.EyeOpenLeft]: 1, [P.EyeSmileLeft]: smile };
          expect(landVertices(m, "lash_smile_L", at)).toEqual(
            landVertices(plainModel, "lash_smile_L", at),
          );
        }
      }
    });

    it("keeps every bent part inside the eye lattice at both ends of the smile", () => {
      for (const [m, lower] of [
        [hero.model, false],
        [lowerModel, true],
      ] as const) {
        const grid = m.deformers!.find((d) => d.id === "eyeWarp_L")! as {
          grid: { points: number[] };
        };
        const xs = grid.grid.points.filter((_, i) => i % 2 === 0);
        const ys = grid.grid.points.filter((_, i) => i % 2 === 1);
        const inside = (id: string, params: Record<string, number>) => {
          const v = oracle.preBindVertices(m, id, params);
          for (let i = 0; i < v.length; i += 2) {
            expect(v[i], id).toBeGreaterThanOrEqual(Math.min(...xs));
            expect(v[i], id).toBeLessThanOrEqual(Math.max(...xs));
            expect(v[i + 1], id).toBeGreaterThanOrEqual(Math.min(...ys));
            expect(v[i + 1], id).toBeLessThanOrEqual(Math.max(...ys));
          }
        };
        for (const id of [...idsOf("L", lower), "lash_smile_L"]) {
          inside(id, { [P.EyeOpenLeft]: 0, [P.EyeSmileLeft]: 1 });
          inside(id, { [P.EyeOpenLeft]: 0.5, [P.EyeSmileLeft]: 1 });
          inside(id, { [P.EyeOpenLeft]: 0, [P.EyeSmileLeft]: 0 });
        }
      }
    });

    it("is declared only where the side has an upper lash", () => {
      const { layers, options } = character();
      const warpOf = (m: IkiModel) =>
        m.parts
          .filter(
            (p) =>
              p.warp2d?.parameter === P.EyeOpenLeft ||
              p.warp2d?.parameter === P.EyeOpenRight,
          )
          .map((p) => p.id);
      expect(
        warpOf(
          generateIkiFromLayerSet(
            layers.filter((l) => !l.role.startsWith("lash_")),
            CANVAS,
            options,
          ),
        ),
      ).toEqual([]);
      const leftOnly = warpOf(
        generateIkiFromLayerSet(
          layers.filter((l) => l.role !== "lash_R"),
          CANVAS,
          options,
        ),
      );
      expect(leftOnly.length).toBeGreaterThan(0);
      expect(leftOnly.every((id) => id.endsWith("_L"))).toBe(true);
      expect(leftOnly).toContain("eye_L");
    });
  });

  it("hangs the long hair on a tilt from the eyes down, the same both ways and on both layers", () => {
    const { x: px, y: py } = (
      model.deformers!.find((d) => d.id === "headDeformer") as {
        pivot: { x: number; y: number };
      }
    ).pivot;
    for (const id of ["hair_back", "hair_front"]) {
      for (const z of [-30, 30]) {
        const a = (-z / 30) * ROLL_DEG * (Math.PI / 180);
        const moved = (x: number, y: number) =>
          landedXAt(model, id, x, y, { [P.AngleZ]: z }) - x;
        for (const x of [-300, 300]) {
          const at = `${id}, x ${x}, AngleZ ${z}`;
          // Over the eyes the hair rolls with the head.
          const up = py + HH + 60;
          const rolled =
            px + (x - px) * Math.cos(a) - (up - py) * Math.sin(a) - x;
          expect(Math.abs(moved(x, up) - rolled), at).toBeLessThan(1);
          // Below them each row goes the head's way less than the one over
          // it, and never the other way past where it lay.
          const way = Math.sign(z);
          let last = Infinity;
          for (const d of [0, 0.25, 0.5, 0.75, 1]) {
            const now = way * moved(x, py + 0.5 * HH - d * HH);
            expect(now, `${at}, ${d}`).toBeLessThan(last);
            expect(now, `${at}, ${d}`).toBeGreaterThan(-0.08 * HH);
            last = now;
          }
        }
      }
    }
  });

  describe("hairHang", () => {
    // Two columns 400 apart, from the root row 0 down to -600, hh 100.
    const box = { x0: -200, y0: -600, x1: 200, y1: 0 };
    const mesh = {
      vertices: [
        -0.5, 0.5, 0.5, 0.5, -0.5, -0.4, 0.5, -0.4, -0.5, -0.5, 0.5, -0.5,
      ],
      uvs: [0, 0, 1, 0, 0, 0.9, 1, 0.9, 0, 1, 1, 1],
      indices: [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4],
    };
    /** Vertex `i` in the world at the last stop: hung, then rolled by `deg`
     *  about `at`. */
    const world = (warp: IkiWarp, i: number, deg: number, at = [0, 0]) => {
      const k = warp.keyforms[2].offsets;
      const x = (mesh.vertices[2 * i] + k[2 * i]) * 400 - at[0];
      const y = (mesh.vertices[2 * i + 1] + k[2 * i + 1]) * 600 - 300 - at[1];
      const a = (-deg * Math.PI) / 180;
      return [
        at[0] + x * Math.cos(a) - y * Math.sin(a),
        at[1] + x * Math.sin(a) + y * Math.cos(a),
      ];
    };

    it("drops each strand straight down from the rolled head, as long as it was", () => {
      const warp = hairHang(P.BodyAngleZ, mesh, box, [-10, 0, 10], 8, 0, 100);
      for (const side of [0, 1]) {
        const [low, end] = [2 + side, 4 + side].map((i) => world(warp, i, 8));
        expect(end[0]).toBeCloseTo(low[0], 0);
        expect(low[1] - end[1]).toBeCloseTo(60, 0);
      }
      // The raised side's end stays the higher by the head's own slant.
      const [left, right] = [4, 5].map((i) => world(warp, i, 8));
      expect(left[1] - right[1]).toBeCloseTo(
        400 * Math.sin((8 * Math.PI) / 180),
        0,
      );
    });

    it("leaves the ends where they lie while the head rolls about the chin", () => {
      const chin: [number, number] = [0, -100];
      const warp = hairHang(
        P.AngleZ,
        mesh,
        box,
        [-30, 0, 30],
        14,
        0,
        100,
        chin,
      );
      for (const i of [4, 5]) {
        const [x, y] = world(warp, i, 14, chin);
        expect(x).toBeCloseTo(i === 4 ? -200 : 200, 0);
        expect(y).toBeCloseTo(-600, 0);
      }
    });
  });

  it("rolls a fringe over the eyes with the head, unhung", () => {
    const { model: m } = rig({ shortFringe: true });
    const pivot = m.deformers!.find((d) => d.id === "headDeformer") as {
      pivot: { x: number; y: number };
    };
    const a = (-ROLL_DEG * Math.PI) / 180;
    const [x, y] = [0, 200];
    const rigid =
      pivot.pivot.x +
      (x - pivot.pivot.x) * Math.cos(a) -
      (y - pivot.pivot.y) * Math.sin(a);
    expect(landedXAt(m, "hair_front", x, y, { [P.AngleZ]: 30 })).toBeCloseTo(
      rigid,
      0,
    );
  });

  it("swings the bangs' ends on the sway parameter, roots pinned", () => {
    const top = model.parts.find((p) => p.id === "hair_front")!;
    const rootY = top.transform.y + top.height / 2;
    const endY = top.transform.y - top.height / 2;
    const landed = (y: number) =>
      landedXAt(model, "hair_front", top.transform.x, y, { [P.HairSwayX]: 20 });
    expect(landed(rootY)).toBeCloseTo(top.transform.x, 3);
    // The profile's tip travel at full sway: AMPLITUDE.sway.
    expect((landed(endY) - top.transform.x) / HH).toBeCloseTo(
      AMPLITUDE.sway,
      2,
    );
  });

  it("cross-fades the mouth drawings on MouthOpen", () => {
    const mouth = model.parts.find((p) => p.id === "mouth")!;
    const open = model.parts.find((p) => p.id === "mouth_open")!;
    expect(mouth.bindings?.filter((b) => b.channel === "opacity")).toHaveLength(
      2,
    );
    expect(open.bindings?.find((b) => b.channel === "opacity")).toMatchObject({
      parameter: P.MouthOpen,
      from: 0,
      to: 1,
    });
  });

  it("clips a brow drawn on the face to the face, and leaves whole one that passes the face's paint or was measured without its runs", () => {
    const { layers, options } = character({ fullBack: true });
    const solid = (l: LayerInput) =>
      Array.from({ length: l.bbox.h }, () => [l.bbox.x, l.bbox.x + l.bbox.w]);
    const clips = (brow: (l: LayerInput) => LayerInput) => {
      const model = generateIkiFromLayerSet(
        layers.map((l) => (l.role.startsWith("brow_") ? brow(l) : l)),
        CANVAS,
        options,
      );
      expect(() => parseIkiModel(model)).not.toThrow();
      return ["brow_R", "brow_L"].map(
        (id) => model.parts.find((p) => p.id === id)!.clip,
      );
    };
    const onFace = { masks: ["face"] };
    expect(clips((l) => ({ ...l, rowRuns: solid(l) }))).toEqual([
      onFace,
      onFace,
    ]);
    // The right brow's outer end 20 px past the face's edge on its rows.
    expect(
      clips((l) => {
        const bbox =
          l.role === "brow_R" ? { ...l.bbox, x: l.bbox.x - 35 } : l.bbox;
        return { ...l, bbox, rowRuns: solid({ ...l, bbox }) };
      }),
    ).toEqual([undefined, onFace]);
    expect(clips((l) => l)).toEqual([undefined, undefined]);
    // A face measured without its runs: nothing to say the brow lies on it.
    expect(hero.model.parts.find((p) => p.id === "brow_L")!.clip).toBe(
      undefined,
    );
  });

  it("rigs pupils and highlights with the iris, and blush on the face", () => {
    const { model: m } = rig({ extras: true });
    const part = (id: string) => m.parts.find((p) => p.id === id)!;
    expect(part("pupil_L").clip).toEqual({ masks: ["eye_L"] });
    expect(part("highlight_R").clip).toEqual({ masks: ["eye_R"] });
    expect(part("blush_L").deformer).toBe(part("face").deformer);
    const glance = { [P.EyeballX]: 1 };
    const moved = (id: string) =>
      landedCentroidX(m, id, glance) - landedCentroidX(m, id);
    expect(moved("pupil_L")).toBeCloseTo(moved("iris_L"), 3);
    // Travel is written rounded to 0.1 px.
    expect(moved("highlight_L")).toBeCloseTo(moved("iris_L") / 2, 1);
  });

  it("fades the blush on Cheek, faint at rest and as drawn at 1", () => {
    const { model: m } = rig({ extras: true });
    expect(m.parameters.find((p) => p.id === P.Cheek)).toEqual({
      id: P.Cheek,
      name: "Cheek",
      min: 0,
      max: 1,
      default: 0,
    });
    for (const id of ["blush_L", "blush_R"]) {
      expect(m.parts.find((p) => p.id === id)!.bindings).toEqual([
        {
          parameter: P.Cheek,
          channel: "opacity",
          from: AMPLITUDE.blushRest,
          to: 1,
        },
      ]);
    }
    // No blush, no Cheek.
    expect(model.parameters.some((p) => p.id === P.Cheek)).toBe(false);
  });

  it("breathes: the shoulders and the neck lift, the head a little less, the cut bottom still", () => {
    // Raw: the head's net lift is the body warp's carry of the chin and its
    // own breath together.
    const b = { [P.Breath]: 1 };
    const lift = (id: string, x: number, y: number) =>
      (oracle.landedYAt(model, id, x, y, b) -
        oracle.landedYAt(model, id, x, y)) /
      HH;
    expect(lift("face", 0, 250)).toBeCloseTo(AMPLITUDE.breathHead, 3);
    expect(lift("face", 0, -240)).toBeCloseTo(AMPLITUDE.breathBody, 3);
    // The torso's full band, and its bottom, cut by the canvas, planted.
    expect(lift("body", 0, -300)).toBeCloseTo(AMPLITUDE.breathBody, 3);
    expect(lift("body", 0, -500)).toBeCloseTo(0, 3);
  });
});
