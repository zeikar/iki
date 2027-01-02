import { describe, expect, it } from "vitest";
import {
  DEFAULT_FADE_SECONDS,
  DEFAULT_LOOP,
  type IkiMotionClip,
  type IkiMotionInterpolation,
  type IkiParameter,
  StandardParameter,
} from "@ikijs/format";
import { ClipPlayer, fadeWeights } from "../src/clip-player";
import { smoothstep } from "../src/math";

// --- Test harness ------------------------------------------------------------
// Times are dyadic fractions (1/16, 1/64, ...) wherever a test lands on a fade
// edge or a clip end, so float accumulation cannot move a frame across it, and
// a smoothstep of a dyadic fraction is itself exact.

function param(id: string, min = -100, max = 100, def = 0): IkiParameter {
  return { id, min, max, default: def };
}

/** Explicit zero fades: the clip cuts in and out. */
const CUT = { fadeIn: 0, fadeOut: 0 };

/**
 * A fade left out of `opts` is omitted from the clip, as the validator emits
 * it, and so is `interpolation` (it applies to every curve when given).
 */
function clip(
  curves: Record<string, [number, number][]>,
  opts: {
    duration: number;
    fadeIn?: number;
    fadeOut?: number;
    interpolation?: IkiMotionInterpolation;
  },
): IkiMotionClip {
  const { duration, interpolation, ...fades } = opts;
  return {
    description: "test clip",
    duration,
    ...fades,
    curves: Object.entries(curves).map(([parameter, keys]) => ({
      parameter,
      keys,
      ...(interpolation ? { interpolation } : {}),
    })),
  };
}

/**
 * Stands in for IkiMotion's frame: each step builds a fresh frame (pre-filled
 * with any upstream values), applies the player, and mirrors the writes into a
 * `displayed` store that clamps like ParameterStore and holds unwritten ids.
 */
function makeStage(
  motions: Record<string, IkiMotionClip[]> | undefined,
  params: IkiParameter[],
  loops?: Record<string, IkiMotionClip[]>,
) {
  const player = new ClipPlayer(motions, loops, params);
  const byId = new Map(params.map((p) => [p.id, p]));
  const clampTo = (id: string, v: number) => {
    const p = byId.get(id)!;
    return Math.min(p.max, Math.max(p.min, v));
  };
  const rest = (id: string) => clampTo(id, byId.get(id)!.default);
  const displayed = new Map<string, number>();
  const step = (dtS: number, upstream: Record<string, number> = {}) => {
    const frame = new Map(Object.entries(upstream));
    player.apply(dtS, frame, rest);
    for (const [id, v] of frame) displayed.set(id, clampTo(id, v));
    return frame;
  };
  /** Apply `count` frames of `dtS` and return the last one. */
  const run = (count: number, dtS: number) => {
    let frame = new Map<string, number>();
    for (let i = 0; i < count; i++) frame = step(dtS);
    return frame;
  };
  return { player, step, run, displayed };
}

/** {@link makeStage} for a model that declares only loops. */
function loopStage(
  loops: Record<string, IkiMotionClip[]>,
  params: IkiParameter[],
) {
  return makeStage(undefined, params, loops);
}

// --- fadeWeights -------------------------------------------------------------

describe("fadeWeights", () => {
  it("eases the fade-in from 0 to 1 over fadeIn", () => {
    const c = clip({ X: [[0, 1]] }, { duration: 2, fadeIn: 0.5, fadeOut: 0 });
    expect(fadeWeights(c, 0)).toEqual({ wIn: 0, wOut: 1 });
    expect(fadeWeights(c, 0.125)).toEqual({ wIn: 5 / 32, wOut: 1 });
    expect(fadeWeights(c, 0.25)).toEqual({ wIn: 0.5, wOut: 1 });
    expect(fadeWeights(c, 0.375)).toEqual({ wIn: 27 / 32, wOut: 1 });
    expect(fadeWeights(c, 0.5)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, 1)).toEqual({ wIn: 1, wOut: 1 });
  });

  it("eases the fade-out from 1 to 0 over the last fadeOut seconds", () => {
    const c = clip({ X: [[0, 1]] }, { duration: 2, fadeIn: 0, fadeOut: 0.5 });
    expect(fadeWeights(c, 1)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, 1.5)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, 1.625)).toEqual({ wIn: 1, wOut: 27 / 32 });
    expect(fadeWeights(c, 1.75)).toEqual({ wIn: 1, wOut: 0.5 });
    expect(fadeWeights(c, 1.875)).toEqual({ wIn: 1, wOut: 5 / 32 });
    expect(fadeWeights(c, 2)).toEqual({ wIn: 1, wOut: 0 });
  });

  it("clamps both weights outside [0, duration]", () => {
    const c = clip({ X: [[0, 1]] }, { duration: 2, fadeIn: 0.5, fadeOut: 0.5 });
    expect(fadeWeights(c, -1)).toEqual({ wIn: 0, wOut: 1 });
    expect(fadeWeights(c, 3)).toEqual({ wIn: 1, wOut: 0 });
  });

  it("gives 1 for a zero fade", () => {
    const c = clip({ X: [[0, 1]] }, { duration: 2, ...CUT });
    expect(fadeWeights(c, 0)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, 2)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, 3)).toEqual({ wIn: 1, wOut: 1 });
  });

  it("reads an absent fade as DEFAULT_FADE_SECONDS", () => {
    const d = DEFAULT_FADE_SECONDS;
    const duration = 4 * d;
    const c = clip({ X: [[0, 1]] }, { duration });
    expect(fadeWeights(c, 0)).toEqual({ wIn: 0, wOut: 1 });
    expect(fadeWeights(c, d / 2).wIn).toBe(0.5);
    expect(fadeWeights(c, d)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, duration - d)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, duration - d / 2).wOut).toBeCloseTo(0.5, 12);
    expect(fadeWeights(c, duration)).toEqual({ wIn: 1, wOut: 0 });
  });

  it("caps an absent fade at half a shorter clip's duration, so the clip starts at full fade-out weight and reaches full weight", () => {
    const duration = DEFAULT_FADE_SECONDS / 2;
    const c = clip({ X: [[0, 1]] }, { duration });
    // Each fade spans half the clip; they meet at the midpoint.
    expect(fadeWeights(c, 0)).toEqual({ wIn: 0, wOut: 1 });
    expect(fadeWeights(c, duration / 4).wIn).toBeCloseTo(0.5, 12);
    expect(fadeWeights(c, duration / 2)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, duration)).toEqual({ wIn: 1, wOut: 0 });
    // Either side alone absent takes the same cap.
    const fadeInOnly = clip({ X: [[0, 1]] }, { duration, fadeIn: 0 });
    expect(fadeWeights(fadeInOnly, duration / 2)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(fadeInOnly, (3 * duration) / 4).wOut).toBeCloseTo(
      0.5,
      12,
    );
  });

  it("reaches full weight at the midpoint of a 0.3 s clip with absent fades", () => {
    const c = clip({ X: [[0, 1]] }, { duration: 0.3 });
    expect(fadeWeights(c, 0.3 / 2)).toEqual({ wIn: 1, wOut: 1 });
  });

  it("splits a 0.6 s clip's absent fades into 0.3 s each", () => {
    const c = clip({ X: [[0, 1]] }, { duration: 0.6 });
    const fade = 0.6 / 2;
    expect(fadeWeights(c, fade / 2).wIn).toBeCloseTo(0.5, 12);
    expect(fadeWeights(c, fade)).toEqual({ wIn: 1, wOut: 1 });
    expect(fadeWeights(c, 0.6 - fade / 2).wOut).toBeCloseTo(0.5, 12);
  });

  it("keeps explicit fades as written, so overlapping ones still peak below 1", () => {
    const c = clip(
      { X: [[0, 1]] },
      { duration: 0.3, fadeIn: 0.3, fadeOut: 0.3 },
    );
    const { wIn, wOut } = fadeWeights(c, 0.3 / 2);
    expect(wIn).toBeCloseTo(0.5, 12);
    expect(wOut).toBeCloseTo(0.5, 12);
    expect(wIn * wOut).toBeLessThan(1);
  });
});

