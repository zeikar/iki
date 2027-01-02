import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  IkiDeformer,
  IkiExpression,
  IkiModel,
  IkiMotionClip,
  IkiPhysics,
  IkiPhysicsChain,
} from "@ikijs/format";
import { DEFAULT_LOOP, StandardParameter } from "@ikijs/format";
import { IdleMotion, IkiMotion, ParameterStore } from "@ikijs/engine";
import { fadeWeights } from "../src/clip-player";
import { MAX_DT_MS } from "../src/frame-clock";
import { clamp, lerp, smoothstep } from "../src/math";

// --- Fixture ------------------------------------------------------------------

const RIG_OUT = "ParamHairSwayX";
const SEG0_OUT = "ParamLockSeg0";

const PARAMS = [
  { id: StandardParameter.EyeOpenLeft, min: 0, max: 1, default: 1 },
  { id: StandardParameter.EyeOpenRight, min: 0, max: 1, default: 1 },
  { id: StandardParameter.Breath, min: 0, max: 1, default: 0.5 },
  { id: StandardParameter.EyeballX, min: -1, max: 1, default: 0 },
  { id: StandardParameter.EyeballY, min: -1, max: 1, default: 0 },
  { id: StandardParameter.AngleX, min: -30, max: 30, default: 0 },
  { id: StandardParameter.AngleY, min: -30, max: 30, default: 0 },
  { id: StandardParameter.AngleZ, min: -30, max: 30, default: 0 },
  { id: StandardParameter.BrowLeftY, min: -1, max: 1, default: 0 },
  { id: StandardParameter.MouthOpen, min: 0, max: 1, default: 0 },
  { id: RIG_OUT, min: -20, max: 20, default: 0 },
  { id: SEG0_OUT, min: -60, max: 60, default: 0 },
];

// A matrix deformer with an AngleX→rotate binding, for the chain's anchor
// (copied from iki-motion.test.ts).
const HEAD_DEFORMER: IkiDeformer = {
  kind: "matrix",
  id: "headDeformer",
  pivot: { x: 0, y: 0 },
  transform: { x: 0, y: 0, rotation: 0 },
  bindings: [
    {
      parameter: StandardParameter.AngleX,
      channel: "rotate",
      from: -30,
      to: 30,
    },
  ],
};

/** Explicit zero fades: the clip or expression cuts in and out. */
const CUT = { fadeIn: 0, fadeOut: 0 };

/** A one-curve clip holding `value`, cut in and out. */
function clip(parameter: string, value: number): IkiMotionClip {
  return {
    description: "test clip",
    duration: 1,
    ...CUT,
    curves: [{ parameter, keys: [[0, value]] }],
  };
}

/**
 * A one-curve clip rising linearly from `from` at 0 s to `to` at `duration`,
 * cut in and out.
 */
function ramp(
  parameter: string,
  from: number,
  to: number,
  duration: number,
): IkiMotionClip {
  return {
    description: "test ramp",
    duration,
    ...CUT,
    curves: [
      {
        parameter,
        keys: [
          [0, from],
          [duration, to],
        ],
        interpolation: "linear",
      },
    ],
  };
}

function expression(
  id: string,
  parameters: IkiExpression["parameters"],
  fades: Pick<IkiExpression, "fadeIn" | "fadeOut"> = {},
): IkiExpression {
  return { id, description: "test expression", ...fades, parameters };
}

const SMILE: IkiExpression = expression("smile", [
  { parameter: StandardParameter.EyeOpenLeft, value: 0.5, blend: "multiply" },
  { parameter: StandardParameter.BrowLeftY, value: 0.3 },
]);

const RIG: IkiPhysics = {
  id: "sway",
  input: { parameter: StandardParameter.AngleX, weight: 1 },
  output: { parameter: RIG_OUT, scale: 10 },
  mass: 1,
  stiffness: 80,
  damping: 10,
};

const CHAIN: IkiPhysicsChain = {
  id: "chain",
  anchorDeformer: "headDeformer",
  gravity: { angle: -90, strength: 50 },
  segments: [
    {
      output: { parameter: SEG0_OUT, scale: 1 },
      mass: 1,
      stiffness: 8,
      damping: 5,
    },
  ],
};

function model(overrides: Partial<IkiModel> = {}): IkiModel {
  return {
    version: 1,
    name: "t",
    canvas: { width: 100, height: 100 },
    parameters: PARAMS,
    parts: [],
    ...overrides,
  };
}

/**
 * An Idle loop on AngleX (the procedural AngleX is dropped; the rest of the
 * idle writes), one-shots "Nod" on AngleY and "Shake" on AngleY, SMILE, a rig,
 * a chain.
 */
function animatedModel(): IkiModel {
  return model({
    deformers: [HEAD_DEFORMER],
    physics: [RIG],
    physicsChains: [CHAIN],
    expressions: [SMILE],
    loops: { [DEFAULT_LOOP]: [clip(StandardParameter.AngleX, 10)] },
    motions: {
      Nod: [clip(StandardParameter.AngleY, 5)],
      Shake: [clip(StandardParameter.AngleY, -5)],
    },
  });
}

/**
 * Ramps on all three layers, so a value says how far each has advanced: the
 * Idle loop on AngleX (10 per s), the one-shot "Look" on AngleY (3, then 10
 * per s), and "rise" adding 1 to MouthOpen over a 1 s eased fade-in. The Idle
 * loop takes AngleX from the procedural idle, and idle never writes the mouth,
 * so nothing else writes those ids.
 */
function timedModel(): IkiModel {
  return model({
    deformers: [HEAD_DEFORMER],
    physics: [RIG],
    physicsChains: [CHAIN],
    expressions: [
      expression(
        "rise",
        [{ parameter: StandardParameter.MouthOpen, value: 1 }],
        { fadeIn: 1 },
      ),
    ],
    loops: { [DEFAULT_LOOP]: [ramp(StandardParameter.AngleX, 0, 20, 2)] },
    motions: { Look: [ramp(StandardParameter.AngleY, 3, 13, 1)] },
  });
}

/**
 * A loop clip on one parameter rising linearly from `from` to `to` over
 * `duration` s, fades left out: a switch into or out of it takes the default.
 */
function slow(
  parameter: string,
  from: number,
  to: number,
  duration: number,
): IkiMotionClip {
  return {
    description: "test loop",
    duration,
    curves: [
      {
        parameter,
        keys: [
          [0, from],
          [duration, to],
        ],
        interpolation: "linear",
      },
    ],
  };
}

/**
 * Two loops and no `loops.Idle`: Thinking keys only AngleX (6 to 9 over 4 s),
 * Listening only AngleZ, and its first clip cuts out (`fadeOut: 0`). Both are
 * slow ramps, so a clock or a blend shows in the value.
 */
function switchModel(): IkiModel {
  return model({
    loops: {
      Thinking: [slow(StandardParameter.AngleX, 6, 9, 4)],
      Listening: [{ ...slow(StandardParameter.AngleZ, -3, 3, 4), fadeOut: 0 }],
    },
  });
}

