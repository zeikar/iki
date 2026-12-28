import { describe, expect, it } from "vitest";
import {
  StandardParameter as P,
  type IkiExpression,
  type IkiModel,
  parseIkiModel,
} from "@ikijs/format";
import { generateIkiFromLayerSet, type LayerInput } from "@ikijs/editor";
import {
  defaultExpressions,
  eyeSetParameter,
  isEyeSetExpressionId,
  withEyeSets,
  defaultLoops,
  defaultMotions,
} from "../src/animations";
import { REQUIRED_ROLES } from "../src/auto-rig/roles";
import { CANVAS, character, type CharacterOptions } from "./helpers/character";
import { fullBody } from "./helpers/full-body";

function rig(
  opts: CharacterOptions = {},
  keep: (l: LayerInput) => boolean = () => true,
): IkiModel {
  const { layers, options } = character(opts);
  return generateIkiFromLayerSet(layers.filter(keep), CANVAS, options);
}

const terms = (m: IkiModel) =>
  (m.expressions ?? []).flatMap((e) => e.parameters);

const ids = (m: IkiModel) => (m.expressions ?? []).map((e) => e.id);

const value = (e: IkiExpression, parameter: string) =>
  e.parameters.find((t) => t.parameter === parameter)!.value;

const EXPRESSIONS = [
  "smile",
  "laugh",
  "wink",
  "angry",
  "sad",
  "surprised",
  "shy",
  "nervous",
  "relieved",
  "smug",
  "unimpressed",
];
const MOTIONS = [
  "Nod",
  "Shake",
  "Tilt",
  "Flinch",
  "Bounce",
  "Droop",
  "Wink",
  "Giggle",
  "Bow",
  "TurnAway",
];
const LOOPS = ["Listening", "Thinking", "Swaying"];