// --- ClipPlayer surface ------------------------------------------------------

describe("ClipPlayer surface", () => {
  const params = ["X", "Y", "Z", "W"].map((id) => param(id));

  it("reports every curve parameter once, loops first, in insertion order", () => {
    const player = new ClipPlayer(
      {
        Nod: [
          clip({ Y: [[0, 1]], Z: [[0, 1]] }, { duration: 1 }),
          clip({ X: [[0, 1]], W: [[0, 1]] }, { duration: 1 }),
        ],
      },
      { Idle: [clip({ X: [[0, 1]], Y: [[0, 1]] }, { duration: 1 })] },
      params,
    );
    expect(player.parameterIds).toEqual(["X", "Y", "Z", "W"]);

    const noIdle = new ClipPlayer(
      { Nod: [clip({ Z: [[0, 1]] }, { duration: 1 })] },
      undefined,
      params,
    );
    expect(noIdle.parameterIds).toEqual(["Z"]);

    const none = new ClipPlayer(undefined, undefined, params);
    expect(none.parameterIds).toEqual([]);
  });
});

// --- play --------------------------------------------------------------------

describe("ClipPlayer.play", () => {
  it("returns false for an undeclared group or a bad index, and starts nothing", () => {
    const { player, step } = makeStage(
      { Nod: [clip({ X: [[0, 5]] }, { duration: 1 })] },
      [param("X")],
    );
    expect(player.play("Shake", 0)).toBe(false);
    expect(player.play("toString", 0)).toBe(false);
    expect(player.play("Nod", -1)).toBe(false);
    expect(player.play("Nod", 1.5)).toBe(false);
    expect(player.play("Nod", 1)).toBe(false);
    expect(step(0.1).size).toBe(0);
  });

  it("returns true while another clip is running, and the new clip plays", () => {
    const { player, step } = makeStage(
      {
        Nod: [
          clip({ X: [[0, 5]] }, { duration: 1, ...CUT }),
          clip({ Z: [[0, 7]] }, { duration: 1, ...CUT }),
        ],
      },
      [param("X"), param("Z")],
    );
    expect(player.play("Nod", 0)).toBe(true);
    expect(step(0.25).get("X")).toBe(5);
    expect(player.play("Nod", 1)).toBe(true);
    expect(step(0.25).get("Z")).toBe(7);
  });
});

// --- One-shot and replace ----------------------------------------------------