// --- Test harness -------------------------------------------------------------

type Write = [id: string, value: number];

/**
 * An IkiMotion over a ParameterStore, as a host wires it to the player: `read`
 * reads the store and the sink writes it. The sink also records each write in
 * order; `step(now)` runs one update and returns that update's writes.
 */
function harness(m: IkiModel): {
  motion: IkiMotion;
  store: ParameterStore;
  step: (nowMs: number) => Write[];
} {
  const store = new ParameterStore(m.parameters);
  let writes: Write[] = [];
  const motion = new IkiMotion(
    m,
    (id) => store.get(id),
    (id, value) => {
      writes.push([id, value]);
      store.set(id, value);
    },
  );
  const step = (nowMs: number): Write[] => {
    writes = [];
    motion.update(nowMs);
    return writes;
  };
  return { motion, store, step };
}

const idsOf = (writes: Write[]): string[] => writes.map(([id]) => id);

/** The one value `id` was written with; fails unless it was written once. */
function only(writes: Write[], id: string): number {
  const values = writes.filter(([w]) => w === id).map(([, v]) => v);
  expect(values, id).toHaveLength(1);
  return values[0];
}

const FRAME_MS = 16;

/** {@link harness} on its own 16 ms clock: `run(n)` is the writes of each of n updates. */
function clocked(m: IkiModel) {
  const h = harness(m);
  let now = 1000;
  const run = (count: number): Write[][] =>
    Array.from({ length: count }, () => h.step((now += FRAME_MS)));
  return { ...h, run };
}

const valuesOf = (frames: Write[][], id: string): number[] =>
  frames.map((writes) => only(writes, id));

/** The largest change between two consecutive values. */
const largestStep = (values: number[]): number =>
  Math.max(...values.slice(1).map((v, i) => Math.abs(v - values[i])));

/** Expect `a` and `b` to hold the same value for each of `ids` in every update. */
function expectSame(a: Write[][], b: Write[][], ids: readonly string[]): void {
  expect(a).toHaveLength(b.length);
  for (const id of ids) {
    const va = valuesOf(a, id);
    const vb = valuesOf(b, id);
    for (let i = 0; i < va.length; i++)
      expect(va[i], `${id} #${i}`).toBe(vb[i]);
  }
}

const IDLE_IDS = new IdleMotion(() => {}, { parameters: PARAMS })
  .drivenParameterIds;
const NOT_ANGLE_X = IDLE_IDS.filter((id) => id !== StandardParameter.AngleX);

// --- Tests ---------------------------------------------------------------------

describe("IkiMotion animations API", () => {
  it("returns false for an undeclared expression or motion group", () => {
    const motion = new IkiMotion(
      animatedModel(),
      () => 0,
      () => {},
    );

    expect(motion.playExpression("nope")).toBe(false);
    expect(motion.playMotion("Nope", 0)).toBe(false);
    // The declared ones are accepted, so the false above is the unknown name.
    expect(motion.playExpression("smile")).toBe(true);
    expect(motion.playMotion("Nod", 0)).toBe(true);
  });

  it("drivenParameterIds = every idle id, then loop, motion, expression, rig and chain ids, deduplicated", () => {
    const loopOnly = { id: "ParamLoopOnly", min: 0, max: 1, default: 0 };
    const motionOnly = { id: "ParamMotionOnly", min: 0, max: 1, default: 0 };
    const exprOnly = { id: "ParamExprOnly", min: 0, max: 1, default: 0 };
    const motion = new IkiMotion(
      model({
        parameters: [...PARAMS, loopOnly, motionOnly, exprOnly],
        deformers: [HEAD_DEFORMER],
        physics: [RIG],
        physicsChains: [CHAIN],
        expressions: [
          expression("e", [
            { parameter: exprOnly.id, value: 1 },
            { parameter: StandardParameter.MouthOpen, value: 1 },
          ]),
        ],
        loops: {
          [DEFAULT_LOOP]: [clip(StandardParameter.AngleX, 10)],
          Thinking: [clip(loopOnly.id, 1)],
        },
        motions: {
          Nod: [clip(StandardParameter.AngleY, 5)],
          Wave: [clip(motionOnly.id, 1)],
        },
      }),
      () => 0,
      () => {},
    );

    // Which head and gaze ids the idle writes changes with the loop, so all of
    // them are listed, a declared Idle's AngleX included, in idle's order.
    expect(motion.drivenParameterIds).toEqual([
      ...IDLE_IDS,
      loopOnly.id,
      motionOnly.id,
      exprOnly.id,
      StandardParameter.MouthOpen,
      RIG_OUT,
      SEG0_OUT,
    ]);
  });

  it("activeLoop is Idle on a fresh model, with and without a declared Idle", () => {
    expect(harness(animatedModel()).motion.activeLoop()).toBe(DEFAULT_LOOP);
    expect(harness(model()).motion.activeLoop()).toBe(DEFAULT_LOOP);
  });

  it("setLoop returns false for an undeclared loop and leaves activeLoop as it was", () => {
    const { motion } = harness(switchModel());
    expect(motion.setLoop("Nope")).toBe(false);
    expect(motion.activeLoop()).toBe(DEFAULT_LOOP);
    expect(motion.setLoop("Thinking")).toBe(true);
    expect(motion.activeLoop()).toBe("Thinking");
    expect(motion.setLoop("Nope")).toBe(false);
    expect(motion.activeLoop()).toBe("Thinking");
    // "Idle" is always there, declared or not, and a motion group is no loop.
    expect(motion.setLoop(DEFAULT_LOOP)).toBe(true);
    expect(motion.activeLoop()).toBe(DEFAULT_LOOP);
    expect(harness(animatedModel()).motion.setLoop("Nod")).toBe(false);
  });
});

