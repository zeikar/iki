import { describe, expect, it } from "vitest";
import { parseIkiModel, type IkiModel, type IkiPart } from "@ikijs/format";
import {
  EyeSetError,
  generateIkiFromLayerSet,
  type EyeSet,
  type EyeSetReport,
  type LayerInput,
} from "@ikijs/editor";
import { checkEyeSets } from "../src/auto-rig/eye-sets";
import { CANVAS, character } from "./helpers/character";

const { layers, options } = character({ extras: true });
const byRole = new Map<string, LayerInput>(layers.map((l) => [l.role, l]));

const layer = (x: number, y: number, w: number, h: number) => ({
  fileName: "x.png",
  bbox: { x, y, w, h },
});
// The character's eye_L is x 541..671, y 400..466 and eye_R x 330..460; a
// drawn eye is larger than the picture's (a shocked one).
const eyeL = layer(525, 380, 160, 110);
const eyeR = layer(315, 380, 160, 110);
const coverL = layer(515, 370, 180, 130);
const coverR = layer(305, 370, 180, 130);

const set = (expression: string, covers = true): EyeSet => ({
  expression,
  eyes: { L: eyeL, R: eyeR },
  ...(covers ? { covers: { L: coverL, R: coverR } } : {}),
});

const check = (eyeSets: unknown, customIds: string[] = []) =>
  checkEyeSets(eyeSets, byRole, CANVAS, new Set(customIds));
const refused = (eyeSets: unknown, customIds: string[] = []): string => {
  try {
    check(eyeSets, customIds);
  } catch (e) {
    expect(e).toBeInstanceOf(EyeSetError);
    return (e as Error).message;
  }
  throw new Error("expected a refusal");
};

const rigged = (eyeSets?: unknown, extra: Record<string, unknown> = {}) =>
  generateIkiFromLayerSet(layers, CANVAS, {
    ...options,
    ...extra,
    ...(eyeSets === undefined ? {} : { eyeSets: eyeSets as EyeSet[] }),
  });