describe("the auto-rig's default expressions and motions", () => {
  const withBlush = rig({ extras: true });
  const hero = rig();
  const f = fullBody({ arms: true });
  const armed = generateIkiFromLayerSet(f.layers, f.canvas, f.options);
  /** A drawn arm turns over ±12, a hanging one over −8..32. */
  const drawnRange = (p: IkiModel["parameters"][number]) =>
    /^ParamArm[LR]$/.test(p.id) ? { ...p, min: -12, max: 12 } : p;

  it("declares the described expressions and the motion clips", () => {
    expect(ids(withBlush)).toEqual(EXPRESSIONS);
    for (const e of withBlush.expressions!) {
      expect(e.description.trim()).not.toBe("");
    }
    const motions = withBlush.motions!;
    expect(Object.keys(motions)).toEqual(MOTIONS);
    for (const [clip] of Object.values(motions)) {
      expect(clip.description!.trim()).not.toBe("");
    }
    // A nod or a shake over Listening keeps the loop's tilt: a one-shot
    // replaces every parameter it keys.
    const keyed = (group: string) =>
      motions[group][0].curves.map((c) => c.parameter);
    expect(keyed("Nod")).toEqual([P.AngleY, P.BodyAngleY]);
    expect(keyed("Shake")).toEqual([P.AngleX, P.BodyAngleX]);
  });

  it("winks with the left eye alone, held as an expression and once as a motion", () => {
    const wink = withBlush.expressions!.find((e) => e.id === "wink")!;
    expect(value(wink, P.EyeOpenLeft)).toBe(0);
    expect(value(wink, P.EyeSmileLeft)).toBe(1);
    expect(wink.parameters.some((t) => /EyeR/.test(t.parameter))).toBe(false);
    const keys = (parameter: string) =>
      withBlush
        .motions!.Wink[0].curves.find((c) => c.parameter === parameter)!
        .keys.map(([, v]) => v);
    expect(Math.min(...keys(P.EyeOpenLeft))).toBe(0);
    // A blink of the idle's would make it two eyes.
    expect(keys(P.EyeOpenRight)).toEqual([1, 1]);
  });

  it("slants the lids down inward in angry and outward in sad, the same on both eyes", () => {
    for (const [id, sign] of [
      ["angry", -1],
      ["sad", 1],
      ["nervous", 1],
    ] as const) {
      const e = withBlush.expressions!.find((x) => x.id === id)!;
      expect([id, Math.sign(value(e, P.EyeFormLeft))]).toEqual([id, sign]);
      expect(value(e, P.EyeFormRight)).toBe(value(e, P.EyeFormLeft));
    }
  });

  it.each([
    ["a bust", withBlush],
    ["a full body", armed],
    ["drawn arms", { ...armed, parameters: armed.parameters.map(drawnRange) }],
  ])("keys every clip back to rest and within range, %s", (_name, m) => {
    for (const [group, [clip]] of Object.entries(m.motions!)) {
      for (const c of clip.curves) {
        const param = m.parameters.find((p) => p.id === c.parameter)!;
        const rest = param.default;
        expect([group, c.keys[0]]).toEqual([group, [0, rest]]);
        expect([group, c.keys.at(-1)]).toEqual([group, [clip.duration, rest]]);
        for (const [, v] of c.keys) {
          expect(v).toBeGreaterThanOrEqual(param.min);
          expect(v).toBeLessThanOrEqual(param.max);
        }
      }
    }
  });

  it("lifts the head in Flinch, dips the body in Bounce and bows both in Droop and Bow", () => {
    const peak = (group: string, parameter: string) => {
      const keys = withBlush.motions![group][0].curves.find(
        (c) => c.parameter === parameter,
      )!.keys;
      return keys.reduce((m, [, v]) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
    };
    expect(peak("Flinch", P.AngleY)).toBeGreaterThan(0);
    expect(peak("Flinch", P.BodyAngleY)).toBeGreaterThan(0);
    expect(peak("Bounce", P.BodyAngleY)).toBeLessThan(0);
    for (const group of ["Droop", "Bow"]) {
      expect(peak(group, P.AngleY)).toBeLessThan(0);
      expect(peak(group, P.BodyAngleY)).toBeLessThan(0);
    }
  });

  it("drops the body's curves on a character without a body", () => {
    const bodiless = rig({}, (l) => l.role !== "body");
    expect(bodiless.parameters.some((p) => p.id === P.BodyAngleY)).toBe(false);
    const motions = bodiless.motions!;
    expect(Object.keys(motions)).toEqual(MOTIONS);
    expect(motions.Nod[0].curves.map((c) => c.parameter)).toEqual([P.AngleY]);
    for (const clips of Object.values(motions))
      for (const c of clips[0].curves)
        expect(c.parameter.startsWith("ParamBody")).toBe(false);
  });

  it("puts smug, which MouthX and MouthCorner carry, in the smile of a mouth without them", () => {
    const form = (declared: string[]) =>
      Object.fromEntries(
        defaultExpressions(new Set([P.MouthForm, ...declared]), []).map((e) => [
          e.id,
          e.parameters
            .filter((t) => t.parameter !== P.MouthForm)
            .map((t) => t.parameter)
            .concat(String(value(e, P.MouthForm))),
        ]),
      );
    const plain = form([]);
    expect(plain.smug).toEqual(["1"]);
    const shaped = form([P.MouthWidth, P.MouthX, P.MouthCorner]);
    expect(shaped.smug).toEqual([P.MouthX, P.MouthCorner, "0.4"]);
  });

  it("raises Cheek only on a character with a blush", () => {
    expect(terms(withBlush).some((t) => t.parameter === P.Cheek)).toBe(true);
    expect(terms(hero).some((t) => t.parameter === P.Cheek)).toBe(false);
  });

  it("declares an expression only where the face has what it shows", () => {
    // shy shows on a blush or on the glance aside.
    expect(ids(hero)).toEqual(EXPRESSIONS);
    // The required roles and the closed mouth alone, without the measured
    // options naming others.
    const bare = generateIkiFromLayerSet(
      character().layers.filter(
        (l) => REQUIRED_ROLES.includes(l.role) || l.role === "mouth",
      ),
      CANVAS,
    );
    expect(ids(bare)).toEqual(EXPRESSIONS.filter((id) => id !== "shy"));
  });

  it("shuts laugh's eyes into the smiling lash's arch, where the character has upper lashes", () => {
    const smiles = (m: IkiModel) =>
      m
        .expressions!.find((e) => e.id === "laugh")!
        .parameters.filter((t) => t.parameter.includes("Smile"));
    expect(smiles(hero)).toEqual([
      { parameter: P.EyeSmileLeft, value: 1, blend: "add" },
      { parameter: P.EyeSmileRight, value: 1, blend: "add" },
    ]);
    // Without them it still laughs, its eyes shut on the resting line.
    const lashless = rig({}, (l) => !l.role.startsWith("lash_"));
    expect(smiles(lashless)).toEqual([]);
    expect(
      lashless
        .expressions!.find((e) => e.id === "laugh")!
        .parameters.some((t) => t.parameter === P.EyeOpenLeft),
    ).toBe(true);
  });

  it("leaves out the brow terms on a character without brows", () => {
    const m = rig({ extras: true }, (l) => !l.role.startsWith("brow_"));
    expect(ids(m)).toEqual(EXPRESSIONS);
    expect(terms(m).filter((t) => t.parameter.startsWith("ParamBrow"))).toEqual(
      [],
    );
  });

  it("tilts the brows as a mirror pair: inner ends down in angry, up in sad", () => {
    const of = (id: string) => hero.expressions!.find((e) => e.id === id)!;
    const angry = of("angry");
    expect(value(angry, P.BrowLeftAngle)).toBeGreaterThan(0);
    expect(value(angry, P.BrowRightAngle)).toBe(-value(angry, P.BrowLeftAngle));
    for (const id of ["sad", "nervous", "relieved"]) {
      const e = of(id);
      expect(value(e, P.BrowLeftAngle)).toBeLessThan(0);
      expect(value(e, P.BrowRightAngle)).toBe(-value(e, P.BrowLeftAngle));
    }
  });

  it("drops only the gaze term for a character without an iris", () => {
    const all = new Set(withBlush.parameters.map((p) => p.id));
    const full = defaultExpressions(all, []);
    expect(
      full.some((e) => e.parameters.some((t) => t.parameter === P.EyeballY)),
    ).toBe(true);
    all.delete(P.EyeballY);
    expect(defaultExpressions(all, [])).toEqual(
      full.map((e) => ({
        ...e,
        parameters: e.parameters.filter((t) => t.parameter !== P.EyeballY),
      })),
    );
  });
});

describe("the expressions of a drawn eye set", () => {
  const declared = new Set(rig({ extras: true }).parameters.map((p) => p.id));
  const withSets = (...ids: string[]) =>
    withEyeSets(defaultExpressions(declared, ids), ids);
  const byId = (list: IkiExpression[], id: string) =>
    list.find((e) => e.id === id);

  it("names the parameters and takes only plain identifiers", () => {
    expect(eyeSetParameter("squeeze")).toBe("ParamEyeSetSqueeze");
    expect(eyeSetParameter("surprised")).toBe("ParamEyeSetSurprised");
    for (const id of ["smile", "half_smile", "_x", "A1"]) {
      expect(isEyeSetExpressionId(id)).toBe(true);
    }
    for (const id of ["", "1a", "a b", "../x", "half-smile", "윙크", 3, null]) {
      expect(isEyeSetExpressionId(id)).toBe(false);
    }
  });

  it("leaves the declared list as it was without any set", () => {
    const list = withSets();
    expect(list.map((e) => e.id)).toEqual(EXPRESSIONS);
    for (const e of list) {
      expect(e.fadeIn).toBeUndefined();
      expect(e.fadeOut).toBeUndefined();
      expect(e.parameters.some((t) => /EyeSet/.test(t.parameter))).toBe(false);
    }
  });

  it("has no squeeze unless the list names it", () => {
    expect(byId(withSets("laugh", "surprised"), "squeeze")).toBeUndefined();
  });

  it("squeezes with its set and the old eyes shut, fading in 0.12 s and out in 0.2 s", () => {
    const e = byId(withSets("squeeze"), "squeeze")!;
    expect(e.parameters).toEqual([
      { parameter: P.EyeOpenLeft, value: 0, blend: "multiply" },
      { parameter: P.EyeOpenRight, value: 0, blend: "multiply" },
      { parameter: P.MouthForm, value: -0.55, blend: "add" },
      { parameter: "ParamEyeSetSqueeze", value: 1, blend: "overwrite" },
    ]);
    expect([e.fadeIn, e.fadeOut]).toEqual([0.12, 0.2]);
    expect(e.description).toContain("(>_<)");
  });

  it("gives an expression the term last and the fades only when its set is named", () => {
    const plain = withSets();
    for (const id of ["laugh", "surprised", "smile"]) {
      const without = byId(plain, id)!;
      const withSet = byId(withSets(id), id)!;
      expect(withSet.parameters).toEqual([
        ...without.parameters,
        { parameter: eyeSetParameter(id), value: 1, blend: "overwrite" },
      ]);
      expect([withSet.fadeIn, withSet.fadeOut]).toEqual([0.12, 0.2]);
      // Another expression's set gives it the quick fade in, not its terms or
      // a fade out.
      const other = byId(withSets("squeeze"), id)!;
      expect(other).toEqual({ ...without, fadeIn: 0.12 });
    }
  });

  it("gives every expression the quick fade in, and a fade out only to those carrying a set", () => {
    for (const e of withSets("squeeze", "laugh")) {
      expect(e.fadeIn).toBe(0.12);
      expect(e.fadeOut).toBe(
        ["squeeze", "laugh"].includes(e.id) ? 0.2 : undefined,
      );
    }
  });
});

describe("the Wave motion", () => {
  const rigOf = (f: ReturnType<typeof fullBody>) =>
    generateIkiFromLayerSet(f.layers, f.canvas, f.options);
  const posed = rigOf(fullBody({ arms: true, poses: true }));

  it("is declared only with the pose forearm", () => {
    expect(Object.keys(rig().motions!)).toEqual(MOTIONS);
    expect(Object.keys(rigOf(fullBody({ arms: true })).motions!)).toEqual(
      MOTIONS,
    );
    expect(Object.keys(posed.motions!)).toEqual([...MOTIONS, "Wave"]);
  });

  it("drops the Wave when one of its parameters is not declared", () => {
    const declared = new Set(posed.parameters.map((p) => p.id));
    expect(Object.keys(defaultMotions(declared))).toContain("Wave");
    for (const id of [P.ArmRight, P.ArmPoseRight, P.ArmPoseAngleRight]) {
      const without = new Set(declared);
      without.delete(id);
      expect(Object.keys(defaultMotions(without))).not.toContain("Wave");
    }
  });

  it("keys its curves back to rest, within range, each one smooth", () => {
    const [clip] = posed.motions!.Wave;
    expect(clip.curves.map((c) => c.parameter)).toEqual([
      P.ArmPoseRight,
      P.ArmRight,
      P.ArmPoseAngleRight,
      P.AngleY,
      P.AngleZ,
      P.BodyAngleZ,
    ]);
    for (const c of clip.curves) {
      expect(c.interpolation).toBeUndefined();
      const param = posed.parameters.find((p) => p.id === c.parameter)!;
      expect(c.keys[0]).toEqual([0, 0]);
      expect(c.keys.at(-1)).toEqual([clip.duration, 0]);
      for (const [, v] of c.keys) {
        expect(v).toBeGreaterThanOrEqual(param.min);
        expect(v).toBeLessThanOrEqual(param.max);
      }
    }
  });

  it("rocks the hand only while it is up", () => {
    const [clip] = posed.motions!.Wave;
    const [raise, , rock] = clip.curves;
    const [up, down] = raise.keys.filter(([, v]) => v === 1).map(([t]) => t);
    const peaks = rock.keys.filter(([, v]) => Math.abs(v) > 5).map(([t]) => t);
    expect(peaks.length).toBeGreaterThan(3);
    expect(Math.min(...peaks)).toBeGreaterThan(up);
    expect(Math.max(...peaks)).toBeLessThan(down);
  });
});

describe("the auto-rig's default loops", () => {
  const rigOf = (f: ReturnType<typeof fullBody>) =>
    generateIkiFromLayerSet(f.layers, f.canvas, f.options);
  const hero = rig();
  const loops = hero.loops!;
  const bare = generateIkiFromLayerSet(
    character().layers.filter(
      (l) => REQUIRED_ROLES.includes(l.role) || l.role === "mouth",
    ),
    CANVAS,
  );
  const bodiless = rig({}, (l) => l.role !== "body");
  const posed = rigOf(fullBody({ arms: true, poses: true }));
  const params = (clip: { curves: { parameter: string }[] }) =>
    clip.curves.map((c) => c.parameter);
  const curveOf = (group: string, parameter: string) =>
    loops[group][0].curves.find((c) => c.parameter === parameter)!;

  it("declares Listening, Thinking and Swaying, one described clip each, and no Idle", () => {
    expect(Object.keys(loops)).toEqual(LOOPS);
    for (const clips of Object.values(loops)) {
      expect(clips).toHaveLength(1);
      expect(clips[0].description!.trim()).not.toBe("");
    }
    expect(params(loops.Listening[0])).toEqual([P.AngleY, P.AngleZ]);
    expect(params(loops.Thinking[0])).toEqual([
      P.AngleX,
      P.AngleY,
      P.AngleZ,
      P.EyeballX,
      P.EyeballY,
    ]);
  });

  it("keeps every key in range and every curve seamless at a turning point", () => {
    for (const [group, clips] of Object.entries(loops)) {
      for (const clip of clips) {
        for (const c of clip.curves) {
          const param = hero.parameters.find((p) => p.id === c.parameter)!;
          const at = [group, c.parameter];
          expect([...at, c.keys[0][0]]).toEqual([...at, 0]);
          expect([...at, c.keys.at(-1)![0]]).toEqual([...at, clip.duration]);
          const rest = c.keys[0][1];
          expect([...at, c.keys.at(-1)![1]]).toEqual([...at, rest]);
          for (const [, v] of c.keys) {
            expect(v).toBeGreaterThanOrEqual(param.min);
            expect(v).toBeLessThanOrEqual(param.max);
          }
          if (c.keys.length >= 3) {
            const side = (v: number) => Math.sign(v - rest);
            const [near, far] = [c.keys[1][1], c.keys.at(-2)![1]];
            expect([...at, side(near)]).not.toEqual([...at, 0]);
            expect([...at, side(near)]).toEqual([...at, side(far)]);
          }
          expect(c.interpolation).toBeUndefined();
        }
      }
    }
  });

  it("animates the same parameters in every clip of a loop", () => {
    for (const clips of Object.values(loops)) {
      for (const clip of clips) {
        expect(params(clip)).toEqual(params(clips[0]));
      }
    }
  });

  it("tilts Listening to one side and has Thinking look up and aside", () => {
    const tilt = curveOf("Listening", P.AngleZ).keys.map(([, v]) => v);
    expect(tilt.every((v) => v !== 0)).toBe(true);
    expect(new Set(tilt.map(Math.sign)).size).toBe(1);
    const nod = curveOf("Listening", P.AngleY).keys.map(([, v]) => v);
    expect(Math.min(...nod)).toBeLessThan(0);
    expect(Math.min(...nod)).toBeGreaterThanOrEqual(-10);
    const values = (parameter: string) =>
      curveOf("Thinking", parameter).keys.map(([, v]) => v);
    for (const v of [...values(P.EyeballY), ...values(P.AngleY)])
      expect(v).toBeGreaterThan(0);
    const across = [...values(P.EyeballX), ...values(P.AngleX)];
    expect(across.every((v) => v !== 0)).toBe(true);
    expect(new Set(across.map(Math.sign)).size).toBe(1);
  });

  it("keeps Thinking's head curves on a face without an iris", () => {
    expect(Object.keys(bare.loops!)).toEqual(LOOPS);
    expect(params(bare.loops!.Thinking[0])).toEqual([
      P.AngleX,
      P.AngleY,
      P.AngleZ,
    ]);
  });

  it("drops a curve on an undeclared parameter from every clip, leaving the same set in each", () => {
    const declared = new Set(hero.parameters.map((p) => p.id));
    declared.delete(P.EyeballX);
    const without = defaultLoops(declared);
    for (const clips of Object.values(without)) {
      for (const clip of clips) {
        expect(params(clip)).not.toContain(P.EyeballX);
        expect(params(clip)).toEqual(params(clips[0]));
      }
    }
  });

  it("declares the same loops with arms and poses, and without a body all but its curves", () => {
    expect(posed.loops).toEqual(loops);
    expect(params(loops.Swaying[0])).toContain(P.BodyAngleZ);
    expect(bodiless.loops).toEqual(
      Object.fromEntries(
        Object.entries(loops).map(([group, clips]) => [
          group,
          clips.map((clip) => ({
            ...clip,
            curves: clip.curves.filter(
              (c) => !c.parameter.startsWith("ParamBody"),
            ),
          })),
        ]),
      ),
    );
  });

  it("validates: the parsed model keeps the generated loops", () => {
    for (const m of [hero, bare, bodiless, posed]) {
      expect(parseIkiModel(m).loops).toEqual(m.loops);
    }
  });
});