describe("IkiMotion frame order", () => {
  it("writes blink, the brow dip, breath and the ambient sway, the clips, the expression, then the rig and the chain, each id once", () => {
    const { motion, step } = harness(animatedModel());
    motion.playMotion("Nod", 0);
    motion.playExpression("smile");

    for (const now of [1000, 1016, 1032]) {
      const written = idsOf(step(now));
      expect(written).toEqual([
        // The smile's EyeOpenLeft and BrowLeftY are flushed in idle's slots,
        // not after the clips.
        StandardParameter.EyeOpenLeft,
        StandardParameter.EyeOpenRight,
        StandardParameter.BrowLeftY,
        StandardParameter.Breath,
        // The rest of idle's head and gaze sits in idle's slots (AngleY once,
        // although Nod drives it too); the Idle loop's AngleX comes after.
        StandardParameter.EyeballX,
        StandardParameter.EyeballY,
        StandardParameter.AngleY,
        StandardParameter.AngleZ,
        StandardParameter.AmbientSway,
        StandardParameter.AngleX,
        RIG_OUT,
        SEG0_OUT,
      ]);
      for (const id of written) expect(motion.drivenParameterIds).toContain(id);
    }
  });

  it("composes the expression over the clip: a held 10 plus 5 is 15", () => {
    const { motion, store, step } = harness(
      model({
        expressions: [
          expression(
            "lean",
            [{ parameter: StandardParameter.AngleZ, value: 5 }],
            CUT,
          ),
        ],
        motions: { Tilt: [clip(StandardParameter.AngleZ, 10)] },
      }),
    );
    motion.playMotion("Tilt", 0);
    motion.playExpression("lean");

    for (const now of [1000, 1016, 1032]) {
      step(now);
      // Expression first, then the clip at full weight, would leave 10.
      expect(store.get(StandardParameter.AngleZ)).toBeCloseTo(15, 9);
    }
  });

  it("physics reads the head the Idle clip wrote in the same update", () => {
    const { store, step } = harness(
      model({
        physics: [RIG],
        loops: {
          [DEFAULT_LOOP]: [clip(StandardParameter.AngleX, 20)],
        },
      }),
    );

    // The clip writes AngleX = 20 first, so the spring seeds at target
    // signedNormalized(20) = 20/30 and emits 0 + (20/30) × 10. Physics before
    // the clip would read the resting 0 and emit 0.
    step(1000);

    expect(store.get(RIG_OUT)).toBeCloseTo((20 / 30) * 10);
  });

  it("an add does not accumulate, and a released parameter rests at its default and is no longer written", () => {
    const { motion, store, step } = harness(
      model({
        expressions: [
          expression(
            "open",
            [{ parameter: StandardParameter.MouthOpen, value: 0.3 }],
            { fadeIn: 0, fadeOut: 0.25 },
          ),
        ],
      }),
    );
    const rest = 0; // MouthOpen's default; idle never writes it.
    motion.playExpression("open");

    let now = 1000;
    for (let i = 0; i < 600; i++, now += 16) {
      step(now);
      expect(store.get(StandardParameter.MouthOpen)).toBe(rest + 0.3);
    }

    motion.stopExpression();
    const released: number[] = [];
    for (let i = 0; i < 100; i++, now += 16) {
      for (const [id, value] of step(now)) {
        if (id === StandardParameter.MouthOpen) released.push(value);
      }
    }
    // The 0.25 s release spans 16 frames of 16 ms; its last write is the base.
    expect(released).toHaveLength(16);
    expect(released.at(-1)).toBe(rest);
    expect(store.get(StandardParameter.MouthOpen)).toBe(rest);
  });

  it("an add on a brow composes over the blink's brow dip", () => {
    // Pin Math.random so the first blink lands 1.5 s in.
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const { motion, step } = harness(
        model({
          expressions: [
            expression(
              "raise",
              [{ parameter: StandardParameter.BrowLeftY, value: 0.3 }],
              CUT,
            ),
          ],
        }),
      );
      motion.playExpression("raise");
      const eyes: number[] = [];
      for (let now = 1000; now <= 4000; now += 16) {
        const writes = step(now);
        const eye = only(writes, StandardParameter.EyeOpenLeft);
        eyes.push(eye);
        // Brow dip local literal (0.06 per unit of eye closure) — NOT imported.
        expect(only(writes, StandardParameter.BrowLeftY)).toBeCloseTo(
          0.3 - 0.06 * (1 - eye),
          12,
        );
      }
      expect(Math.min(...eyes)).toBe(0); // a blink shut the eyes
    } finally {
      random.mockRestore();
    }
  });

  it("an expression composes with the blink: multiply keeps it, overwrite replaces it", () => {
    // IkiMotion builds IdleMotion without an rng, so pin Math.random: the
    // first blink lands 1.5 s in and the next ones follow on a fixed beat.
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const eyes = [
        StandardParameter.EyeOpenLeft,
        StandardParameter.EyeOpenRight,
      ];
      const m = model({
        expressions: [
          expression(
            "half",
            eyes.map((parameter) => ({
              parameter,
              value: 0.5,
              blend: "multiply" as const,
            })),
            CUT,
          ),
          expression(
            "held",
            eyes.map((parameter) => ({
              parameter,
              value: 0.5,
              blend: "overwrite" as const,
            })),
            CUT,
          ),
        ],
      });
      // 10 s of 16 ms frames; every frame writes both eyes.
      const eyeWrites = (id: string): number[] => {
        const { motion, step } = harness(m);
        motion.playExpression(id);
        const values: number[] = [];
        for (let now = 1000; now <= 11000; now += 16) {
          for (const [w, value] of step(now)) {
            if ((eyes as string[]).includes(w)) values.push(value);
          }
        }
        expect(values).toHaveLength(2 * 626);
        return values;
      };

      const halved = eyeWrites("half");
      for (const v of halved) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(0.5);
      }
      expect(Math.min(...halved)).toBeLessThan(0.5); // a blink happened

      for (const v of eyeWrites("held")) expect(v).toBe(0.5);
    } finally {
      random.mockRestore();
    }
  });

  it("the host's lip-sync, written after update(), wins over an expression on MouthOpen", () => {
    const { motion, store, step } = harness(
      model({
        expressions: [
          expression(
            "open",
            [
              {
                parameter: StandardParameter.MouthOpen,
                value: 1,
                blend: "overwrite",
              },
            ],
            CUT,
          ),
        ],
      }),
    );
    motion.playExpression("open");

    for (let i = 0; i < 60; i++) {
      const mouth = (i % 5) * 0.2;
      // Every update writes the expression's mouth, so a host value written
      // before update() is overwritten...
      store.set(StandardParameter.MouthOpen, mouth);
      const writes = step(1000 + i * 16);
      expect(only(writes, StandardParameter.MouthOpen)).toBe(1);
      expect(store.get(StandardParameter.MouthOpen)).toBe(1);
      // ...and one written after it is what the frame renders.
      store.set(StandardParameter.MouthOpen, mouth);
      expect(store.get(StandardParameter.MouthOpen)).toBe(mouth);
    }
  });
});