describe("checkEyeSets", () => {
  it("passes a valid list, with and without covers", () => {
    expect(check([set("squeeze"), set("laugh", false)])).toHaveLength(2);
  });

  it("refuses a non-array", () => {
    expect(refused({})).toBe("eyeSets must be an array, got object");
    expect(refused(null)).toBe("eyeSets must be an array, got null");
  });

  it("refuses an entry that is not a plain object or has an unknown key", () => {
    expect(refused([3])).toBe("eyeSets[0] must be a plain object");
    expect(refused([{ ...set("squeeze"), mouth: 1 }])).toContain(
      "eyeSets[0].mouth is not one of expression, eyes, covers",
    );
  });

  it("refuses an expression that is not a plain identifier", () => {
    for (const expression of ["half-smile", "../x", "", "1a", 3]) {
      const message = refused([set("laugh"), { ...set("laugh"), expression }]);
      expect(message).toContain("eyeSets[1].expression must be a plain");
      expect(message).toContain(JSON.stringify(expression));
    }
  });

  it("refuses a parameter an earlier entry derives", () => {
    expect(refused([set("wink"), set("Wink")])).toContain(
      'eyeSets[1].expression "Wink" derives parameter "ParamEyeSetWink"',
    );
  });

  it("checks the part ids a set will emit, the covers' only with covers", () => {
    expect(refused([set("x"), set("x_cover")])).toBe(
      'eyeSets[1].expression "x_cover" yields part "eyes_x_cover_L", which an earlier entry already yields',
    );
    expect(check([set("x", false), set("x_cover")])).toHaveLength(2);
    expect(
      check([set("squeeze", false)], ["eyes_squeeze_cover_R"]),
    ).toHaveLength(1);
  });

  it("refuses a repeated expression", () => {
    expect(refused([set("laugh"), set("squeeze"), set("laugh")])).toBe(
      'eyeSets[2].expression "laugh" repeats an earlier entry\'s',
    );
  });

  it("refuses a set part id a custom part already uses", () => {
    expect(refused([set("squeeze")], ["eyes_squeeze_cover_R"])).toBe(
      'eyeSets[0].expression "squeeze" yields part "eyes_squeeze_cover_R", which a custom part already uses',
    );
    expect(check([set("squeeze")], ["eyes_laugh_L"])).toHaveLength(1);
  });

  it("refuses eyes that are not an object with both sides", () => {
    expect(refused([{ expression: "laugh", eyes: [] }])).toBe(
      "eyeSets[0].eyes must be a plain object",
    );
    expect(
      refused([{ expression: "laugh", eyes: { L: eyeL, R: eyeR, M: eyeL } }]),
    ).toContain("eyeSets[0].eyes.M is not one of L, R");
    expect(refused([{ expression: "laugh", eyes: { L: eyeL } }])).toBe(
      "eyeSets[0].eyes.R must be a plain object",
    );
  });

  it("refuses a malformed layer", () => {
    const bad = (eyes: unknown) => refused([{ expression: "laugh", eyes }]);
    expect(bad({ L: eyeL, R: { ...eyeR, fileName: "" } })).toBe(
      "eyeSets[0].eyes.R.fileName must be a non-empty string",
    );
    expect(
      bad({ L: eyeL, R: { fileName: "x.png", bbox: { x: 0 } } }),
    ).toContain(
      "eyeSets[0].eyes.R.bbox must be a finite, non-empty box inside the 1000x1000 canvas",
    );
    expect(bad({ L: layer(900, 380, 160, 110), R: eyeR })).toContain(
      "eyeSets[0].eyes.L.bbox must be a finite, non-empty box",
    );
    expect(
      refused([
        { ...set("laugh"), covers: { L: coverL, R: layer(0, 0, 0, 5) } },
      ]),
    ).toContain("eyeSets[0].covers.R.bbox must be a finite, non-empty box");
  });

  it("refuses one cover without the other", () => {
    expect(refused([{ ...set("laugh"), covers: { L: coverL } }])).toBe(
      "eyeSets[0].covers.R is missing: covers are both sides or neither",
    );
    expect(refused([{ ...set("laugh"), covers: { R: coverR } }])).toBe(
      "eyeSets[0].covers.L is missing: covers are both sides or neither",
    );
    expect(refused([{ ...set("laugh"), covers: 3 }])).toBe(
      "eyeSets[0].covers must be a plain object",
    );
  });

  it("refuses an eye layer off its side's eye box (a swapped pair)", () => {
    const swapped = { ...set("laugh"), eyes: { L: eyeR, R: eyeL } };
    expect(refused([swapped])).toContain("eyeSets[0].eyes.L.bbox");
    expect(refused([swapped])).toContain(
      "does not overlap the eye_L layer's box",
    );
    expect(
      refused([
        { ...set("laugh"), eyes: { L: eyeL, R: layer(10, 10, 50, 50) } },
      ]),
    ).toContain("eyeSets[0].eyes.R.bbox");
  });

  it("is reached through the generator, which refuses a bad input rigging nothing", () => {
    expect(() => rigged([set("no_such_expression")])).toThrow(EyeSetError);
    expect(() => rigged({})).toThrow(EyeSetError);
    expect(() =>
      rigged([set("squeeze")], {
        customParts: [
          {
            id: "eyes_squeeze_L",
            layer: layer(300, 200, 100, 100),
            anchor: "face",
            tie: [350, 250],
            after: "hair_back",
          },
        ],
      }),
    ).toThrow(
      /eyeSets\[0\]\.expression "squeeze" yields part "eyes_squeeze_L"/,
    );
  });
});

describe("an eye set's expression must be the model's", () => {
  const bare = character();
  const bareRig = (eyeSets: EyeSet[]) =>
    generateIkiFromLayerSet(bare.layers, CANVAS, {
      ...bare.options,
      eyeSets,
    });

  it("refuses an id the model has no expression for, listing the ones it has", () => {
    expect(() => bareRig([set("pout")])).toThrow(EyeSetError);
    expect(() => bareRig([set("pout")])).toThrow(
      /^eyeSets\[0\]\.expression "pout" is not an expression of this model \(it has smile, laugh, wink, angry, sad, surprised, shy, nervous, relieved, smug, unimpressed\)/,
    );
  });

  it("rigs a set on smile: the parameter, the term last, the fades and the hides", () => {
    const m = bareRig([set("smile")]);
    expect(m.parameters.some((p) => p.id === "ParamEyeSetSmile")).toBe(true);
    const smile = m.expressions!.find((e) => e.id === "smile")!;
    expect(smile.parameters.at(-1)).toEqual({
      parameter: "ParamEyeSetSmile",
      value: 1,
      blend: "overwrite",
    });
    expect([smile.fadeIn, smile.fadeOut]).toEqual([0.12, 0.2]);
    const iris = m.parts.find((p) => p.id === "iris_L")!;
    const hide = {
      parameter: "ParamEyeSetSmile",
      channel: "opacity",
      from: 1,
      to: 0,
    };
    expect(iris.bindings).toEqual(expect.arrayContaining([hide, hide]));
  });
});

