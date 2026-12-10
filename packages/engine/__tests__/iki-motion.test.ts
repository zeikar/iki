import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  IkiDeformer,
  IkiModel,
  IkiMotionClip,
  IkiPhysics,
  IkiPhysicsChain,
} from "@ikijs/format";
import { DEFAULT_LOOP, StandardParameter } from "@ikijs/format";
import { IdleMotion, IkiMotion } from "@ikijs/engine";

// --- Test harness (makeSink copied from physics-motion.test.ts) --------------

/** Build a capturing sink → Map<id, emitted values in order>. */
function makeSink(): {
  sink: (id: string, value: number) => void;
  emissions: Map<string, number[]>;
} {
  const emissions = new Map<string, number[]>();
  const sink = (id: string, value: number) => {
    if (!emissions.has(id)) emissions.set(id, []);
    emissions.get(id)!.push(value);
  };
  return { sink, emissions };
}

/** Build a capturing sink → the ids written, in write order (values discarded). */
function makeRecorder(): {
  sink: (id: string, value: number) => void;
  writes: string[];
} {
  const writes: string[] = [];
  const sink = (id: string) => {
    writes.push(id);
  };
  return { sink, writes };
}

// --- Fixture ------------------------------------------------------------------

const RIG_OUT = "ParamHairSwayX";
const SEG0_OUT = "ParamLockSeg0";
const SEG1_OUT = "ParamLockSeg1";

const PARAMS = [
  { id: StandardParameter.EyeOpenLeft, min: 0, max: 1, default: 1 },
  { id: StandardParameter.EyeOpenRight, min: 0, max: 1, default: 1 },
  // Breath defaults to 1 here ON PURPOSE (the standard model uses 0.5): the
  // order test below needs idle's resting write (0) to differ from the
  // default, or physics-first and idle-first both emit 0 and cannot be told
  // apart.
  { id: StandardParameter.Breath, min: 0, max: 1, default: 1 },
  { id: StandardParameter.EyeballX, min: -1, max: 1, default: 0 },
  { id: StandardParameter.EyeballY, min: -1, max: 1, default: 0 },
  { id: StandardParameter.AngleX, min: -30, max: 30, default: 0 },
  { id: StandardParameter.AngleY, min: -30, max: 30, default: 0 },
  { id: StandardParameter.AngleZ, min: -30, max: 30, default: 0 },
  { id: RIG_OUT, min: -20, max: 20, default: 0 },
  { id: SEG0_OUT, min: -60, max: 60, default: 0 },
  { id: SEG1_OUT, min: -60, max: 60, default: 0 },
];

// headDeformer: a matrix deformer with an AngleX→rotate binding (copied from
// hair-chain-motion.test.ts). At AngleX = 0 (default), anchor world angle ≈ 0.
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

function rig(input: string, output: string, scale = 10): IkiPhysics {
  return {
    id: `${input}->${output}`,
    input: { parameter: input, weight: 1 },
    output: { parameter: output, scale },
    mass: 1,
    stiffness: 80,
    damping: 10,
  };
}

function chain(outputs: string[]): IkiPhysicsChain {
  return {
    id: "chain",
    anchorDeformer: "headDeformer",
    gravity: { angle: -90, strength: 50 },
    segments: outputs.map((output) => ({
      output: { parameter: output, scale: 1 },
      mass: 1,
      stiffness: 8,
      damping: 5,
    })),
  };
}

// --- Tests ---------------------------------------------------------------