describe("IkiMotion Idle replacement", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("with an Idle loop on AngleX, AngleX is the clip's sample and the other head and gaze ids are the idle's", () => {
    // A twin with no loop under the same pinned rng: what the idle writes.
    vi.spyOn(Math, "random").mockReturnValue(0.37);
    const looped = harness(
      model({
        loops: {
          [DEFAULT_LOOP]: [ramp(StandardParameter.AngleX, 0, 20, 2)],
        },
      }),
    );
    const twin = harness(model());

    for (let i = 0; i < 60; i++) {
      const writes = looped.step(1000 + i * 16);
      const twinWrites = twin.step(1000 + i * 16);
      // The ramp rises 10 per second; the loop is 16 ms further each frame.
      expect(only(writes, StandardParameter.AngleX)).toBeCloseTo(
        10 * i * 0.016,
        9,
      );
      for (const id of [
        StandardParameter.AngleY,
        StandardParameter.AngleZ,
        StandardParameter.EyeballX,
        StandardParameter.EyeballY,
      ]) {
        expect(only(writes, id), `${id} #${i}`).toBe(only(twinWrites, id));
      }
      // Every id idle writes is written once, a loop or not.
      expect(new Set(idsOf(writes))).toEqual(new Set(idsOf(twinWrites)));
      expect(writes).toHaveLength(twinWrites.length);
    }
  });

  it("without an Idle group, idle writes all nine procedural ids and the declared brow every update", () => {
    // A declared group that is not Idle replaces nothing.
    const { step } = harness(
      model({ motions: { Nod: [clip(StandardParameter.AngleY, 5)] } }),
    );
    const idleIds = new IdleMotion(() => {}, { parameters: PARAMS })
      .drivenParameterIds;
    expect(idleIds).toHaveLength(10);

    for (const now of [1000, 1016, 1032]) {
      expect(idsOf(step(now))).toEqual(idleIds);
    }
  });

  it("a non-finite timestamp writes nothing from idle or the players and does not advance them", () => {
    const dropped = harness(timedModel());
    const control = harness(timedModel());
    for (const { motion } of [dropped, control]) {
      motion.playMotion("Look", 0);
      motion.playExpression("rise");
    }
    for (const now of [1000, 1016]) {
      dropped.step(now);
      control.step(now);
    }

    // Only physics and the chain re-emit their outputs.
    expect(idsOf(dropped.step(NaN))).toEqual([RIG_OUT, SEG0_OUT]);

    const a = dropped.step(1032);
    const b = control.step(1032);
    for (const id of [
      StandardParameter.AngleX,
      StandardParameter.AngleY,
      StandardParameter.MouthOpen,
    ]) {
      expect(only(a, id)).toBe(only(b, id));
    }
  });
});

describe("IkiMotion setLoop", () => {
  // A twin is a second IkiMotion under the same pinned rng that gets the same
  // calls except the one under test.
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const pin = () => vi.spyOn(Math, "random").mockReturnValue(0.37);

  /** Frames of a switch's fade at 16 ms: 0.4 s is 25, so 28 has surely landed. */
  const LANDED = 28;

  it("a loop on AngleX alone takes only AngleX, through both fades; the rest is the idle's", () => {
    pin();
    const a = clocked(switchModel());
    const twin = clocked(switchModel());

    const before = a.run(30);
    const twinBefore = twin.run(30);
    for (const writes of before) {
      expect(idsOf(writes)).toEqual(expect.arrayContaining([...IDLE_IDS]));
    }
    expectSame(before, twinBefore, IDLE_IDS);

    expect(a.motion.setLoop("Thinking")).toBe(true);
    const into = a.run(60);
    const twinInto = twin.run(60);
    expectSame(into, twinInto, NOT_ANGLE_X);
    const entering = [only(before.at(-1)!, StandardParameter.AngleX)].concat(
      valuesOf(into, StandardParameter.AngleX),
    );
    expect(largestStep(entering)).toBeLessThan(1);
    // The first update after setLoop is 16 ms into the loop.
    for (let i = LANDED; i < into.length; i++) {
      expect(only(into[i], StandardParameter.AngleX)).toBeCloseTo(
        6 + 0.75 * (i + 1) * 0.016,
        9,
      );
    }

    a.motion.setLoop(DEFAULT_LOOP);
    const back = a.run(60);
    const twinBack = twin.run(60);
    expectSame(back, twinBack, NOT_ANGLE_X);
    const leaving = [only(into.at(-1)!, StandardParameter.AngleX)].concat(
      valuesOf(back, StandardParameter.AngleX),
    );
    expect(largestStep(leaving)).toBeLessThan(1);
    const returned = valuesOf(back, StandardParameter.AngleX);
    const twinX = valuesOf(twinBack, StandardParameter.AngleX);
    const landing = returned.findIndex((v, i) => v === twinX[i]);
    expect(landing).toBeGreaterThan(15);
    expect(landing).toBeLessThan(LANDED);
    for (let i = landing; i < returned.length; i++) {
      expect(returned[i], `AngleX #${i}`).toBe(twinX[i]);
    }
  });

  describe("two calls between the same two updates", () => {
    it("Thinking then Idle changes nothing", () => {
      pin();
      const a = clocked(switchModel());
      const twin = clocked(switchModel());
      a.run(30);
      twin.run(30);

      a.motion.setLoop("Thinking");
      a.motion.setLoop(DEFAULT_LOOP);
      expectSame(a.run(40), twin.run(40), IDLE_IDS);
    });

    it("Listening then Thinking, with Thinking halfway through a clip, changes nothing", () => {
      pin();
      const a = clocked(switchModel());
      const twin = clocked(switchModel());
      for (const h of [a, twin]) {
        h.motion.setLoop("Thinking");
        // About 2 s in, halfway through the 4 s clip, the fade long landed.
        h.run(130);
      }

      a.motion.setLoop("Listening");
      a.motion.setLoop("Thinking");
      const writes = a.run(40);
      const twinWrites = twin.run(40);
      expectSame(writes, twinWrites, [...IDLE_IDS, StandardParameter.AngleZ]);
      expect(writes.map(idsOf)).toEqual(twinWrites.map(idsOf));
    });

    it("Thinking then Idle, while Thinking fades to Idle, leaves the fade alone", () => {
      pin();
      const a = clocked(switchModel());
      const twin = clocked(switchModel());
      const never = clocked(switchModel());
      for (const h of [a, twin]) {
        h.motion.setLoop("Thinking");
        h.run(60);
        h.motion.setLoop(DEFAULT_LOOP);
        // Mid-fade: 10 of its 25 frames.
        h.run(10);
      }
      never.run(70);

      a.motion.setLoop("Thinking");
      a.motion.setLoop(DEFAULT_LOOP);
      const writes = a.run(50);
      const twinWrites = twin.run(50);
      expectSame(writes, twinWrites, IDLE_IDS);
      // Still fading, so the twin's own fade is what was compared.
      expect(only(twinWrites[0], StandardParameter.AngleX)).not.toBe(
        only(never.run(50)[0], StandardParameter.AngleX),
      );
    });

    it("Listening then Idle times the way out by the loop on screen, not the one asked for", () => {
      pin();
      const a = clocked(switchModel());
      const never = clocked(switchModel());
      a.motion.setLoop("Thinking");
      const on = a.run(60);
      never.run(60);

      // Listening cuts out (`fadeOut: 0`); Thinking, on screen, fades out
      // over the default 0.4 s.
      a.motion.setLoop("Listening");
      a.motion.setLoop(DEFAULT_LOOP);
      const back = a.run(60);
      const idle = never.run(60);
      expectSame(back, idle, NOT_ANGLE_X);
      const xs = valuesOf(back, StandardParameter.AngleX);
      const twinX = valuesOf(idle, StandardParameter.AngleX);
      expect(
        largestStep([only(on.at(-1)!, StandardParameter.AngleX), ...xs]),
      ).toBeLessThan(1);
      // Not cut: a few frames in, it is still on its way.
      expect(Math.abs(xs[5] - twinX[5])).toBeGreaterThan(0.05);
      for (let i = LANDED; i < xs.length; i++) {
        expect(xs[i], `AngleX #${i}`).toBe(twinX[i]);
      }
    });
  });

  it("a loop requested right after the update its predecessor's hand-back landed on leaves the idle's AngleX alone", () => {
    pin();
    const a = clocked(switchModel());
    const twin = clocked(switchModel());
    a.motion.setLoop("Thinking");
    a.run(60);
    twin.run(60);
    a.motion.setLoop(DEFAULT_LOOP);

    // The update on which AngleX is exactly the twin's again is the landing.
    let landed = false;
    for (let i = 0; i < 40 && !landed; i++) {
      const [writes] = a.run(1);
      const [twinWrites] = twin.run(1);
      landed =
        only(writes, StandardParameter.AngleX) ===
        only(twinWrites, StandardParameter.AngleX);
    }
    expect(landed).toBe(true);

    a.motion.setLoop("Listening");
    const writes = a.run(40);
    const twinWrites = twin.run(40);
    expectSame(writes, twinWrites, [
      StandardParameter.AngleX,
      StandardParameter.AngleY,
    ]);
    // The new loop is taking AngleZ: it is no longer the idle's.
    expect(only(writes.at(-1)!, StandardParameter.AngleZ)).toBeCloseTo(
      -3 + 1.5 * (40 * 0.016),
      9,
    );
  });

  it("a one-shot and an expression on a head id are not counted twice by a switch", () => {
    pin();
    const { motion, run } = clocked(
      model({
        loops: { Thinking: [slow(StandardParameter.AngleX, 6, 9, 4)] },
        // A slow fade-in, so the idle's AngleX still shows through the Nod.
        motions: {
          Nod: [
            {
              description: "slow nod",
              duration: 10,
              fadeIn: 2,
              fadeOut: 0,
              curves: [{ parameter: StandardParameter.AngleX, keys: [[0, 3]] }],
            },
          ],
        },
        expressions: [
          expression(
            "lean",
            [{ parameter: StandardParameter.AngleX, value: 5 }],
            CUT,
          ),
        ],
      }),
    );
    motion.playExpression("lean");
    motion.playMotion("Nod", 0);
    const before = valuesOf(run(30), StandardParameter.AngleX);

    motion.playMotion("Nod", 0);
    motion.setLoop("Thinking");
    const after = valuesOf(run(60), StandardParameter.AngleX);
    expect(largestStep([...before, ...after])).toBeLessThan(1);
  });

  it("an expression composes over a loop keyed past the range as over the range's end, and a loop switch does not move it", () => {
    const hold = (value: number): IkiMotionClip[] => [
      {
        description: "hold",
        duration: 4,
        curves: [{ parameter: StandardParameter.AngleX, keys: [[0, value]] }],
      },
    ];
    const { motion, store, step } = harness(
      model({
        loops: { [DEFAULT_LOOP]: hold(40), Thinking: hold(40) },
        expressions: [
          expression(
            "pull",
            [{ parameter: StandardParameter.AngleX, value: -5 }],
            CUT,
          ),
        ],
      }),
    );
    motion.playExpression("pull");
    const shown: number[] = [];
    let now = 1000;
    for (let i = 0; i < 5; i++) {
      step((now += FRAME_MS));
      shown.push(store.get(StandardParameter.AngleX));
    }
    // 30 - 5, not 40 - 5 capped to 30.
    expect(shown).toEqual([25, 25, 25, 25, 25]);

    motion.setLoop("Thinking");
    for (let i = 0; i < 40; i++) {
      step((now += FRAME_MS));
      shown.push(store.get(StandardParameter.AngleX));
    }
    expect(shown.slice(5)).toEqual(shown.slice(5).map(() => 25));
    expect(largestStep(shown)).toBe(0);
  });

  it("a non-finite timestamp mid-fade writes nothing but physics and chains, and the fade does not advance", () => {
    pin();
    const build = () =>
      clocked(
        model({
          deformers: [HEAD_DEFORMER],
          physics: [RIG],
          physicsChains: [CHAIN],
          expressions: [SMILE],
          loops: { Thinking: [slow(StandardParameter.AngleX, 6, 9, 4)] },
          motions: { Nod: [slow(StandardParameter.AngleY, 3, 13, 4)] },
        }),
      );
    const dropped = build();
    const control = build();
    for (const h of [dropped, control]) {
      h.motion.playMotion("Nod", 0);
      h.motion.playExpression("smile");
      h.run(10);
      h.motion.setLoop("Thinking");
      h.run(3);
    }

    // The dropped frame's own timestamp is skipped by `clocked`'s clock, so
    // step it by hand, then carry on from the same time on both.
    expect(idsOf(dropped.step(NaN))).toEqual([RIG_OUT, SEG0_OUT]);
    const a = dropped.run(5);
    const b = control.run(5);
    expectSame(a, b, IDLE_IDS);
  });
});