describe("ClipPlayer one-shot", () => {
  it("(a) an id both clips hold at the same value stays put through the replace until the fade-out", () => {
    const { player, step, run } = makeStage(
      {
        Old: [
          clip({ X: [[0, 4]] }, { duration: 2, fadeIn: 0.25, fadeOut: 0.25 }),
        ],
        New: [
          clip({ X: [[0, 4]] }, { duration: 1, fadeIn: 0.25, fadeOut: 0.25 }),
        ],
      },
      [param("X", -10, 10, 1)],
    );
    player.play("Old", 0);
    step(0);
    expect(run(8, 1 / 16).get("X")).toBeCloseTo(4, 12);

    player.play("New", 0);
    expect(step(0).get("X")).toBeCloseTo(4, 12);
    // New's fade-out begins at t = 0.75.
    for (let k = 1; k <= 12; k++) {
      expect(step(1 / 16).get("X")).toBeCloseTo(4, 12);
    }
    // wOut = s(0.75), then s(0.5): eased, not 0.75 then 0.5 in a line.
    expect(step(1 / 16).get("X")).toBeCloseTo(1 + 3 * (27 / 32), 12); // t = 0.8125
    expect(step(1 / 16).get("X")).toBeCloseTo(1 + 3 * 0.5, 12); // t = 0.875
  });

  it("(b) a mid-clip replace keeps every frame-to-frame step within the slope and fade bound", () => {
    const dt = 1 / 64;
    const { player, step, displayed } = makeStage(
      {
        Old: [
          clip(
            {
              X: [
                [0, 0],
                [2, 8],
              ],
              Y: [[0, 6]],
            },
            { duration: 2, fadeIn: 0.5, fadeOut: 0.5 },
          ),
        ],
        New: [
          clip(
            {
              X: [
                [0, -8],
                [2, 0],
              ],
            },
            { duration: 2, fadeIn: 0.5, fadeOut: 0.5 },
          ),
        ],
      },
      [param("X", -8, 8), param("Y", -8, 8)],
    );
    // The eased two-key curve's steepest slope, 1.5 × 8/2 s, plus the whole
    // 16-wide value span over each 0.5 s fade at smoothstep's steepest, 1.5×.
    const bound = dt * (1.5 * 4 + (1.5 * 16) / 0.5 + (1.5 * 16) / 0.5) + 1e-9;
    const xs: number[] = [];
    const ys: number[] = [];
    const record = (frameDt: number) => {
      step(frameDt);
      xs.push(displayed.get("X")!);
      ys.push(displayed.get("Y")!);
    };

    player.play("Old", 0);
    record(0);
    for (let k = 0; k < 64; k++) record(dt); // Old at t = 1: X = 4, Y = 6
    expect(xs.at(-1)).toBeCloseTo(4, 12);
    player.play("New", 0);
    for (let k = 0; k < 160; k++) record(dt); // past New's end

    for (const series of [xs, ys]) {
      for (let i = 1; i < series.length; i++) {
        expect(Math.abs(series[i] - series[i - 1])).toBeLessThanOrEqual(bound);
      }
    }
    expect(xs.at(-1)).toBe(0);
    expect(ys.at(-1)).toBe(0);
  });

  it.each([
    ["short fades", { fadeIn: 0.125, fadeOut: 0.125 }],
    ["fadeOut == duration", { fadeIn: 0.25, fadeOut: 1 }],
    ["fadeIn == duration", { fadeIn: 1, fadeOut: 0.25 }],
    ["overlapping fades", { fadeIn: 0.75, fadeOut: 0.75 }],
    ["default fades", {}],
    // Both absent fades are capped at half this clip's duration.
    [
      "default fades on a clip shorter than them",
      { duration: DEFAULT_FADE_SECONDS / 2 },
    ],
  ])(
    "a zero-dt apply right after a replace writes the old clip's displayed pose (%s)",
    (_, fades) => {
      const { player, step, run, displayed } = makeStage(
        {
          Old: [
            clip(
              {
                X: [
                  [0, 0],
                  [1, 8],
                ],
                Y: [[0, -5]],
              },
              { duration: 1, fadeIn: 0.25, fadeOut: 0.25 },
            ),
          ],
          New: [clip({ X: [[0, -6]], Z: [[0, 9]] }, { duration: 1, ...fades })],
        },
        [param("X", -10, 10), param("Y", -10, 10), param("Z", -10, 10, 3)],
      );
      player.play("Old", 0);
      step(0);
      run(6, 1 / 16); // t = 0.375: X = 8 · s(0.375) on the eased curve, Y = -5
      const oldX = 8 * smoothstep(0.375);
      expect(displayed.get("X")).toBeCloseTo(oldX, 12);
      expect(displayed.get("Y")).toBeCloseTo(-5, 12);

      player.play("New", 0);
      const frame = step(0);
      expect(frame.get("X")).toBeCloseTo(oldX, 12);
      expect(frame.get("Y")).toBeCloseTo(-5, 12);
      expect(frame.get("Z")).toBeCloseTo(3, 12); // New's own id starts at base
    },
  );

  it("(c) an id only the old clip animated eases to base over fadeIn, is written at base once, then never again", () => {
    const { player, step, run } = makeStage(
      {
        Old: [
          clip(
            { X: [[0, 2]], Y: [[0, 6]] },
            { duration: 4, fadeIn: 0.25, fadeOut: 0.25 },
          ),
        ],
        // fadeIn + fadeOut <= duration: the fades do not overlap.
        New: [
          clip({ X: [[0, -2]] }, { duration: 2, fadeIn: 0.5, fadeOut: 0.5 }),
        ],
      },
      [param("X", -10, 10), param("Y", -10, 10, 1)],
    );
    player.play("Old", 0);
    step(0);
    expect(run(16, 1 / 16).get("Y")).toBeCloseTo(6, 12);

    player.play("New", 0);
    for (let k = 0; k < 32; k++) {
      const t = k / 64;
      const frame = step(k === 0 ? 0 : 1 / 64);
      expect(frame.get("Y")).toBeCloseTo(
        1 + (6 - 1) * (1 - smoothstep(t / 0.5)),
        12,
      );
    }
    expect(step(1 / 64).get("Y")).toBeCloseTo(1, 12); // t = 0.5: base, once
    for (let k = 0; k < 120; k++) {
      expect(step(1 / 64).has("Y")).toBe(false); // through New's end and past it
    }
  });

  it("(d) an old-only output under a full-length fade-in falls continuously to base, with no jump at the end", () => {
    const dt = 1 / 64;
    const { player, step } = makeStage(
      {
        Old: [clip({ Y: [[0, 10]] }, { duration: 4, ...CUT })],
        New: [clip({ X: [[0, 5]] }, { duration: 1, fadeIn: 1, fadeOut: 0.5 })],
      },
      [param("X", -20, 20), param("Y", -20, 20)],
    );
    player.play("Old", 0);
    step(0);
    expect(step(1 / 16).get("Y")).toBe(10);

    player.play("New", 0);
    // Y = lerp(0, 10, (1 - wIn) * wOut); its steepest slope is just under
    // 20/s, near t = 0.59, where both eased weights fall at once.
    const bound = dt * 20 + 1e-9;
    let prev = 10;
    for (let k = 0; k < 64; k++) {
      const t = k * dt;
      const y = step(k === 0 ? 0 : dt).get("Y")!;
      expect(y).toBeCloseTo(
        10 * (1 - smoothstep(t)) * smoothstep((1 - t) / 0.5),
        12,
      );
      expect(Math.abs(y - prev)).toBeLessThanOrEqual(bound);
      prev = y;
    }
    const end = step(dt); // t = 1
    expect(end.get("Y")).toBe(0);
    expect(Math.abs(prev)).toBeLessThanOrEqual(bound);
    for (let k = 0; k < 10; k++) {
      const frame = step(dt);
      expect(frame.has("Y")).toBe(false);
      expect(frame.has("X")).toBe(false);
    }
  });

  it("(e) replaying the running clip restarts it from t = 0, continuously, in one slot", () => {
    const { player, step, run } = makeStage(
      {
        Nod: [
          clip(
            {
              X: [
                [0, 0],
                [2, 8],
              ],
            },
            { duration: 2, fadeIn: 0.5, fadeOut: 0.5 },
          ),
        ],
      },
      [param("X", -10, 10)],
    );
    player.play("Nod", 0);
    step(0);
    expect(run(16, 1 / 16).get("X")).toBeCloseTo(4, 12); // t = 1

    expect(player.play("Nod", 0)).toBe(true);
    expect(step(0).get("X")).toBeCloseTo(4, 12);
    // One copy from t = 0: lerp(0, lerp(4, sample, wIn), wOut) every frame. The
    // first play would have ended 1 s after the replay; this one runs 2 s.
    for (let k = 1; k < 32; k++) {
      const t = k / 16;
      const wIn = smoothstep(t / 0.5);
      const wOut = smoothstep((2 - t) / 0.5);
      const s = 8 * smoothstep(t / 2); // the eased two-key curve
      expect(step(1 / 16).get("X")).toBeCloseTo((4 + (s - 4) * wIn) * wOut, 12);
    }
    expect(step(1 / 16).get("X")).toBe(0); // t = 2: the end frame
    expect(step(1 / 16).has("X")).toBe(false);
  });

  it("(f) a plain one-shot writes lerp(base, sample, wIn * wOut), peaking below 1 when the fades overlap", () => {
    // fadeIn + fadeOut = 1.25 > duration: the clip never reaches full weight.
    const c = clip(
      {
        X: [[0, 10]],
        Y: [
          [0, -4],
          [1, 12],
        ],
      },
      { duration: 1, fadeIn: 0.625, fadeOut: 0.625 },
    );
    const { player, step } = makeStage({ Nod: [c] }, [
      param("X", -100, 100, 2),
      param("Y", -100, 100, 1),
    ]);
    player.play("Nod", 0);
    let peak = -Infinity;
    for (let k = 0; k < 16; k++) {
      const t = k / 16;
      const frame = step(k === 0 ? 0 : 1 / 16);
      const w = smoothstep(t / 0.625) * smoothstep((1 - t) / 0.625);
      const y = -4 + 16 * smoothstep(t); // the eased two-key curve
      expect(frame.get("X")).toBeCloseTo(2 + (10 - 2) * w, 12);
      expect(frame.get("Y")).toBeCloseTo(1 + (y - 1) * w, 12);
      peak = Math.max(peak, frame.get("X")!);
    }
    expect(peak).toBeLessThan(10);
  });

  it("fades a clip with absent fades in and out over DEFAULT_FADE_SECONDS", () => {
    const d = DEFAULT_FADE_SECONDS;
    const { player, step } = makeStage(
      { Nod: [clip({ X: [[0, 8]] }, { duration: 4 * d })] },
      [param("X")],
    );
    player.play("Nod", 0);
    expect(step(0).get("X")).toBe(0);
    expect(step(d / 2).get("X")).toBeCloseTo(4, 12); // half of the default
    expect(step(d / 2).get("X")).toBeCloseTo(8, 12);
    expect(step(2 * d).get("X")).toBeCloseTo(8, 12); // the fade-out starts
    expect(step(d / 2).get("X")).toBeCloseTo(4, 12);
    // Past the end (summed steps of a tuned default need not land on it
    // exactly): base, once, then nothing.
    expect(step(d).get("X")).toBe(0);
    expect(step(d).has("X")).toBe(false);
  });

  it("plays a clip shorter than both default fades at full value at its midpoint", () => {
    const { player, step } = makeStage(
      { Nod: [clip({ X: [[0, 8]] }, { duration: 0.3 })] },
      [param("X")],
    );
    player.play("Nod", 0);
    expect(step(0).get("X")).toBe(0);
    expect(step(0.3 / 2).get("X")).toBeCloseTo(8, 12);
  });

  it("fades a replaced clip whose output was past the max from the max, not the raw value", () => {
    const { player, step, run } = makeStage(
      {
        Old: [clip({ X: [[0, 0]] }, { duration: 4, fadeIn: 0.5, fadeOut: 0 })],
        New: [
          clip({ X: [[0, 0]] }, { duration: 2, fadeIn: 0.5, fadeOut: 0.5 }),
        ],
      },
      [param("X", -10, 10)],
    );
    // The first frame of Old's fade-in is still its base, which is past the max.
    player.play("Old", 0);
    expect(step(0, { X: 15 }).get("X")).toBe(15);

    player.play("New", 0);
    expect(step(0).get("X")).toBe(10);
    expect(run(4, 1 / 16).get("X")).toBeCloseTo(5, 12); // t = 0.25: w = 0.5 of 10, not of 15
  });

  it("fades a curve keyed past its max in and out as one keyed at the max", () => {
    const play = (key: number) => {
      const { player, step } = makeStage(
        {
          Nod: [
            clip(
              { X: [[0, key]] },
              { duration: 1, fadeIn: 0.25, fadeOut: 0.5 },
            ),
          ],
        },
        [param("X", -20, 20)],
      );
      player.play("Nod", 0);
      return Array.from({ length: 18 }, () => step(1 / 16).get("X"));
    };
    expect(play(100)).toEqual(play(20));
  });

  it("cuts to an incoming clip's own output on the next apply when its fadeIn is zero", () => {
    const { player, step } = makeStage(
      {
        Old: [clip({ X: [[0, 8]], Y: [[0, 6]] }, { duration: 4, ...CUT })],
        New: [clip({ X: [[0, -3]] }, { duration: 1, fadeIn: 0, fadeOut: 0.5 })],
      },
      [param("X", -10, 10), param("Y", -10, 10, 2)],
    );
    player.play("Old", 0);
    step(0);
    expect(step(1 / 16).get("X")).toBe(8);

    player.play("New", 0);
    const frame = step(1 / 16);
    expect(frame.get("X")).toBe(-3);
    expect(frame.get("Y")).toBeCloseTo(2, 12); // the old-only id, at base once
    expect(step(1 / 16).has("Y")).toBe(false);
  });

  it("cuts a clip's own ids to base on its end frame when its fadeOut is zero", () => {
    const { player, step, run } = makeStage(
      {
        Nod: [
          clip({ X: [[0, 8]] }, { duration: 0.5, fadeIn: 0.125, fadeOut: 0 }),
        ],
      },
      [param("X", -10, 10, 1)],
    );
    player.play("Nod", 0);
    step(0);
    expect(run(7, 1 / 16).get("X")).toBe(8); // t = 0.4375, full weight
    expect(step(1 / 16).get("X")).toBe(1); // t = 0.5
    expect(step(1 / 16).has("X")).toBe(false);
  });

  it("fades from the pose on screen when a second play lands before the next apply", () => {
    const { player, step, run } = makeStage(
      {
        Old: [clip({ Y: [[0, 6]] }, { duration: 4, ...CUT })],
        A: [clip({ X: [[0, 2]] }, { duration: 1, fadeIn: 0.5, fadeOut: 0 })],
        B: [clip({ X: [[0, -2]] }, { duration: 1, fadeIn: 0.5, fadeOut: 0 })],
      },
      [param("X", -10, 10), param("Y", -10, 10, 1)],
    );
    player.play("Old", 0);
    expect(step(0).get("Y")).toBe(6);

    // A never applies, so the screen still shows Old's Y when B starts.
    player.play("A", 0);
    player.play("B", 0);
    expect(step(0).get("Y")).toBeCloseTo(6, 12);
    expect(run(4, 1 / 16).get("Y")).toBeCloseTo(1 + 5 * 0.5, 12); // t = 0.25: s(0.5)
    expect(run(4, 1 / 16).get("Y")).toBeCloseTo(1, 12); // t = 0.5: base, once
    expect(step(1 / 16).has("Y")).toBe(false);
  });
});