const part = (m: IkiModel, id: string): IkiPart => {
  const p = m.parts.find((q) => q.id === id);
  if (p === undefined) throw new Error(`no part ${id}`);
  return p;
};
const ids = (m: IkiModel) => m.parts.map((p) => p.id);
const drawn = (m: IkiModel) =>
  [...m.parts].sort((a, b) => a.order - b.order).map((p) => p.id);
const opacity = (p: IkiPart, parameter: string) =>
  (p.bindings ?? []).filter(
    (b) => b.parameter === parameter && b.channel === "opacity",
  );

const EYE_FAMILY = [
  "eye_L",
  "iris_L",
  "pupil_L",
  "highlight_L",
  "lash_L",
  "lash_closed_L",
  "lash_smile_L",
  "eye_R",
  "iris_R",
  "pupil_R",
  "highlight_R",
  "lash_R",
  "lash_closed_R",
  "lash_smile_R",
];

describe("the rig of an eye set", () => {
  const reports: EyeSetReport[][] = [];
  const base = rigged();
  const m = rigged([set("squeeze"), set("surprised")], {
    onEyeSetsApplied: (r: EyeSetReport[]) => reports.push(r),
  });

  it("passes the format's validation", () => {
    expect(() => parseIkiModel(m)).not.toThrow();
  });

  it("declares one parameter per set, 0..1 and default 0, after the rig's own", () => {
    const own = base.parameters;
    expect(m.parameters.slice(0, own.length)).toEqual(own);
    expect(m.parameters.slice(own.length)).toEqual([
      {
        id: "ParamEyeSetSqueeze",
        name: "Eye Set Squeeze",
        min: 0,
        max: 1,
        default: 0,
      },
      {
        id: "ParamEyeSetSurprised",
        name: "Eye Set Surprised",
        min: 0,
        max: 1,
        default: 0,
      },
    ]);
  });

  it("adds eye parts on the eye lattices, no warp of their own, and covers on the head", () => {
    for (const e of ["squeeze", "surprised"]) {
      for (const side of ["L", "R"]) {
        const eye = part(m, `eyes_${e}_${side}`);
        expect(eye.deformer).toBe(`eyeWarp_${side}`);
        expect(eye.warps).toBeUndefined();
        expect(eye.warp2d).toBeUndefined();
        expect(eye.mesh).toBeDefined();
        const cover = part(m, `eyes_${e}_cover_${side}`);
        expect(cover.deformer).toBe("headDeformer");
        expect(cover.warps?.map((w) => w.parameter)).toEqual([
          "ParamAngleX",
          "ParamAngleY",
        ]);
      }
    }
  });

  it("places an eye on its layer's box", () => {
    const eye = part(m, "eyes_squeeze_L");
    expect([eye.width, eye.height]).toEqual([160, 110]);
    expect(eye.transform).toEqual({ x: 525 + 80 - 500, y: 500 - (380 + 55) });
  });

  it("opens each set part with its parameter: two bindings on an eye, one on a cover", () => {
    for (const [e, p] of [
      ["squeeze", "ParamEyeSetSqueeze"],
      ["surprised", "ParamEyeSetSurprised"],
    ]) {
      for (const side of ["L", "R"]) {
        expect(opacity(part(m, `eyes_${e}_${side}`), p)).toEqual([
          { parameter: p, channel: "opacity", from: 0, to: 1 },
          { parameter: p, channel: "opacity", from: 0, to: 1 },
        ]);
        expect(opacity(part(m, `eyes_${e}_cover_${side}`), p)).toEqual([
          { parameter: p, channel: "opacity", from: 0, to: 1 },
        ]);
      }
    }
  });

  it("hides every eye-family part by each parameter, the white once and the rest twice", () => {
    for (const id of EYE_FAMILY) {
      const p = part(m, id);
      for (const name of ["ParamEyeSetSqueeze", "ParamEyeSetSurprised"]) {
        const hide = { parameter: name, channel: "opacity", from: 1, to: 0 };
        // The white is the clip mask of the iris, pupil and highlight.
        expect(opacity(p, name), `${id} ${name}`).toEqual(
          id.startsWith("eye_") ? [hide] : [hide, hide],
        );
      }
      // What the part had before is kept, in front.
      const before = part(base, id).bindings ?? [];
      expect(p.bindings!.slice(0, before.length)).toEqual(before);
    }
    // A part outside the eye family gains nothing.
    expect(part(m, "brow_L").bindings).toEqual(part(base, "brow_L").bindings);
    expect(part(m, "face").bindings).toEqual(part(base, "face").bindings);
  });

  it("changes nothing else about the rig", () => {
    const strip = (model: IkiModel): IkiPart[] =>
      model.parts
        .filter((p) => !p.id.startsWith("eyes_"))
        .map((p) => ({
          ...p,
          order: 0,
          bindings: (p.bindings ?? []).filter(
            (b) => !b.parameter.startsWith("ParamEyeSet"),
          ),
        }));
    expect(strip(m)).toEqual(strip(base));
    expect(m.physics).toEqual(base.physics);
  });

  it("grows each eye lattice to hold the set's eye, padded", () => {
    for (const side of ["L", "R"]) {
      const id = `eyeWarp_${side}`;
      const grid = (model: IkiModel) => {
        const d = model.deformers!.find((q) => q.id === id)!;
        if (!("grid" in d)) throw new Error("not a warp");
        const xs = d.grid.points.filter((_, i) => i % 2 === 0);
        const ys = d.grid.points.filter((_, i) => i % 2 === 1);
        return {
          x0: Math.min(...xs),
          x1: Math.max(...xs),
          y0: Math.min(...ys),
          y1: Math.max(...ys),
        };
      };
      const g = grid(m);
      const b = side === "L" ? eyeL.bbox : eyeR.bbox;
      expect(g.x0).toBeLessThanOrEqual(b.x - 500 - 6 + 1e-6);
      expect(g.x1).toBeGreaterThanOrEqual(b.x + b.w - 500 + 6 - 1e-6);
      expect(g.y1).toBeGreaterThanOrEqual(500 - b.y + 6 - 1e-6);
      expect(g.y0).toBeLessThanOrEqual(500 - (b.y + b.h) - 6 + 1e-6);
      const before = grid(base);
      expect(g.x0).toBeLessThanOrEqual(before.x0);
      expect(g.x1).toBeGreaterThanOrEqual(before.x1);
    }
  });

  it("reports each set once, with the lattice's growth", () => {
    expect(reports).toHaveLength(1);
    const [squeeze, surprised] = reports[0];
    expect(squeeze.expression).toBe("squeeze");
    expect(squeeze.parameter).toBe("ParamEyeSetSqueeze");
    expect(squeeze.parts).toEqual([
      "eyes_squeeze_L",
      "eyes_squeeze_R",
      "eyes_squeeze_cover_L",
      "eyes_squeeze_cover_R",
    ]);
    expect(squeeze.eyes).toEqual({ L: eyeL.bbox, R: eyeR.bbox });
    expect(squeeze.covers).toEqual({ L: coverL.bbox, R: coverR.bbox });
    expect(surprised.parameter).toBe("ParamEyeSetSurprised");
    for (const side of ["L", "R"] as const) {
      const g = squeeze.grown[side];
      expect(Object.values(g).every((v) => v >= 0)).toBe(true);
      expect(Object.values(g).some((v) => v > 0)).toBe(true);
    }
  });

  it("declares squeeze with the set and gives laugh and surprised the term", () => {
    const e = (id: string) => m.expressions!.find((x) => x.id === id);
    expect(e("squeeze")).toBeDefined();
    expect(e("surprised")!.parameters.at(-1)).toEqual({
      parameter: "ParamEyeSetSurprised",
      value: 1,
      blend: "overwrite",
    });
    expect(e("laugh")!.parameters.some((t) => /EyeSet/.test(t.parameter))).toBe(
      false,
    );
    // The rig has a set, so laugh takes the quick fade in; only a set's own
    // expression takes a fade out, and a rig with none sets no fade.
    expect(e("laugh")!.fadeIn).toBe(0.12);
    expect(e("laugh")!.fadeOut).toBeUndefined();
    expect(base.expressions!.every((x) => x.fadeIn === undefined)).toBe(true);
    expect(base.expressions!.some((x) => x.id === "squeeze")).toBe(false);
  });

  it("omits covers when the set has none", () => {
    const bare = rigged([set("laugh", false)]);
    expect(ids(bare).filter((i) => i.startsWith("eyes_"))).toEqual([
      "eyes_laugh_L",
      "eyes_laugh_R",
    ]);
  });

  it("declares two parameters for two sets", () => {
    const own = base.parameters.length;
    expect(m.parameters.slice(own).map((p) => p.id)).toEqual([
      "ParamEyeSetSqueeze",
      "ParamEyeSetSurprised",
    ]);
  });
});