describe("IkiMotion clip on a physics output", () => {
  const HAIR = 12;
  const LOCK = -25;

  /** The head's ramp on AngleX, the rig's input and the chain's anchor, with `curves` beside it. */
  function swing(curves: IkiMotionClip["curves"] = []): IkiMotionClip {
    const head = ramp(StandardParameter.AngleX, -20, 20, 1);
    return {
      ...head,
      fadeIn: 0.25,
      fadeOut: 0.25,
      curves: [...head.curves, ...curves],
    };
  }

  const KEYED: IkiMotionClip["curves"] = [
    { parameter: RIG_OUT, keys: [[0, HAIR]] },
    { parameter: SEG0_OUT, keys: [[0, LOCK]] },
  ];

  /** A rig and a chain off a head only the clips move (the Idle loop holds it at 0). */
  function swayModel(overrides: Partial<IkiModel>): IkiModel {
    return model({
      deformers: [HEAD_DEFORMER],
      physics: [RIG],
      physicsChains: [CHAIN],
      loops: { [DEFAULT_LOOP]: [clip(StandardParameter.AngleX, 0)] },
      ...overrides,
    });
  }

  it("plays its keys, faded against the live physics, and hands back to a spring that never stopped", () => {
    const keyed = clocked(swayModel({ motions: { Swing: [swing(KEYED)] } }));
    const free = clocked(swayModel({ motions: { Swing: [swing()] } }));
    for (const h of [keyed, free]) {
      h.run(5);
      h.motion.playMotion("Swing", 0);
    }
    const a = keyed.run(90);
    const b = free.run(90);
    for (const [id, key] of [
      [RIG_OUT, HAIR],
      [SEG0_OUT, LOCK],
    ] as const) {
      // As the store shows them: the chain swings past its range here.
      const { min, max } = PARAMS.find((p) => p.id === id)!;
      const shown = (v: number) => clamp(v, min, max);
      const raw = valuesOf(b, id).map(shown);
      // The spring has somewhere to be, so a blend against rest would show.
      expect(Math.max(...raw.map(Math.abs))).toBeGreaterThan(1);
      valuesOf(a, id).forEach((value, i) => {
        const t = ((i + 1) * FRAME_MS) / 1000;
        const { wIn, wOut } = fadeWeights(swing(), t);
        expect(shown(value), `${id} at ${t}`).toBeCloseTo(
          t < 1 ? lerp(raw[i], key, wIn * wOut) : raw[i],
          10,
        );
      });
    }
  });

  it("a replacing clip fades in from the keyed value, and one that leaves the output alone fades it to physics", () => {
    const h = clocked(
      swayModel({
        motions: {
          Up: [clip(RIG_OUT, HAIR)],
          Down: [{ ...clip(RIG_OUT, -HAIR), fadeIn: 0.25 }],
          Look: [{ ...clip(StandardParameter.AngleY, 5), fadeIn: 0.25 }],
        },
      }),
    );
    const wIn = (i: number) => smoothstep(((i + 1) * FRAME_MS) / 250);
    h.motion.playMotion("Up", 0);
    h.run(10);
    h.motion.playMotion("Down", 0);
    valuesOf(h.run(20), RIG_OUT).forEach((value, i) =>
      expect(value).toBeCloseTo(lerp(HAIR, -HAIR, wIn(i)), 10),
    );
    // The head is still, so physics alone is at 0.
    h.motion.playMotion("Look", 0);
    valuesOf(h.run(20), RIG_OUT).forEach((value, i) =>
      expect(value).toBeCloseTo(lerp(-HAIR, 0, wIn(i)), 10),
    );
  });

  it("a loop holds it, a one-shot goes over the loop, and leaving the loop fades back to physics", () => {
    // The head is held still in both loops, so physics alone is at 0.
    const windy: IkiMotionClip = {
      ...clip(RIG_OUT, HAIR),
      curves: [
        { parameter: RIG_OUT, keys: [[0, HAIR]] },
        { parameter: StandardParameter.AngleX, keys: [[0, 0]] },
      ],
    };
    const h = clocked(
      swayModel({
        loops: {
          [DEFAULT_LOOP]: [
            { ...clip(StandardParameter.AngleX, 0), fadeIn: 0.25 },
          ],
          Windy: [{ ...windy, fadeIn: 0.25 }, windy],
        },
        motions: { Gust: [{ ...clip(RIG_OUT, -HAIR), fadeOut: 0.5 }] },
      }),
    );
    const w = (i: number) => smoothstep(((i + 1) * FRAME_MS) / 250);
    h.run(5);
    h.motion.setLoop("Windy");
    // 200 updates cross the seam between the two clips, which shows nothing.
    valuesOf(h.run(200), RIG_OUT).forEach((value, i) =>
      expect(value).toBeCloseTo(HAIR * w(i), 10),
    );
    h.motion.playMotion("Gust", 0);
    valuesOf(h.run(70), RIG_OUT).forEach((value, i) => {
      const t = ((i + 1) * FRAME_MS) / 1000;
      const { wOut } = fadeWeights(
        { ...clip(RIG_OUT, 0), fadeOut: 0.5 },
        Math.min(t, 1),
      );
      expect(value).toBeCloseTo(lerp(HAIR, -HAIR, wOut), 10);
    });
    h.motion.setLoop(DEFAULT_LOOP);
    const back = valuesOf(h.run(40), RIG_OUT);
    expect(back[0]).toBeGreaterThan(0.9 * HAIR);
    expect(largestStep(back)).toBeLessThan(0.15 * HAIR);
    expect(back.at(-1)).toBe(0);
  });

  it("a chain anchored on the keyed output follows the keys", () => {
    const anchored = (curves: IkiMotionClip["curves"]) =>
      clocked(
        swayModel({
          deformers: [
            {
              ...HEAD_DEFORMER,
              bindings: [
                { parameter: RIG_OUT, channel: "rotate", from: -60, to: 60 },
              ],
            } as IkiDeformer,
          ],
          motions: {
            Swing: [{ ...clip(StandardParameter.AngleY, 5), curves }],
          },
        }),
      );
    const keyed = anchored([KEYED[0]]);
    const free = anchored([
      { parameter: StandardParameter.AngleY, keys: [[0, 5]] },
    ]);
    const [a, b] = [keyed, free].map((h) => {
      h.run(2);
      h.motion.playMotion("Swing", 0);
      return valuesOf(h.run(40), SEG0_OUT).at(-1)!;
    });
    expect(Math.abs(a - b)).toBeGreaterThan(5);
  });

  it("fades in from the range's end where the spring is past it", () => {
    const h = clocked(
      swayModel({
        physics: [{ ...RIG, output: { parameter: RIG_OUT, scale: 60 } }],
        loops: { [DEFAULT_LOOP]: [clip(StandardParameter.AngleX, 30)] },
        motions: { Calm: [{ ...clip(RIG_OUT, 0), fadeIn: 0.25 }] },
      }),
    );
    // The spring is at 60, the store holds the output at its max, 20.
    h.run(5);
    expect(h.store.get(RIG_OUT)).toBe(20);
    h.motion.playMotion("Calm", 0);
    valuesOf(h.run(15), RIG_OUT).forEach((value, i) =>
      expect(value).toBeCloseTo(
        lerp(20, 0, smoothstep(((i + 1) * FRAME_MS) / 250)),
        10,
      ),
    );
  });

  it("fades a curve keyed past the range as one keyed at the range's end", () => {
    const play = (key: number) => {
      const h = clocked(
        swayModel({
          motions: {
            Gust: [
              {
                ...clip(RIG_OUT, key),
                duration: 1,
                fadeIn: 0.25,
                fadeOut: 0.5,
              },
            ],
          },
        }),
      );
      h.run(2);
      h.motion.playMotion("Gust", 0);
      return valuesOf(h.run(70), RIG_OUT);
    };
    expect(play(100)).toEqual(play(20));
  });

  it("a dropped frame writes the same value again", () => {
    const h = clocked(swayModel({ motions: { Swing: [swing(KEYED)] } }));
    h.motion.playMotion("Swing", 0);
    const before = h.run(8).at(-1)!;
    const dropped = h.step(NaN);
    for (const id of [RIG_OUT, SEG0_OUT]) {
      expect(only(dropped, id)).toBe(only(before, id));
    }
  });

  it("a loop entering on a head angle a spring writes fades from the spring, not from the idle", () => {
    const h = clocked(
      model({
        physics: [
          {
            ...RIG,
            output: { parameter: StandardParameter.AngleZ, scale: 30 },
          },
        ],
        loops: {
          [DEFAULT_LOOP]: [clip(StandardParameter.AngleX, 30)],
          Tilted: [
            {
              ...clip(StandardParameter.AngleX, 30),
              fadeIn: 0.25,
              curves: [
                { parameter: StandardParameter.AngleX, keys: [[0, 30]] },
                { parameter: StandardParameter.AngleZ, keys: [[0, 25]] },
              ],
            },
          ],
        },
      }),
    );
    // The idle writes the angle too, ahead of the spring: what shows is the last write.
    const shown = (count: number) =>
      h
        .run(count)
        .map(
          (writes) =>
            writes.filter(([id]) => id === StandardParameter.AngleZ).at(-1)![1],
        );
    expect(shown(300).at(-1)).toBeCloseTo(30, 3);
    h.motion.setLoop("Tilted");
    const values = shown(30);
    expect(Math.min(...values)).toBeGreaterThan(24.99);
    expect(values.at(-1)).toBe(25);
  });

  it("an expression on one still loses to physics", () => {
    const h = clocked(
      swayModel({
        expressions: [
          expression(
            "windswept",
            [{ parameter: RIG_OUT, value: HAIR, blend: "overwrite" }],
            CUT,
          ),
        ],
      }),
    );
    h.motion.playExpression("windswept");
    const writes = h.run(5).at(-1)!;
    expect(writes.filter(([id]) => id === RIG_OUT).at(-1)).toEqual([
      RIG_OUT,
      0,
    ]);
  });
});