// --- apply -------------------------------------------------------------------

describe("ClipPlayer.apply", () => {
  const motions = {
    Nod: [clip({ X: [[0, 10]] }, { duration: 4, fadeIn: 1, fadeOut: 1 })],
  };

  it("blends a one-shot from the frame value when one is present, else from rest", () => {
    const upstream = makeStage(motions, [param("X", -100, 100, 4)]);
    upstream.player.play("Nod", 0);
    expect(upstream.step(0.5, { X: 2 }).get("X")).toBe(6); // 2 + (10 - 2) * s(0.5)

    const fromRest = makeStage(motions, [param("X", -100, 100, 4)]);
    fromRest.player.play("Nod", 0);
    expect(fromRest.step(0.5).get("X")).toBe(7); // 4 + (10 - 4) * 0.5
  });

  it("writes base on the end frame and leaves the id alone afterwards", () => {
    const short = {
      Nod: [
        clip({ X: [[0, 10]] }, { duration: 0.5, fadeIn: 0.125, fadeOut: 0.25 }),
      ],
    };
    const fromRest = makeStage(short, [param("X", -100, 100, 3)]);
    fromRest.player.play("Nod", 0);
    fromRest.step(0);
    // t = 7/16: wOut = s(0.25) = 5/32, so 3 + (10 - 3) * 5/32.
    expect(fromRest.run(7, 1 / 16).get("X")).toBe(3 + 35 / 32);
    expect(fromRest.step(1 / 16).get("X")).toBe(3);
    for (let k = 0; k < 5; k++) {
      expect(fromRest.step(1 / 16).has("X")).toBe(false);
    }

    const upstream = makeStage(short, [param("X", -100, 100, 3)]);
    upstream.player.play("Nod", 0);
    upstream.step(0, { X: -2 });
    for (let k = 0; k < 6; k++) upstream.step(1 / 16, { X: -2 });
    expect(upstream.step(1 / 16, { X: -2 }).get("X")).toBe(-2 + 12 * (5 / 32));
    expect(upstream.step(1 / 16, { X: -2 }).get("X")).toBe(-2);
    for (let k = 0; k < 5; k++) {
      expect(upstream.step(1 / 16, { X: -2 }).get("X")).toBe(-2);
    }
  });

  it("samples a curve without interpolation smooth, and one marked linear in a straight line", () => {
    const keys: [number, number][] = [
      [0, 0],
      [1, 8],
    ];
    const { player, step, run } = makeStage(
      {
        Nod: [
          {
            description: "test clip",
            duration: 2,
            ...CUT,
            curves: [
              { parameter: "X", keys },
              { parameter: "Y", keys, interpolation: "linear" },
              { parameter: "Z", keys, interpolation: "smooth" },
            ],
          },
        ],
      },
      [param("X"), param("Y"), param("Z")],
    );
    player.play("Nod", 0);
    step(0);
    const quarter = run(4, 1 / 16); // t = 0.25
    expect(quarter.get("X")).toBe(8 * (5 / 32)); // 8 · s(0.25)
    expect(quarter.get("Y")).toBe(2);
    expect(quarter.get("Z")).toBe(8 * (5 / 32));
  });

  it("loops a two-clip Idle group clip 0 -> clip 1 -> clip 0, at full weight", () => {
    // The fades would start each clip at 0; the loop ignores them.
    const { step } = loopStage(
      {
        Idle: [
          clip({ X: [[0, 1]] }, { duration: 1, fadeIn: 0.5, fadeOut: 0.5 }),
          clip({ X: [[0, 2]] }, { duration: 1, fadeIn: 0.5, fadeOut: 0.5 }),
        ],
      },
      [param("X")],
    );
    const xs = [step(0).get("X")];
    for (let k = 0; k < 5; k++) xs.push(step(0.5).get("X"));
    expect(xs).toEqual([1, 1, 2, 2, 1, 1]);
  });

  it("lands every 100 ms update in the right one of two 30 ms Idle clips", () => {
    const { step } = loopStage(
      {
        Idle: [
          clip({ X: [[0, 1]] }, { duration: 0.03 }),
          clip({ X: [[0, 2]] }, { duration: 0.03 }),
        ],
      },
      [param("X")],
    );
    // Start 5 ms in so no update lands exactly on a clip edge, where float
    // rounding may pick either side.
    let elapsedMs = 5;
    const seen = new Set<number>();
    expect(step(0.005).get("X")).toBe(1);
    for (let k = 0; k < 30; k++) {
      elapsedMs += 100;
      const x = step(0.1).get("X")!;
      expect(x).toBe(elapsedMs % 60 < 30 ? 1 : 2);
      seen.add(x);
    }
    expect([...seen].sort()).toEqual([1, 2]);
  });

  it("samples the analytic phase of 1 µs Idle clips under 100 ms updates", () => {
    // 100 ms is 50 000 whole loops. The walk is capped at one pass, so without
    // the modulo the loop would land in the wrong clip at the wrong phase.
    const { step } = loopStage(
      {
        Idle: [
          clip(
            {
              X: [
                [0, 0],
                [1e-6, 1],
              ],
            },
            { duration: 1e-6, interpolation: "linear" },
          ),
          clip(
            {
              X: [
                [0, 2],
                [1e-6, 3],
              ],
            },
            { duration: 1e-6, interpolation: "linear" },
          ),
        ],
      },
      [param("X")],
    );
    let elapsedNs = 0;
    const expected = () => {
      const phase = elapsedNs % 2000;
      return phase < 1000 ? phase / 1000 : 2 + (phase - 1000) / 1000;
    };
    for (const dtNs of [250, 1e8, 1e8, 1e8 + 1500, 1e8, 1e8 + 500, 1e8 + 250]) {
      elapsedNs += dtNs;
      expect(step(dtNs / 1e9).get("X")).toBeCloseTo(expected(), 6);
    }
  });

  it("hands a one-shot over the Idle layer back to the loop after it ends", () => {
    const { player, step, run } = makeStage(
      {
        Wave: [
          clip(
            { X: [[0, 9]] },
            { duration: 0.5, fadeIn: 0.125, fadeOut: 0.125 },
          ),
        ],
      },
      [param("X")],
      {
        Idle: [
          clip(
            {
              X: [
                [0, 0],
                [1, 4],
              ],
            },
            { duration: 1, interpolation: "linear" },
          ),
        ],
      },
    );
    const idleX = (loopT: number) => 4 * (loopT % 1);
    step(0);
    expect(run(4, 1 / 16).get("X")).toBe(idleX(0.25));

    player.play("Wave", 0);
    let loopT = 0.25;
    for (let k = 1; k < 8; k++) {
      loopT += 1 / 16;
      const t = k / 16;
      const w = smoothstep(t / 0.125) * smoothstep((0.5 - t) / 0.125);
      const base = idleX(loopT);
      expect(step(1 / 16).get("X")).toBeCloseTo(base + (9 - base) * w, 12);
    }
    loopT += 1 / 16;
    expect(step(1 / 16).get("X")).toBe(idleX(loopT)); // the end frame
    for (let k = 0; k < 20; k++) {
      loopT += 1 / 16;
      expect(step(1 / 16).get("X")).toBe(idleX(loopT));
    }
  });

  it("does not play a loop's clips one-shot", () => {
    const { player } = loopStage(
      { Idle: [clip({ X: [[0, 1]] }, { duration: 1 })] },
      [param("X")],
    );
    expect(player.play("Idle", 0)).toBe(false);
    expect(player.active()).toBeNull();
  });

  it("eases an id only the replaced clip held toward the Idle loop's moving base", () => {
    const dt = 1 / 64;
    const { player, step, run, displayed } = makeStage(
      {
        Old: [clip({ Y: [[0, 10]] }, { duration: 4, ...CUT })],
        New: [
          clip({ X: [[0, 3]] }, { duration: 2, fadeIn: 0.5, fadeOut: 0.5 }),
        ],
      },
      [param("X", -20, 20), param("Y", -20, 20)],
      {
        // Y climbs 4/s under everything.
        Idle: [
          clip(
            {
              Y: [
                [0, 0],
                [2, 8],
              ],
            },
            { duration: 2, interpolation: "linear" },
          ),
        ],
      },
    );
    const loopY = (loopT: number) => 4 * loopT; // loopT stays below 2
    step(0);
    player.play("Old", 0);
    expect(run(16, dt).get("Y")).toBe(10); // the loop is at 0.25

    player.play("New", 0);
    // Y = lerp(loop, 10, 1 - wIn): the loop's slope plus the 10-wide gap over
    // fadeIn at smoothstep's steepest, 1.5×.
    const bound = dt * (4 + (1.5 * 10) / 0.5) + 1e-9;
    let prev = displayed.get("Y")!;
    let loopT = 0.25;
    for (let k = 0; k <= 32; k++) {
      if (k > 0) loopT += dt;
      const t = k * dt;
      const y = step(k === 0 ? 0 : dt).get("Y")!;
      const base = loopY(loopT);
      expect(y).toBeCloseTo(base + (10 - base) * (1 - smoothstep(t / 0.5)), 12);
      expect(Math.abs(y - prev)).toBeLessThanOrEqual(bound);
      prev = y;
    }
    // At t = 0.5 Y meets the loop where it is now (3), not where it was (1).
    expect(prev).toBeCloseTo(3, 12);
    for (let k = 0; k < 64; k++) {
      loopT += dt;
      const y = step(dt).get("Y")!;
      expect(y).toBe(loopY(loopT));
      expect(Math.abs(y - prev)).toBeLessThanOrEqual(bound);
      prev = y;
    }
  });
});