describe("the draw order of an eye set", () => {
  const sets = [set("squeeze"), set("laugh")];
  const order = (m: IkiModel) => m.parts.map((p) => p.order);

  it("puts the covers after the face and the eyes after the last lash part", () => {
    const m = rigged(sets);
    const d = drawn(m);
    expect(d.slice(d.indexOf("face"), d.indexOf("face") + 5)).toEqual([
      "face",
      "eyes_squeeze_cover_L",
      "eyes_squeeze_cover_R",
      "eyes_laugh_cover_L",
      "eyes_laugh_cover_R",
    ]);
    const lastLash = d.indexOf("lash_smile_R");
    expect(lastLash).toBeGreaterThan(-1);
    expect(d.slice(lastLash, lastLash + 6)).toEqual([
      "lash_smile_R",
      "eyes_squeeze_L",
      "eyes_squeeze_R",
      "eyes_laugh_L",
      "eyes_laugh_R",
      "brow_L",
    ]);
    expect(new Set(order(m)).size).toBe(m.parts.length);
    expect(order(m)).toEqual(m.parts.map((_, i) => i));
  });

  it("holds with a custom part drawn after an eye role", () => {
    const m = rigged(sets, {
      customParts: [
        {
          id: "pin",
          layer: layer(300, 200, 100, 100),
          anchor: "face",
          tie: [350, 250],
          after: "iris_L",
        },
      ],
    });
    const d = drawn(m);
    expect(d.indexOf("pin")).toBe(d.indexOf("iris_L") + 1);
    expect(d.indexOf("eyes_squeeze_L")).toBeGreaterThan(
      d.indexOf("lash_smile_R"),
    );
    expect(d.indexOf("eyes_laugh_R")).toBeLessThan(d.indexOf("brow_L"));
    expect(d.indexOf("eyes_squeeze_cover_L")).toBe(d.indexOf("face") + 1);
    expect(new Set(order(m)).size).toBe(m.parts.length);
    expect(() => parseIkiModel(m)).not.toThrow();
  });
});

describe("a model without eye sets", () => {
  const custom = {
    customParts: [
      {
        id: "pin",
        layer: layer(300, 200, 100, 100),
        anchor: "face",
        tie: [350, 250],
        after: "iris_L",
      },
    ],
  };

  it("is the same model with eyeSets absent or empty", () => {
    expect(rigged([])).toEqual(rigged());
    expect(rigged([], custom)).toEqual(rigged(undefined, custom));
    expect(JSON.stringify(rigged([]))).toBe(JSON.stringify(rigged()));
  });

  it("declares no squeeze and no set part", () => {
    const m = rigged([]);
    expect(m.parts.some((p) => p.id.startsWith("eyes_"))).toBe(false);
    expect(m.expressions!.some((x) => x.id === "squeeze")).toBe(false);
  });

  it("never calls the report", () => {
    let called = false;
    rigged([], { onEyeSetsApplied: () => (called = true) });
    expect(called).toBe(false);
  });
});