describe("IkiMotion activeMotion", () => {
  it("is null before any one-shot", () => {
    expect(harness(animatedModel()).motion.activeMotion()).toBeNull();
  });

  it("reports the one-shot playMotion started, and a newer one replaces it", () => {
    const { motion } = harness(animatedModel());
    motion.playMotion("Nod", 0);
    expect(motion.activeMotion()).toEqual({ group: "Nod", index: 0 });
    motion.playMotion("Shake", 0);
    expect(motion.activeMotion()).toEqual({ group: "Shake", index: 0 });
  });

  it("a rejected playMotion leaves it as it was", () => {
    const { motion } = harness(animatedModel());
    expect(motion.playMotion("Nope", 0)).toBe(false);
    expect(motion.activeMotion()).toBeNull();
    motion.playMotion("Nod", 0);
    expect(motion.playMotion("Nope", 0)).toBe(false);
    expect(motion.playMotion("Nod", 1)).toBe(false);
    expect(motion.playMotion("Nod", 0.5)).toBe(false);
    expect(motion.activeMotion()).toEqual({ group: "Nod", index: 0 });
  });

  it("stays set across a gap longer than the clip until the clip has played out, then is null", () => {
    // "Nod" lasts 1 s.
    const { motion, step } = harness(animatedModel());
    motion.playMotion("Nod", 0);
    step(1000);
    // Unclamped, this 5 s gap would end the clip; clamped it advances 0.1 s.
    step(6000);
    expect(motion.activeMotion()).toEqual({ group: "Nod", index: 0 });
    let now = 6000;
    for (let i = 0; i < 8; i++) step((now += MAX_DT_MS));
    // 0.9 s in.
    expect(motion.activeMotion()).toEqual({ group: "Nod", index: 0 });
    // Two more steps carry it past 1 s, whatever the float sum rounds to.
    step((now += MAX_DT_MS));
    step((now += MAX_DT_MS));
    expect(motion.activeMotion()).toBeNull();
  });
});