// --- Loops: switching, ownership, fades --------------------------------------

const { AngleX, AngleY, AngleZ, EyeballX, EyeballY } = StandardParameter;
const HEAD = [AngleX, AngleY, AngleZ, EyeballX, EyeballY];

/**
 * {@link makeStage} for loops, seeding the frame as IkiMotion will: before
 * each apply, an IdleMotion-like value for each head or gaze id the player
 * says the active loop does not own (moving 1/8 per apply), nothing for an
 * owned one. `idle(id, n)` is that value on apply `n`, counting from 0.
 */
function headStage(
  loops: Record<string, IkiMotionClip[]>,
  extraIds: string[] = [],
) {
  const stage = loopStage(
    loops,
    [...HEAD, ...extraIds].map((id) => param(id)),
  );
  let n = 0;
  const idle = (id: string, at: number) => 2 * (HEAD.indexOf(id) + 1) + at / 8;
  const tick = (dtS: number, upstream: Record<string, number> = {}) => {
    const seed = { ...upstream };
    for (const id of HEAD) {
      if (!stage.player.loopOwns(id)) seed[id] = idle(id, n);
    }
    n++;
    return stage.step(dtS, seed);
  };
  return { ...stage, tick, idle };
}

const DT = 1 / 64;

describe("ClipPlayer loops", () => {
  const params = ["X", "Y", AngleX].map((id) => param(id));
  const Thinking = (fades = {}) => [
    clip({ [AngleX]: [[0, 10]] }, { duration: 1, ...fades }),
  ];

  it("starts on Idle, with and without a declared Idle loop", () => {
    const bare = new ClipPlayer(undefined, undefined, params);
    expect(bare.activeLoop()).toBe("Idle");
    const declared = new ClipPlayer(
      undefined,
      { Idle: [clip({ X: [[0, 1]] }, { duration: 1 })] },
      params,
    );
    expect(declared.activeLoop()).toBe("Idle");
  });

  it("refuses an undeclared name and changes nothing", () => {
    const player = new ClipPlayer(undefined, { Thinking: Thinking() }, params);
    expect(player.setLoop("Thinking")).toBe(true);
    expect(player.setLoop("Nope")).toBe(false);
    expect(player.setLoop("toString")).toBe(false);
    expect(player.activeLoop()).toBe("Thinking");
    expect(player.loopOwns(AngleX)).toBe(true);
  });

  it("accepts Idle without a declared Idle loop, back from another loop", () => {
    const player = new ClipPlayer(undefined, { Thinking: Thinking() }, params);
    expect(player.setLoop("Idle")).toBe(true);
    expect(player.setLoop("Thinking")).toBe(true);
    expect(player.setLoop("Idle")).toBe(true);
    expect(player.activeLoop()).toBe("Idle");
  });

  it("reports a request at once, before any apply", () => {
    const player = new ClipPlayer(undefined, { Thinking: Thinking() }, params);
    player.setLoop("Thinking");
    expect(player.activeLoop()).toBe("Thinking");
  });

  it("starts a loop requested before the first apply at full weight", () => {
    const { player, step } = loopStage(
      {
        Thinking: Thinking(),
      },
      params,
    );
    player.setLoop("Thinking");
    expect(step(0).get(AngleX)).toBe(10);
    expect(player.loopEasing(AngleX)).toBe(false);
  });

  it("applyLoop returns true only on the apply that resolves a switch", () => {
    const player = new ClipPlayer(
      undefined,
      { Thinking: Thinking(), Listening: Thinking() },
      params,
    );
    const frame = new Map<string, number>();
    const apply = () => player.applyLoop(0.016, frame, () => 0);
    player.setLoop("Thinking");
    // The first apply enters the requested loop; it is no switch.
    expect(apply()).toBe(false);
    expect(apply()).toBe(false);
    player.setLoop("Listening");
    expect(apply()).toBe(true);
    expect(apply()).toBe(false);
    // A request replaced before the apply has no effect at all.
    player.setLoop("Thinking");
    player.setLoop("Listening");
    expect(apply()).toBe(false);
    player.setLoop("Idle");
    player.setLoop("Listening");
    expect(apply()).toBe(false);
    player.setLoop("Idle");
    expect(apply()).toBe(true);
  });

  it("owns the head and gaze ids of the active loop's curve set, from the request", () => {
    const { player, tick } = headStage(
      {
        Look: [
          clip(
            { [AngleX]: [[0, 1]], [EyeballY]: [[0, 1]], Brow: [[0, 1]] },
            { duration: 1 },
          ),
        ],
      },
      ["Brow"],
    );
    for (const id of [...HEAD, "Brow", "Unknown"]) {
      expect(player.loopOwns(id)).toBe(false); // the procedural Idle owns none
    }
    tick(0);
    player.setLoop("Look");
    // Before the apply that resolves the switch.
    expect(HEAD.filter((id) => player.loopOwns(id))).toEqual([
      AngleX,
      EyeballY,
    ]);
    expect(player.loopOwns("Brow")).toBe(false); // outside the five
    player.setLoop("Idle");
    expect(HEAD.some((id) => player.loopOwns(id))).toBe(false);
  });

  it("applies only the last of several requests made between two applies", () => {
    // A ramp, so the clip clock carrying on shows in every write.
    const loops = () => ({
      A: [
        clip(
          {
            X: [
              [0, 0],
              [2, 8],
            ],
          },
          { duration: 2, fadeIn: 0.5 },
        ),
      ],
      B: [clip({ X: [[0, -4]] }, { duration: 1, fadeIn: 0.5 })],
    });
    const asked = loopStage(loops(), [param("X")]);
    const twin = loopStage(loops(), [param("X")]);
    for (const stage of [asked, twin]) {
      stage.player.setLoop("A");
      stage.step(0);
      for (let k = 0; k < 40; k++) stage.step(DT);
    }
    // A -> B -> A before an apply: no switch, so the clock and pose carry on.
    asked.player.setLoop("B");
    asked.player.setLoop("A");
    for (let k = 0; k < 40; k++) {
      expect(asked.step(DT).get("X")).toBe(twin.step(DT).get("X"));
      expect(asked.player.loopEasing("X")).toBe(false);
    }
  });

  it("times a switch by a first-clip fadeIn longer than the clip, while the loop wraps under it", () => {
    const { player, step, displayed } = loopStage(
      {
        Old: [clip({ X: [[0, 0]] }, { duration: 1 })],
        New: [clip({ X: [[0, 8]] }, { duration: 0.25, fadeIn: 1 })],
      },
      [param("X", -8, 8)],
    );
    player.setLoop("Old");
    step(0);
    player.setLoop("New");
    step(0);
    for (let k = 1; k <= 32; k++) step(DT); // t = 0.5, two wraps in
    expect(displayed.get("X")).toBeCloseTo(8 * smoothstep(0.5), 12);
    expect(player.loopEasing("X")).toBe(true);
    for (let k = 33; k <= 65; k++) step(DT);
    expect(displayed.get("X")).toBeCloseTo(8, 12);
    expect(player.loopEasing("X")).toBe(false);
  });

  describe("loop to loop", () => {
    const loops = () => ({
      Old: [
        clip(
          {
            X: [
              [0, 0],
              [2, 8],
            ],
            Y: [[0, 6]],
          },
          { duration: 2, fadeIn: 0.5, fadeOut: 0.5 },
        ),
      ],
      New: [
        clip(
          {
            X: [
              [0, -8],
              [2, 0],
            ],
          },
          { duration: 2, fadeIn: 0.5, fadeOut: 0.5 },
        ),
      ],
    });

    it("writes the old pose first, steps within the slope and fade bound, then the new sample; an old-only id eases to base, is written once, then never", () => {
      const { player, step, displayed } = loopStage(loops(), [
        param("X", -8, 8),
        param("Y", -8, 8),
      ]);
      // The eased two-key curve's steepest slope, 1.5 × 8/2 s, plus the
      // 16-wide span over the 0.5 s fade at smoothstep's steepest.
      const bound = DT * (1.5 * 4 + (1.5 * 16) / 0.5) + 1e-9;
      player.setLoop("Old");
      step(0);
      for (let k = 0; k < 64; k++) step(DT); // Old at t = 1: X = 4, Y = 6
      const before = { X: displayed.get("X")!, Y: displayed.get("Y")! };
      expect(before.X).toBeCloseTo(4, 12);

      player.setLoop("New");
      const first = step(0);
      expect(first.get("X")).toBe(before.X);
      expect(first.get("Y")).toBe(before.Y);
      let prevX = before.X;
      let yWrites = 0;
      for (let k = 1; k <= 120; k++) {
        // Short of New's own wrap at t = 2.
        const frame = step(DT);
        const t = k * DT;
        const x = frame.get("X")!;
        expect(Math.abs(x - prevX)).toBeLessThanOrEqual(bound);
        prevX = x;
        if (t < 0.5) {
          expect(frame.get("Y")).toBeCloseTo(6 * (1 - smoothstep(t / 0.5)), 12);
        }
        if (frame.has("Y")) yWrites++;
        if (t >= 0.5) {
          expect(x).toBeCloseTo(-8 + 8 * smoothstep(t / 2), 12); // New's sample
        }
      }
      expect(yWrites).toBe(32); // k = 1..32: the last one at base
      expect(step(DT).has("Y")).toBe(false);
      expect(displayed.get("Y")).toBe(0);
    });
  });

  describe("a switch back to a landed hand-back", () => {
    it("starts AngleX from the hand-back's last write, every step bounded", () => {
      const { player, tick } = headStage({
        Thinking: Thinking({ fadeOut: 0.25 }),
        Wiggle: [clip({ [AngleX]: [[0, -10]] }, { duration: 1, fadeIn: 0.5 })],
      });
      player.setLoop("Thinking");
      tick(0);
      for (let k = 0; k < 8; k++) tick(DT);
      player.setLoop("Idle");
      tick(0);
      let landing = tick(DT);
      for (let k = 1; k < 16; k++) landing = tick(DT); // t = 0.25: lands
      expect(player.loopEasing(AngleX)).toBe(false);
      const lastWrite = landing.get(AngleX)!;

      player.setLoop("Wiggle");
      const bound = DT * ((1.5 * 20) / 0.5) + 1e-9;
      let prev = lastWrite;
      expect(tick(0).get(AngleX)).toBe(lastWrite);
      for (let k = 1; k <= 40; k++) {
        const x = tick(DT).get(AngleX)!;
        expect(Math.abs(x - prev)).toBeLessThanOrEqual(bound);
        prev = x;
      }
      expect(prev).toBe(-10);
    });
  });

  describe("timing", () => {
    const A = clip({ X: [[0, 0]] }, { duration: 1, ...CUT });

    it("runs an absent fadeIn for DEFAULT_FADE_SECONDS while a 0.1 s loop wraps under it", () => {
      const { player, step } = loopStage(
        {
          A: [A],
          // A ramp 0 -> 10 per pass, so the wrap shows in every value.
          B: [
            clip(
              {
                X: [
                  [0, 0],
                  [0.1, 10],
                ],
              },
              { duration: 0.1, interpolation: "linear" },
            ),
          ],
        },
        [param("X")],
      );
      player.setLoop("A");
      step(0);
      player.setLoop("B");
      expect(step(0).get("X")).toBe(0);
      // No step lands on a multiple of 0.1 s, where rounding picks a side.
      const dt = 0.0345;
      for (let k = 1; dt * k < DEFAULT_FADE_SECONDS + 3 * dt; k++) {
        const t = dt * k;
        const sample = 100 * (t % 0.1); // the wrapped clip time, 0 -> 10
        const w = smoothstep(t / DEFAULT_FADE_SECONDS);
        expect(step(dt).get("X")).toBeCloseTo(sample * w, 7); // frozen X is 0
        expect(player.loopEasing("X")).toBe(t < DEFAULT_FADE_SECONDS);
      }
    });

    it("times a switch back to a declared Idle by Idle's own fadeIn, not the leaving loop's fadeOut", () => {
      const { player, step } = loopStage(
        {
          Idle: [clip({ X: [[0, 3]] }, { duration: 1, fadeIn: 0.5 })],
          Thinking: [
            clip(
              { X: [[0, 9]] },
              { duration: 1, fadeIn: 0.125, fadeOut: 0.25 },
            ),
          ],
        },
        [param("X")],
      );
      player.setLoop("Thinking");
      step(0);
      player.setLoop("Idle");
      expect(step(0).get("X")).toBe(9);
      for (let k = 1; k < 32; k++) {
        expect(step(DT).get("X")).toBeCloseTo(
          9 - 6 * smoothstep((k * DT) / 0.5),
          12,
        );
        expect(player.loopEasing("X")).toBe(true);
      }
      expect(step(DT).get("X")).toBe(3); // t = 0.5: lands
      expect(player.loopEasing("X")).toBe(false);
    });

    it("lands the fade and wraps the loop in one large step", () => {
      const { player, step } = loopStage(
        {
          A: [clip({ X: [[0, 3]], Y: [[0, 6]] }, { duration: 1, ...CUT })],
          B: [
            clip(
              {
                X: [
                  [0, 0],
                  [0.1, 10],
                ],
              },
              { duration: 0.1, fadeIn: 0.25, interpolation: "linear" },
            ),
          ],
        },
        [param("X"), param("Y", -100, 100, 1)],
      );
      player.setLoop("A");
      step(0);
      player.setLoop("B");
      step(0);
      expect(player.loopEasing("Y")).toBe(true);
      const frame = step(1.03); // past the 0.25 s fade and ten passes of B
      expect(frame.get("Y")).toBe(1); // base, written once
      expect(frame.get("X")).toBeCloseTo(3, 6); // 1.03 mod 0.1 = 0.03 s in
      expect(player.loopEasing("X")).toBe(false);
      expect(player.loopEasing("Y")).toBe(false);
      expect(step(DT).has("Y")).toBe(false);
    });

    it("cuts to the entering loop on the next apply for a zero fadeIn", () => {
      const { player, step } = loopStage(
        {
          A: [clip({ X: [[0, 3]], Y: [[0, 6]] }, { duration: 1, ...CUT })],
          B: [clip({ X: [[0, 10]] }, { duration: 1, ...CUT })],
        },
        [param("X"), param("Y", -100, 100, 1)],
      );
      player.setLoop("A");
      step(0);
      player.setLoop("B");
      const frame = step(0);
      expect(frame.get("X")).toBe(10);
      expect(frame.get("Y")).toBe(1); // the old-only id lands on the same apply
      expect(player.loopEasing("X")).toBe(false);
      expect(step(DT).has("Y")).toBe(false);
    });

    it("continues a mid-fade switch from the blended pose, without a jump", () => {
      const { player, step, displayed } = loopStage(
        {
          A: [clip({ X: [[0, 8]], Y: [[0, 4]] }, { duration: 1, ...CUT })],
          B: [clip({ X: [[0, -8]] }, { duration: 1, fadeIn: 0.5 })],
          C: [clip({ Y: [[0, 9]] }, { duration: 1, fadeIn: 0.5 })],
        },
        [param("X"), param("Y")],
      );
      player.setLoop("A");
      step(0);
      player.setLoop("B");
      step(0);
      for (let k = 0; k < 8; k++) step(DT); // t = 0.125, mid-fade
      const mid = { X: displayed.get("X")!, Y: displayed.get("Y")! };
      expect(mid.X).toBeCloseTo(8 - 16 * smoothstep(0.25), 12);
      expect(mid.Y).toBeCloseTo(4 * (1 - smoothstep(0.25)), 12);

      player.setLoop("C");
      const frame = step(0);
      expect(frame.get("X")).toBe(mid.X); // handed back from where it was
      expect(frame.get("Y")).toBe(mid.Y);
      // Every later step stays inside the fade bound until C's fade lands.
      const bound = DT * ((1.5 * 10) / 0.5) + 1e-9;
      let prev = { X: mid.X, Y: mid.Y };
      for (let k = 1; k <= 40; k++) {
        step(DT);
        const now = { X: displayed.get("X")!, Y: displayed.get("Y")! };
        expect(Math.abs(now.X - prev.X)).toBeLessThanOrEqual(bound);
        expect(Math.abs(now.Y - prev.Y)).toBeLessThanOrEqual(bound);
        prev = now;
      }
      expect(prev).toEqual({ X: 0, Y: 9 });
    });

    it("restarts a re-entered loop at clip 0, t = 0", () => {
      const { player, step } = loopStage(
        {
          A: [
            clip(
              {
                X: [
                  [0, 0],
                  [1, 4],
                ],
              },
              { duration: 1, ...CUT, interpolation: "linear" },
            ),
            clip({ X: [[0, 7]] }, { duration: 1, ...CUT }),
          ],
          B: [clip({ X: [[0, 9]] }, { duration: 1, ...CUT })],
        },
        [param("X")],
      );
      player.setLoop("A");
      step(0);
      expect(step(1.25).get("X")).toBe(7); // in clip 1, 0.25 s in
      player.setLoop("B");
      expect(step(0).get("X")).toBe(9);
      player.setLoop("A");
      expect(step(0).get("X")).toBe(0); // clip 0, t = 0
      expect(step(0.5).get("X")).toBe(2);
      expect(step(0.5).get("X")).toBe(7); // on into clip 1
    });
  });

  it("fades a loop keyed past its max in and out as one keyed at the max", () => {
    const play = (key: number) => {
      const { player, step } = loopStage(
        {
          A: [
            clip(
              { X: [[0, key]] },
              { duration: 1, fadeIn: 0.25, fadeOut: 0.5 },
            ),
          ],
        },
        [param("X", -20, 20)],
      );
      step(0);
      const frames = (count: number) =>
        Array.from({ length: count }, () => step(1 / 16).get("X"));
      player.setLoop("A");
      const on = frames(8);
      player.setLoop(DEFAULT_LOOP);
      return [...on, ...frames(10)];
    };
    expect(play(100)).toEqual(play(20));
  });

  describe("head and gaze", () => {
    it("entering from the procedural Idle, a keyed head id starts on the idle value of the apply before and reaches the curve; unkeyed ones are never written", () => {
      const { player, tick, idle } = headStage({
        Look: [clip({ [AngleX]: [[0, 10]] }, { duration: 1, fadeIn: 0.5 })],
      });
      for (let k = 0; k < 6; k++) {
        // Before the switch the stage writes nothing: every id is the seed.
        const frame = tick(DT);
        for (const id of HEAD) expect(frame.get(id)).toBe(idle(id, k));
      }
      const noted = idle(AngleX, 5);
      player.setLoop("Look");
      let n = 6;
      const bound = DT * ((1.5 * 10) / 0.5) + 1e-9;
      let prev = noted;
      for (let k = 0; k <= 48; k++) {
        const frame = tick(k === 0 ? 0 : DT);
        const x = frame.get(AngleX)!;
        if (k === 0) expect(x).toBe(noted);
        expect(Math.abs(x - prev)).toBeLessThanOrEqual(bound);
        prev = x;
        for (const id of HEAD.filter((h) => h !== AngleX)) {
          expect(frame.get(id)).toBe(idle(id, n));
        }
        n++;
      }
      expect(prev).toBe(10);
    });

    it("hands a keyed head id back to the idle value of each apply over the leaving loop's fadeOut, then writes nothing", () => {
      const { player, step, tick, idle } = headStage({
        Thinking: Thinking({ fadeIn: 0.5, fadeOut: 0.25 }),
      });
      player.setLoop("Thinking");
      tick(0);
      for (let k = 0; k < 4; k++) tick(DT);
      expect(player.loopOwns(AngleX)).toBe(true);
      player.setLoop("Idle");
      let n = 5;
      for (let k = 0; k <= 16; k++) {
        const x = tick(k === 0 ? 0 : DT).get(AngleX)!;
        const t = k * DT;
        const w = smoothstep(t / 0.25);
        expect(x).toBeCloseTo(10 + (idle(AngleX, n) - 10) * w, 12);
        n++;
      }
      expect(player.loopEasing(AngleX)).toBe(false);
      // Unseeded, the frame shows what the stage itself writes: nothing.
      expect(step(DT).has(AngleX)).toBe(false);
      expect(step(DT).size).toBe(0);
    });

    it("on a switch between two head loops, the dropped id goes to the idle and the new id from the noted idle value", () => {
      const { player, tick, idle } = headStage({
        KeyX: [clip({ [AngleX]: [[0, 10]] }, { duration: 1 })],
        KeyZ: [clip({ [AngleZ]: [[0, 5]] }, { duration: 1, fadeIn: 0.5 })],
      });
      player.setLoop("KeyX");
      tick(0);
      for (let k = 0; k < 4; k++) tick(DT); // applies 0..4
      player.setLoop("KeyZ");
      let n = 5;
      const notedZ = idle(AngleZ, 4);
      for (let k = 0; k <= 32; k++) {
        const frame = tick(k === 0 ? 0 : DT);
        const w = smoothstep((k * DT) / 0.5);
        expect(frame.get(AngleX)).toBeCloseTo(
          10 + (idle(AngleX, n) - 10) * w,
          12,
        );
        expect(frame.get(AngleZ)).toBeCloseTo(notedZ + (5 - notedZ) * w, 12);
        n++;
      }
      expect(tick(DT).get(AngleX)).toBe(idle(AngleX, n));
    });
  });

  describe("easing", () => {
    it("reports the frozen ids from the freezing apply until the fade lands, not before or after", () => {
      const { player, step } = loopStage(
        {
          A: [clip({ X: [[0, 1]], Y: [[0, 1]] }, { duration: 1 })],
          B: [clip({ X: [[0, 2]] }, { duration: 1, fadeIn: 0.5 })],
        },
        [param("X"), param("Y")],
      );
      player.setLoop("A");
      step(0);
      expect(player.loopEasing("X")).toBe(false);
      player.setLoop("B");
      expect(player.loopEasing("X")).toBe(false); // not frozen yet
      step(0); // the freezing apply itself
      expect(player.loopEasing("X")).toBe(true);
      expect(player.loopEasing("Y")).toBe(true);
      for (let k = 1; k < 32; k++) {
        step(DT);
        expect(player.loopEasing("X")).toBe(true);
        expect(player.loopEasing("Y")).toBe(true);
      }
      step(DT); // t = 0.5: lands
      expect(player.loopEasing("X")).toBe(false);
      expect(player.loopEasing("Y")).toBe(false);
      step(DT);
      expect(player.loopEasing("X")).toBe(false);
      expect(player.loopEasing("Y")).toBe(false);
    });

    it("keeps an id reported while its hand-back is interrupted, until that hand-back lands; an id in no frozen pose is never reported", () => {
      const { player, tick } = headStage({
        Thinking: [clip({ [EyeballX]: [[0, 1]] }, { duration: 1 })],
        Listening: [clip({ [AngleZ]: [[0, 3]] }, { duration: 1, fadeIn: 0.5 })],
        Third: [clip({ [AngleY]: [[0, 4]] }, { duration: 1, fadeIn: 0.5 })],
      });
      // EyeballY is in no loop and never held: never reported, at any apply.
      const go = (dtS: number) => {
        tick(dtS);
        expect(player.loopEasing(EyeballY)).toBe(false);
      };
      expect(player.loopEasing(EyeballY)).toBe(false);
      player.setLoop("Thinking");
      go(0);
      player.setLoop("Listening");
      go(0);
      for (let k = 0; k < 8; k++) go(DT);
      expect(player.loopEasing(EyeballX)).toBe(true);

      player.setLoop("Third");
      go(0);
      for (let k = 1; k < 32; k++) {
        go(DT);
        expect(player.loopEasing(EyeballX)).toBe(true);
        expect(player.loopEasing(AngleZ)).toBe(true);
        expect(player.loopEasing(AngleY)).toBe(true);
      }
      go(DT);
      expect(player.loopEasing(EyeballX)).toBe(false);
      expect(player.loopEasing(AngleZ)).toBe(false);
      for (let k = 0; k < 4; k++) go(DT);
    });
  });

  describe("an id only the entering loop animates", () => {
    it("fades in from the frame's base, read on each update, entering from the procedural Idle", () => {
      const { player, tick } = headStage(
        { Look: [clip({ Brow: [[0, 9]] }, { duration: 1, fadeIn: 0.5 })] },
        ["Brow"],
      );
      tick(0, { Brow: 3 });
      player.setLoop("Look");
      const bound = DT * ((1.5 * 6) / 0.5 + 8) + 1e-9;
      let prev: number | undefined;
      for (let k = 0; k <= 40; k++) {
        const t = k * DT;
        const base = 3 + k / 8;
        const b = tick(k === 0 ? 0 : DT, { Brow: base }).get("Brow")!;
        if (k === 0) expect(b).toBe(base);
        else expect(Math.abs(b - prev!)).toBeLessThanOrEqual(bound);
        expect(b).toBeCloseTo(base + (9 - base) * smoothstep(t / 0.5), 12);
        prev = b;
      }
      expect(prev).toBe(9);
    });

    it("does the same on a loop-to-loop switch", () => {
      const { player, step } = loopStage(
        {
          A: [clip({ X: [[0, 1]] }, { duration: 1 })],
          B: [
            clip({ X: [[0, 2]], Brow: [[0, 9]] }, { duration: 1, fadeIn: 0.5 }),
          ],
        },
        [param("X"), param("Brow")],
      );
      player.setLoop("A");
      step(0, { Brow: 2 });
      player.setLoop("B");
      expect(step(0, { Brow: 2 }).get("Brow")).toBe(2);
      for (let k = 1; k <= 32; k++) {
        const b = step(DT, { Brow: 2 }).get("Brow")!;
        expect(b).toBeCloseTo(2 + 7 * smoothstep((k * DT) / 0.5), 12);
      }
    });
  });

  describe("with a one-shot", () => {
    const motions = {
      Nod: [clip({ X: [[0, 9]] }, { duration: 1, fadeIn: 0, fadeOut: 0.5 })],
      Beat: [
        clip(
          { X: [[0, 9]] },
          { duration: 0.25, fadeIn: 0.0625, fadeOut: 0.0625 },
        ),
      ],
    };
    const loops = {
      A: [clip({ X: [[0, 4]] }, { duration: 1 })],
      B: [clip({ X: [[0, -4]] }, { duration: 1, fadeIn: 0.5 })],
    };

    it("freezes the loop's own value at a switch, not the running one-shot's", () => {
      const { player, step } = makeStage(motions, [param("X")], loops);
      player.setLoop("A");
      step(0);
      player.play("Nod", 0);
      step(0);
      // t = 0.75: wOut = s(0.5) = 0.5, so the one-shot is lerp(loop, 9, 0.5).
      const before = step(0.75).get("X");
      expect(before).toBe(6.5);
      player.setLoop("B");
      expect(step(0).get("X")).toBe(6.5);
    });

    it("composes a one-shot played during a switch over the fading loop and hands back to it", () => {
      const { player, step } = makeStage(motions, [param("X")], loops);
      player.setLoop("A");
      step(0);
      player.setLoop("B");
      step(0);
      const loopX = (t: number) => 4 - 8 * smoothstep(t / 0.5);
      for (let k = 0; k < 8; k++) step(DT); // t = 0.125
      player.play("Beat", 0);
      step(0);
      for (let k = 1; k <= 16; k++) {
        const t = 0.125 + k * DT;
        const tn = k * DT;
        const x = step(DT).get("X")!;
        if (tn < 0.25) {
          const w = smoothstep(tn / 0.0625) * smoothstep((0.25 - tn) / 0.0625);
          expect(x).toBeCloseTo(loopX(t) + (9 - loopX(t)) * w, 12);
        } else {
          expect(x).toBeCloseTo(loopX(t), 12); // the end frame is base
        }
      }
      expect(player.active()).toBeNull();
      for (let k = 0; k < 40; k++) step(DT);
      expect(step(DT).get("X")).toBe(-4);
    });
  });
});