describe("IkiMotion", () => {
  it("first update emits the resting pose exactly like IdleMotion alone", () => {
    const { sink: sinkA, emissions: emissionsA } = makeSink();
    new IdleMotion(sinkA).update(1000);

    const { sink: sinkB, emissions: emissionsB } = makeSink();
    new IkiMotion(model(), () => 0, sinkB).update(1000);

    expect(emissionsB).toEqual(emissionsA);
  });

  it("with physics + chains, the new outputs also rest at their defaults", () => {
    const { sink: sinkA, emissions: emissionsA } = makeSink();
    new IdleMotion(sinkA).update(1000);

    const { sink: sinkB, emissions: emissionsB } = makeSink();
    new IkiMotion(
      model({
        deformers: [HEAD_DEFORMER],
        physics: [rig(StandardParameter.AngleX, RIG_OUT)],
        physicsChains: [chain([SEG0_OUT])],
      }),
      () => 0,
      sinkB,
    ).update(1000);

    expect(emissionsB).toEqual(
      new Map([...emissionsA, [RIG_OUT, [0]], [SEG0_OUT, [0]]]),
    );
  });

  it("writes idle, then physics outputs, then chain outputs, every update", () => {
    const riggedModel = model({
      deformers: [HEAD_DEFORMER],
      physics: [rig(StandardParameter.AngleX, RIG_OUT)],
      physicsChains: [chain([SEG0_OUT])],
    });
    const { sink, writes } = makeRecorder();
    const motion = new IkiMotion(riggedModel, () => 0, sink);

    motion.update(1000);
    motion.update(1016);

    const expectedOrder = [
      ...new IdleMotion(() => {}).drivenParameterIds,
      RIG_OUT,
      SEG0_OUT,
    ];
    expect(writes.slice(0, 11)).toEqual(expectedOrder);
    expect(writes.slice(11, 22)).toEqual(expectedOrder);

    motion.update(1032);
    // The published list is exactly what was written, not a literal.
    expect(new Set(writes)).toEqual(new Set(motion.drivenParameterIds));
  });

  it("physics reads the pose idle wrote in the same frame", () => {
    const live = new Map(PARAMS.map((p) => [p.id, p.default]));
    const testModel = model({
      physics: [rig(StandardParameter.Breath, RIG_OUT, 10)],
    });
    const motion = new IkiMotion(
      testModel,
      (id) => live.get(id) ?? 0,
      (id, value) => live.set(id, value),
    );

    // Idle writes Breath = 0 first, so the spring seeds at target
    // signedNormalized(0) = (0 − 1) / 1 = −1 and emits 0 + −1 × 10. Physics-first
    // would read the default 1, seed at 0 and emit 0 — this fails for the right
    // reason if order flips.
    motion.update(1000);

    expect(live.get(RIG_OUT)).toBeCloseTo(-10);
  });

  it("drivenParameterIds = idle ∪ rig outputs ∪ chain outputs, deduplicated, insertion-ordered", () => {
    const idleIds = new IdleMotion(() => {}).drivenParameterIds;

    const withRigsAndChains = new IkiMotion(
      model({
        physics: [
          rig(StandardParameter.AngleX, RIG_OUT),
          rig(StandardParameter.AngleX, StandardParameter.AngleZ),
        ],
        deformers: [HEAD_DEFORMER],
        physicsChains: [chain([SEG0_OUT, SEG1_OUT])],
      }),
      () => 0,
      () => {},
    );
    expect(withRigsAndChains.drivenParameterIds).toEqual([
      ...idleIds,
      RIG_OUT,
      SEG0_OUT,
      SEG1_OUT,
    ]);

    const plain = new IkiMotion(
      model(),
      () => 0,
      () => {},
    );
    expect(plain.drivenParameterIds).toEqual([...idleIds]);
  });

  it("a model with no physics, chains, or deformers works", () => {
    const { sink, emissions } = makeSink();
    const motion = new IkiMotion(model(), () => 0, sink);
    motion.update(1000);
    motion.update(1016);
    motion.update(1032);

    const idleIds = new IdleMotion(() => {}).drivenParameterIds;
    expect(new Set(emissions.keys())).toEqual(new Set(idleIds));
    for (const series of emissions.values()) {
      expect(series).toHaveLength(3);
    }
  });

  describe("gaze target", () => {
    // Degrees the head turns and nods per unit of gaze — NOT imported from impl.
    const HEAD_FOLLOW_DEG = 10;
    const FRAME_MS = 16;

    // IkiMotion's idle draws from Math.random. A constant one gives two
    // instances the same draws, so a difference between them is the target.
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /**
     * An IkiMotion over a store, as a host wires it. `run(ms)` steps that
     * long in frames and returns each id's writes during it.
     */
    function hosted(m: IkiModel) {
      const store = new Map(m.parameters.map((p) => [p.id, p.default]));
      let emissions = new Map<string, number[]>();
      const motion = new IkiMotion(
        m,
        (id) => store.get(id) ?? 0,
        (id, value) => {
          store.set(id, value);
          if (!emissions.has(id)) emissions.set(id, []);
          emissions.get(id)!.push(value);
        },
      );
      let now = 0;
      const run = (ms: number): Map<string, number[]> => {
        emissions = new Map();
        for (const end = now + ms; now < end; now += FRAME_MS) {
          motion.update(now);
        }
        return emissions;
      };
      return { motion, store, run };
    }

    const last = (m: Map<string, number[]>, id: string) => m.get(id)!.at(-1)!;

    /** The largest change between two consecutive writes. */
    const largestStep = (xs: number[]): number =>
      Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i])));

    /** Run `m` for 10 s, setting `target` (if any) before the first update. */
    function run(
      m: IkiModel,
      target?: [number, number],
    ): Map<string, number[]> {
      const { sink, emissions } = makeSink();
      const motion = new IkiMotion(m, () => 0, sink);
      if (target) motion.setGazeTarget(...target);
      for (let t = 0; t <= 10000; t += FRAME_MS) motion.update(t);
      return emissions;
    }

    it("reaches the sink as the eyes and the head", () => {
      vi.spyOn(Math, "random").mockReturnValue(0.37);
      const a = run(model(), [1, 0.5]);
      const b = run(model(), [-1, -0.5]);
      const last = (m: Map<string, number[]>, id: string) => m.get(id)!.at(-1)!;
      expect(last(a, StandardParameter.EyeballX)).toBeCloseTo(1, 5);
      expect(last(a, StandardParameter.EyeballY)).toBeCloseTo(0.5, 5);
      expect(
        last(a, StandardParameter.AngleX) - last(b, StandardParameter.AngleX),
      ).toBeCloseTo(2 * HEAD_FOLLOW_DEG, 3);
      expect(
        last(a, StandardParameter.AngleY) - last(b, StandardParameter.AngleY),
      ).toBeCloseTo(HEAD_FOLLOW_DEG, 3);
    });

    describe("under a loop that animates the eyes", () => {
      /** Idle holds AngleX at 5, EyeballX at `eyes` (0 by default) and EyeballY at 0. */
      function idleModel(eyes = 0): IkiModel {
        return model({
          loops: {
            [DEFAULT_LOOP]: [
              {
                description: "hold the turn",
                duration: 1,
                fadeIn: 0,
                fadeOut: 0,
                curves: [
                  { parameter: StandardParameter.AngleX, keys: [[0, 5]] },
                  { parameter: StandardParameter.EyeballX, keys: [[0, eyes]] },
                  { parameter: StandardParameter.EyeballY, keys: [[0, 0]] },
                ],
              },
            ],
          },
          motions: {
            Look: [
              {
                description: "look aside",
                duration: 20,
                fadeIn: 0,
                fadeOut: 0,
                curves: [
                  { parameter: StandardParameter.EyeballX, keys: [[0, -0.3]] },
                ],
              },
            ],
          },
        });
      }

      it("moves the eyes to the target and leaves the head the Idle clip's", () => {
        vi.spyOn(Math, "random").mockReturnValue(0.37);
        const targeted = hosted(idleModel());
        targeted.motion.setGazeTarget(1, 0.5);
        const a = targeted.run(10000);
        const b = hosted(idleModel()).run(10000);

        expect(targeted.store.get(StandardParameter.EyeballX)).toBeCloseTo(
          1,
          5,
        );
        expect(targeted.store.get(StandardParameter.EyeballY)).toBeCloseTo(
          0.5,
          5,
        );
        // The eyes start where they rest and travel, no jump to the target.
        expect(a.get(StandardParameter.EyeballX)![0]).toBe(0);
        expect(a.get(StandardParameter.EyeballX)![1]).toBeLessThan(0.5);
        // The head axis the loop keys is the loop's either way.
        expect(a.get(StandardParameter.AngleX)).toEqual(
          b.get(StandardParameter.AngleX),
        );
        // Every write is a published one.
        for (const id of a.keys()) {
          expect(targeted.motion.drivenParameterIds).toContain(id);
        }
      });

      it("clearGazeTarget hands the eyes back to the loop's eye curve, landing exactly on it", () => {
        const { motion, store, run } = hosted(idleModel(0.2));
        motion.setGazeTarget(-1, 1);
        run(2000);
        expect(store.get(StandardParameter.EyeballX)).toBeCloseTo(-1, 3);

        motion.clearGazeTarget();
        const back = run(3000);
        const xs = back.get(StandardParameter.EyeballX)!;
        // Sprung back, not snapped: the first frame is still near the target.
        expect(xs[0]).toBeLessThan(-0.5);
        // Exactly on the curve, not a hair off it, and it stays there.
        expect(xs.at(-1)).toBe(0.2);
        expect(back.get(StandardParameter.EyeballY)!.at(-1)).toBe(0);
        expect(store.get(StandardParameter.EyeballX)).toBe(0.2);
        expect(store.get(StandardParameter.EyeballY)).toBe(0);
        expect(new Set(run(1000).get(StandardParameter.EyeballX))).toEqual(
          new Set([0.2]),
        );

        // A new target after the hand-back works as the first did.
        motion.setGazeTarget(0.5, 0);
        run(2000);
        expect(store.get(StandardParameter.EyeballX)).toBeCloseTo(0.5, 3);
      });

      it("a target wins over an Idle eye curve while set; the curve plays untouched without one", () => {
        const { motion, store, run } = hosted(idleModel(0.4));
        run(1000);
        expect(store.get(StandardParameter.EyeballX)).toBe(0.4);

        motion.setGazeTarget(-0.6, 0);
        run(2000);
        expect(store.get(StandardParameter.EyeballX)).toBeCloseTo(-0.6, 3);

        motion.clearGazeTarget();
        run(3000);
        expect(store.get(StandardParameter.EyeballX)).toBe(0.4);
      });

      it("a one-shot on the eyes composes over the target", () => {
        const { motion, store, run } = hosted(idleModel());
        motion.setGazeTarget(1, 0);
        run(2000);
        motion.playMotion("Look", 0);
        run(500);
        expect(store.get(StandardParameter.EyeballX)).toBeCloseTo(-0.3, 9);
      });

      it("ignores a non-finite pair", () => {
        const { motion, store, run } = hosted(idleModel());
        motion.setGazeTarget(1, 0.5);
        motion.setGazeTarget(Number.NaN, 0);
        run(2000);
        expect(store.get(StandardParameter.EyeballX)).toBeCloseTo(1, 3);
      });

      it("a held target stays put over an Idle eye curve that jumps at each clip seam", () => {
        const look = (x: number): IkiMotionClip => ({
          description: "hold the eyes",
          duration: 1,
          fadeIn: 0,
          fadeOut: 0,
          curves: [{ parameter: StandardParameter.EyeballX, keys: [[0, x]] }],
        });
        const { motion, run } = hosted(
          model({
            loops: {
              [DEFAULT_LOOP]: [look(0.5), look(-0.5)],
            },
          }),
        );
        motion.setGazeTarget(0, 0);
        run(1000);
        // Four seams, each a 1.0 jump in the curve under the eyes.
        const held = run(4000).get(StandardParameter.EyeballX)!;
        expect(Math.max(...held.map(Math.abs))).toBeLessThan(1e-3);
      });

      it("clearing mid-spring turns the eyes back from where they are", () => {
        const { motion, store, run } = hosted(idleModel());
        motion.setGazeTarget(1, 0);
        const out = run(64).get(StandardParameter.EyeballX)!;
        expect(out.at(-1)!).toBeGreaterThan(0.1);
        expect(out.at(-1)!).toBeLessThan(0.9);

        motion.clearGazeTarget();
        const back = run(3000).get(StandardParameter.EyeballX)!;
        expect(largestStep([...out, ...back])).toBeLessThan(0.15);
        expect(back.at(-1)).toBe(0);
        expect(store.get(StandardParameter.EyeballX)).toBe(0);
      });

      it("a target set again during the release springs on from where the eyes are", () => {
        const { motion, store, run } = hosted(idleModel(0.4));
        motion.setGazeTarget(1, 0);
        const out = run(2000).get(StandardParameter.EyeballX)!;
        motion.clearGazeTarget();
        const releasing = run(64).get(StandardParameter.EyeballX)!;
        expect(releasing.at(-1)!).toBeGreaterThan(0.45);
        expect(releasing.at(-1)!).toBeLessThan(0.95);

        motion.setGazeTarget(-1, 0);
        const again = run(2000).get(StandardParameter.EyeballX)!;
        expect(largestStep([...out, ...releasing, ...again])).toBeLessThan(
          0.25,
        );
        expect(store.get(StandardParameter.EyeballX)).toBeCloseTo(-1, 3);
      });

      it("a target set and cleared before any update changes nothing", () => {
        vi.spyOn(Math, "random").mockReturnValue(0.37);
        const touched = hosted(idleModel());
        touched.motion.setGazeTarget(1, 0.5);
        touched.motion.clearGazeTarget();
        const a = touched.run(2000);
        expect(a).toEqual(hosted(idleModel()).run(2000));
      });
    });

    describe("under loops that leave the eyes to the idle, or take one axis", () => {
      /** The named loops, each a one-clip hold of its `[parameter, value]` pairs. */
      function loopsModel(
        loops: Record<string, Record<string, number>>,
        fades: { fadeIn?: number; fadeOut?: number } = {},
      ): IkiModel {
        return model({
          loops: Object.fromEntries(
            Object.entries(loops).map(([name, curves]) => [
              name,
              [
                {
                  description: name,
                  duration: 1,
                  ...fades,
                  curves: Object.entries(curves).map(([parameter, value]) => ({
                    parameter,
                    keys: [[0, value]] as [number, number][],
                  })),
                },
              ],
            ]),
          ),
        });
      }

      const X = StandardParameter.EyeballX;
      const Y = StandardParameter.EyeballY;
      const ANGLE_X = StandardParameter.AngleX;
      const ANGLE_Y = StandardParameter.AngleY;
      /** Both hosts get the same call. */
      function both(
        a: ReturnType<typeof hosted>,
        b: ReturnType<typeof hosted>,
        call: (motion: IkiMotion) => void,
      ): void {
        call(a.motion);
        call(b.motion);
      }

      function expectSame(
        a: Map<string, number[]>,
        b: Map<string, number[]>,
        ids: string[],
      ): void {
        for (const id of ids) expect(a.get(id), id).toEqual(b.get(id));
      }

      it("a loop that keys only AngleX leaves both eye axes and the head follow to the idle, with a target held, then cleared", () => {
        vi.spyOn(Math, "random").mockReturnValue(0.37);
        const loop = hosted(loopsModel({ [DEFAULT_LOOP]: { [ANGLE_X]: 5 } }));
        const twin = hosted(model());
        both(loop, twin, (m) => m.setGazeTarget(1, 0.5));

        const a = loop.run(10000);
        const b = twin.run(10000);
        expectSame(a, b, [X, Y, ANGLE_Y]);
        expect(last(a, X)).toBeCloseTo(1, 5);
        expect(last(a, Y)).toBeCloseTo(0.5, 5);
        // The head follows on the axis the loop leaves; its own is the loop's.
        expect(Math.max(...a.get(ANGLE_Y)!)).toBeGreaterThan(5);
        expect(new Set(a.get(ANGLE_X))).toEqual(new Set([5]));

        both(loop, twin, (m) => m.clearGazeTarget());
        const a2 = loop.run(4000);
        const b2 = twin.run(4000);
        expectSame(a2, b2, [X, Y, ANGLE_Y]);
        expect(new Set(a2.get(ANGLE_X))).toEqual(new Set([5]));
      });

      it("a loop that keys only EyeballX leaves EyeballY to the idle through a target set, held and cleared", () => {
        vi.spyOn(Math, "random").mockReturnValue(0.37);
        const loop = hosted(loopsModel({ [DEFAULT_LOOP]: { [X]: -0.5 } }));
        const twin = hosted(model());

        expectSame(loop.run(1000), twin.run(1000), [Y]);
        both(loop, twin, (m) => m.setGazeTarget(0.8, 0.6));
        const out = loop.run(500);
        expectSame(out, twin.run(500), [Y]);
        const held = loop.run(4000);
        expectSame(held, twin.run(4000), [Y]);
        expect(last(held, X)).toBeCloseTo(0.8, 5);
        expect(last(held, Y)).toBeCloseTo(0.6, 5);

        both(loop, twin, (m) => m.clearGazeTarget());
        const back = loop.run(4000);
        expectSame(back, twin.run(4000), [Y]);
        // EyeballX springs back onto the loop's curve, exactly.
        expect(last(back, X)).toBe(-0.5);
        expect(back.get(X)![0]).toBeGreaterThan(0);
      });

      describe("switching with a target held on", () => {
        const TARGET = [0.6, -0.4] as const;
        const TOLERANCE = 0.05;
        const eyes = { [X]: -0.5, [Y]: 0.3 };

        /** Every eye write in `run` sits on the target. */
        function expectOnTarget(run: Map<string, number[]>): void {
          for (const x of run.get(X)!) {
            expect(Math.abs(x - TARGET[0])).toBeLessThan(TOLERANCE);
          }
          for (const y of run.get(Y)!) {
            expect(Math.abs(y - TARGET[1])).toBeLessThan(TOLERANCE);
          }
        }

        const cases: [string, { fadeIn?: number; fadeOut?: number }][] = [
          ["the default fades", {}],
          ["zero fades", { fadeIn: 0, fadeOut: 0 }],
        ];

        describe.each(cases)("with %s", (_name, fades) => {
          /** Thinking keys the eyes, Listening only the head; the target is held and reached. */
          function setup() {
            vi.spyOn(Math, "random").mockReturnValue(0.37);
            const h = hosted(
              loopsModel(
                { Thinking: eyes, Listening: { [ANGLE_X]: 2 } },
                fades,
              ),
            );
            h.motion.setGazeTarget(...TARGET);
            h.run(3000);
            return h;
          }

          it("Idle, Thinking, Idle keeps the eyes on the target", () => {
            const h = setup();
            h.motion.setLoop("Thinking");
            expectOnTarget(h.run(2000));
            h.motion.setLoop(DEFAULT_LOOP);
            expectOnTarget(h.run(2000));
          });

          it("Thinking, Idle, Thinking keeps the eyes on the target, long after the landing", () => {
            const h = setup();
            h.motion.setLoop("Thinking");
            expectOnTarget(h.run(2000));
            h.motion.setLoop(DEFAULT_LOOP);
            expectOnTarget(h.run(3000));
            h.motion.setLoop("Thinking");
            expectOnTarget(h.run(2000));
          });

          // The fade to Idle lasts 25 frames at the default and none at zero,
          // so these k straddle the landing update, whichever way the float sum falls.
          // Zero fades cut on update 1, so one late k is all that adds.
          const zero = fades.fadeIn === 0;
          it.each(zero ? [1, 30] : [1, 12, 23, 24, 25, 26, 27, 28, 30])(
            "Thinking, Idle, Thinking after %i updates keeps the eyes on the target",
            (k) => {
              const h = setup();
              h.motion.setLoop("Thinking");
              expectOnTarget(h.run(2000));
              h.motion.setLoop(DEFAULT_LOOP);
              expectOnTarget(h.run(k * FRAME_MS));
              h.motion.setLoop("Thinking");
              expectOnTarget(h.run(2000));
            },
          );

          it.each(zero ? [1, 30] : [1, 5, 24, 25, 26, 27, 30])(
            "Thinking, a head-only loop, Thinking after %i updates keeps the eyes on the target",
            (k) => {
              const h = setup();
              h.motion.setLoop("Thinking");
              expectOnTarget(h.run(2000));
              h.motion.setLoop("Listening");
              expectOnTarget(h.run(k * FRAME_MS));
              h.motion.setLoop("Thinking");
              expectOnTarget(h.run(2000));
            },
          );

          it("a head-only loop, then the eye-keying one, keeps the eyes on the target", () => {
            const h = setup();
            h.motion.setLoop("Listening");
            expectOnTarget(h.run(2000));
            h.motion.setLoop("Thinking");
            expectOnTarget(h.run(2000));
          });
        });
      });

      describe("releasing", () => {
        it("a target cleared on the procedural Idle is not chased after a later setLoop", () => {
          vi.spyOn(Math, "random").mockReturnValue(0.37);
          const h = hosted(loopsModel({ Thinking: { [X]: -0.5, [Y]: 0.3 } }));
          h.motion.setGazeTarget(0.6, -0.4);
          h.run(2000);
          h.motion.clearGazeTarget();
          h.run(2000);

          h.motion.setLoop("Thinking");
          const after = h.run(3000);
          // From the idle's eyes to the curve, never out toward the old target.
          expect(Math.max(...after.get(X)!)).toBeLessThan(0.1);
          expect(Math.min(...after.get(Y)!)).toBeGreaterThan(-0.1);
          expect(last(after, X)).toBe(-0.5);
          expect(last(after, Y)).toBe(0.3);
        });
      });

      describe("cleared, one update, then a cut", () => {
        const CUT = { fadeIn: 0, fadeOut: 0 };
        /** The release's own pace: a one-unit offset on these springs steps well under this. */
        const RELEASE_STEP = 0.15;

        function cutAfterClear(second?: { [id: string]: number }) {
          vi.spyOn(Math, "random").mockReturnValue(0.37);
          const m = loopsModel(
            { Thinking: { [X]: -0.5 }, ...(second ? { Second: second } : {}) },
            CUT,
          );
          const h = hosted(m);
          const twin = hosted(model());
          h.motion.setLoop("Thinking");
          h.run(1000);
          twin.run(1000);
          both(h, twin, (mo) => mo.setGazeTarget(0.5, 0));
          const reached = h.run(3000);
          twin.run(3000);
          expect(last(reached, X)).toBeCloseTo(0.5, 5);

          both(h, twin, (mo) => mo.clearGazeTarget());
          const one = h.run(FRAME_MS);
          twin.run(FRAME_MS);
          h.motion.setLoop(second ? "Second" : DEFAULT_LOOP);
          const after = h.run(4000);
          const twinAfter = twin.run(4000);
          return {
            xs: [last(reached, X), ...one.get(X)!, ...after.get(X)!],
            after,
            twinAfter,
          };
        }

        it("to the procedural Idle keeps every step within the release's bound and ends on the idle's value", () => {
          const { xs, after, twinAfter } = cutAfterClear();
          expect(largestStep(xs)).toBeLessThan(RELEASE_STEP);
          expect(last(after, X)).toBe(last(twinAfter, X));
        });

        it("to a second eye-keying loop keeps every step within the release's bound and ends on its curve", () => {
          const { xs, after } = cutAfterClear({ [X]: 0.2 });
          expect(largestStep(xs)).toBeLessThan(RELEASE_STEP);
          expect(last(after, X)).toBe(0.2);
        });
      });
    });
  });
});