describe("IkiMotion player clock", () => {
  /** Play "Look" and "rise", then step through `times`; the last update's writes. */
  function playThrough(times: number[]): Write[] {
    const { motion, step } = harness(timedModel());
    motion.playMotion("Look", 0);
    motion.playExpression("rise");
    let writes: Write[] = [];
    for (const now of times) writes = step(now);
    return writes;
  }

  /** The three layers at `s` seconds in: Idle, one-shot, expression. */
  function expectAdvancedBy(writes: Write[], s: number): void {
    expect(only(writes, StandardParameter.AngleX)).toBeCloseTo(10 * s, 9);
    expect(only(writes, StandardParameter.AngleY)).toBeCloseTo(3 + 10 * s, 9);
    expect(only(writes, StandardParameter.MouthOpen)).toBeCloseTo(
      smoothstep(s),
      9,
    );
  }

  it("dt is 0 on the first update: a clip played before it is sampled at t = 0", () => {
    // A late first timestamp is not a gap from anything.
    expectAdvancedBy(playThrough([5000]), 0);
  });

  it("a long gap advances the clips and expressions by at most MAX_DT_MS", () => {
    // Unclamped, 10 s would end the 1 s one-shot and finish the fade-in.
    expectAdvancedBy(playThrough([1000, 11000]), MAX_DT_MS / 1000);
  });

  it("a non-finite frame does not move the clock: the next one measures from the last finite one", () => {
    expectAdvancedBy(playThrough([1000, NaN, 1050]), 0.05);
  });
});

describe("IkiMotion idle arms", () => {
  // The same pinned-rng twin as "IkiMotion setLoop": a second IkiMotion that
  // gets the same calls except the one under test.
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const pin = () => vi.spyOn(Math, "random").mockReturnValue(0.37);

  // The four arm ids at the auto-rig's ranges, rest 0.
  const ARM_L = StandardParameter.ArmLeft;
  const ARM_R = StandardParameter.ArmRight;
  const ELBOW_L = StandardParameter.ElbowLeft;
  const ELBOW_R = StandardParameter.ElbowRight;
  const ARM_IDS = [ARM_L, ARM_R, ELBOW_L, ELBOW_R];
  const ARM_PARAMS = [
    ...PARAMS,
    { id: ARM_L, min: -8, max: 32, default: 0 },
    { id: ARM_R, min: -8, max: 32, default: 0 },
    { id: ELBOW_L, min: -10, max: 90, default: 0 },
    { id: ELBOW_R, min: -10, max: 90, default: 0 },
  ];
  const ARM_IDLE_IDS = new IdleMotion(() => {}, { parameters: ARM_PARAMS })
    .drivenParameterIds;
  const WITHOUT = (...gone: string[]) =>
    ARM_IDLE_IDS.filter((id) => !gone.includes(id));

  /** Frames of a switch's fade at 16 ms: 0.4 s is 25, so 28 has surely landed. */
  const LANDED = 28;
  /** 8.3 s: past the arms' 8 s ease-in. */
  const EASED = 520;

  function armModel(overrides: Partial<IkiModel> = {}): IkiModel {
    return model({ parameters: ARM_PARAMS, ...overrides });
  }

  /** A one-shot shaped like the Wave: 0 up to 10, held, back to 0 over 2.2 s. */
  const WAVE: IkiMotionClip = {
    description: "wave",
    duration: 2.2,
    fadeIn: 0.15,
    fadeOut: 0.15,
    curves: [
      {
        parameter: ARM_R,
        keys: [
          [0, 0],
          [0.6, 10],
          [1.6, 10],
          [2.2, 0],
        ],
        interpolation: "linear",
      },
    ],
  };

  it("drivenParameterIds starts with the idle's own list and names each arm id once", () => {
    const { motion } = harness(
      armModel({
        loops: { Thinking: [slow(ARM_L, 3, 6, 8)] },
        motions: { Wave: [WAVE] },
      }),
    );
    expect(motion.drivenParameterIds.slice(0, ARM_IDLE_IDS.length)).toEqual(
      ARM_IDLE_IDS,
    );
    for (const id of ARM_IDS) {
      expect(motion.drivenParameterIds.filter((x) => x === id)).toHaveLength(1);
    }
  });

  it("with no loop or motion, every update writes each arm id exactly once", () => {
    pin();
    for (const writes of clocked(armModel()).run(40)) {
      for (const id of ARM_IDS) only(writes, id);
    }
  });

  it("a loop on one arm takes only that arm, through both fades; the rest is the idle's", () => {
    pin();
    const m = () => armModel({ loops: { Thinking: [slow(ARM_L, 3, 6, 8)] } });
    const a = clocked(m());
    const twin = clocked(m());
    const before = a.run(EASED);
    expectSame(before, twin.run(EASED), ARM_IDLE_IDS);

    expect(a.motion.setLoop("Thinking")).toBe(true);
    const into = a.run(60);
    const twinInto = twin.run(60);
    expectSame(into, twinInto, WITHOUT(ARM_L));
    // The idle's ArmL is within 2 of rest and the loop starts at 3: a fade of
    // at most 5 over 25 frames, 0.3 a frame at the smoothstep's steepest.
    const entering = [only(before.at(-1)!, ARM_L)].concat(
      valuesOf(into, ARM_L),
    );
    expect(largestStep(entering)).toBeLessThan(0.5);
    // The first update after setLoop is 16 ms into the loop.
    for (let i = LANDED; i < into.length; i++) {
      expect(only(into[i], ARM_L), `ArmL #${i}`).toBeCloseTo(
        3 + (3 / 8) * (i + 1) * 0.016,
        9,
      );
    }

    a.motion.setLoop(DEFAULT_LOOP);
    const back = a.run(60);
    const twinBack = twin.run(60);
    expectSame(back, twinBack, WITHOUT(ARM_L));
    const leaving = [only(into.at(-1)!, ARM_L)].concat(valuesOf(back, ARM_L));
    expect(largestStep(leaving)).toBeLessThan(0.5);
    const returned = valuesOf(back, ARM_L);
    const twinArm = valuesOf(twinBack, ARM_L);
    const landing = returned.findIndex((v, i) => v === twinArm[i]);
    expect(landing).toBeGreaterThan(15);
    expect(landing).toBeLessThan(LANDED);
    for (let i = landing; i < returned.length; i++) {
      expect(returned[i], `ArmL #${i}`).toBe(twinArm[i]);
    }
  });

  it("a Wave-shaped one-shot on ArmR fades from the idle's value and hands it back", () => {
    pin();
    const m = () => armModel({ motions: { Wave: [WAVE] } });
    const a = clocked(m());
    const twin = clocked(m());
    const before = a.run(EASED);
    twin.run(EASED);

    expect(a.motion.playMotion("Wave", 0)).toBe(true);
    const frames: Write[][] = [];
    const active: boolean[] = [];
    for (let i = 0; i < 200; i++) {
      frames.push(...a.run(1));
      active.push(a.motion.activeMotion() !== null);
    }
    const twinFrames = twin.run(200);
    expectSame(frames, twinFrames, WITHOUT(ARM_R));

    // With the pinned rng the idle's ArmR is -1.05 when the clip starts and
    // -0.66 when it ends; the curve starts at 0 and ends at 0. The largest
    // real step, measured, is 0.58, inside the fade-in: the 0.15 s blend from
    // the idle's value to the curve, on top of the curve's own 0.27 a frame.
    // Without the fade-in the first frame steps from -1.05 to the curve's
    // 0.27, 1.32; so 0.75 separates the two.
    const values = [only(before.at(-1)!, ARM_R)].concat(
      valuesOf(frames, ARM_R),
    );
    expect(largestStep(values)).toBeLessThan(0.75);
    // 1.1 s in, between the keys at full weight.
    expect(only(frames[67], ARM_R)).toBeCloseTo(10, 9);

    const end = active.indexOf(false);
    expect(end).toBeGreaterThan(130);
    expect(end).toBeLessThan(150);
    const twinArm = valuesOf(twinFrames, ARM_R);
    for (let i = end; i < frames.length; i++) {
      expect(only(frames[i], ARM_R), `ArmR #${i}`).toBe(twinArm[i]);
    }
    // The end itself: the step on the update that ends the clip, and the one
    // after, are the idle's own, under its 0.04 a frame (2.5 degrees a
    // second at most, see the idle tests). Without the fade-out the curve
    // would end at 0 against the idle's -0.66, a step of about 0.8.
    const arm = valuesOf(frames, ARM_R);
    expect(Math.abs(arm[end] - arm[end - 1])).toBeLessThan(0.04);
    expect(Math.abs(arm[end + 1] - arm[end])).toBeLessThan(0.04);
  });

  it("an expression adding 5 to ElbowL fades in and out over the idle's value", () => {
    pin();
    const lift = expression("lift", [{ parameter: ELBOW_L, value: 5 }], {
      fadeIn: 0.5,
      fadeOut: 0.5,
    });
    const a = clocked(armModel({ expressions: [lift] }));
    const twin = clocked(armModel({ expressions: [lift] }));
    const before = a.run(EASED);
    twin.run(EASED);

    expect(a.motion.playExpression("lift")).toBe(true);
    const held = a.run(80);
    const twinHeld = twin.run(80);
    expectSame(held, twinHeld, WITHOUT(ELBOW_L));
    // 5 over 31 frames, 0.24 a frame at the smoothstep's steepest, plus the
    // idle's own 0.04.
    const rising = [only(before.at(-1)!, ELBOW_L)].concat(
      valuesOf(held, ELBOW_L),
    );
    expect(largestStep(rising)).toBeLessThan(0.35);
    const heldTwin = valuesOf(twinHeld, ELBOW_L);
    for (let i = 40; i < held.length; i++) {
      expect(only(held[i], ELBOW_L), `ElbowL #${i}`).toBeCloseTo(
        heldTwin[i] + 5,
        9,
      );
    }

    a.motion.stopExpression();
    const released = a.run(80);
    const twinReleased = twin.run(80);
    expectSame(released, twinReleased, WITHOUT(ELBOW_L));
    const falling = [only(held.at(-1)!, ELBOW_L)].concat(
      valuesOf(released, ELBOW_L),
    );
    expect(largestStep(falling)).toBeLessThan(0.35);
    const releasedTwin = valuesOf(twinReleased, ELBOW_L);
    for (let i = 40; i < released.length; i++) {
      expect(only(released[i], ELBOW_L), `ElbowL #${i}`).toBe(releasedTwin[i]);
    }
  });
});
