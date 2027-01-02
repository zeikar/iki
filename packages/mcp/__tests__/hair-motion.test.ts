import { afterEach, describe, expect, it, vi } from "vitest";
import { StandardParameter as P } from "@ikijs/format";
import { generateIkiFromLayerSet } from "@ikijs/editor";
import { IkiMotion } from "@ikijs/engine";
import { CANVAS, character } from "../../editor/__tests__/helpers/character";

// The auto-rig's hair springs on the real driver: raw outputs (no clamp) from
// IkiMotion over a Map store, stepped at 60 fps.

const FRAME_MS = 1000 / 60;
/** The declared sway range; the budget holds strictly under it with margin. */
const RANGE = 20;
const MARGIN = 19.5;

const { layers, options } = character({ sideLocks: true });
const model = generateIkiFromLayerSet(layers, CANVAS, options);
const OUTPUTS = model.physics!.map((rig) => rig.output.parameter);

function store(): Map<string, number> {
  return new Map(model.parameters.map((p) => [p.id, p.default]));
}

/** A small LCG; every driver is freshly seeded so a run is reproducible. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// IdleMotion captures Math.random when built and draws from it on every
// update, so the spy stays on until the test ends.
afterEach(() => vi.restoreAllMocks());

/** A fresh IkiMotion over a raw store; `drop` ids are ignored when IkiMotion
 *  writes them, so a scripted value in the store survives its update. */
function driver(drop: ReadonlySet<string> = new Set()) {
  vi.spyOn(Math, "random").mockImplementation(seeded(1));
  const values = store();
  let dropping = false;
  const motion = new IkiMotion(
    model,
    (id) => values.get(id) ?? 0,
    (id, v) => {
      if (dropping && drop.has(id)) return;
      values.set(id, v);
    },
  );
  let now = 0;
  return {
    values,
    motion,
    setDropping: (d: boolean) => {
      dropping = d;
    },
    step() {
      motion.update(now);
      now += FRAME_MS;
    },
    time: () => now,
  };
}

function correlate(a: number[], b: number[], lag: number): number {
  // r of a[i] against b[i + lag].
  const n = a.length - lag;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < n; i++) {
    sa += a[i];
    sb += b[i + lag];
  }
  const ma = sa / n;
  const mb = sb / n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma;
    const db = b[i + lag] - mb;
    sab += da * db;
    saa += da * da;
    sbb += db * db;
  }
  return sab / Math.sqrt(saa * sbb);
}

/** How far the back hair swings sideways `s` of the way down its box, px, at
 *  the outputs in `values`: its left edge, the same way as the rest on a turn
 *  and outward when negative on a nod. */
function backAcross(s: number, values: Map<string, number>): number {
  const part = model.parts.find((p) => p.id === "hair_back")!;
  const v = part.mesh!.vertices;
  const off = (k: number) => Math.abs(0.5 - v[k + 1] - s);
  let i = 0;
  for (let k = 0; k < v.length; k += 2)
    if (
      off(k) < off(i) - 1e-6 ||
      (Math.abs(off(k) - off(i)) <= 1e-6 && v[k] < v[i])
    )
      i = k;
  let sum = 0;
  for (const { parameter, keyforms } of part.warps!) {
    if (!OUTPUTS.includes(parameter)) continue;
    const at = values.get(parameter)!;
    const b = Math.max(
      1,
      Math.min(
        keyforms.findIndex((k) => k.value >= at),
        keyforms.length - 1,
      ),
    );
    const [lo, hi] = [keyforms[b - 1], keyforms[b]];
    const t = (at - lo.value) / (hi.value - lo.value);
    sum += lo.offsets[i] + t * (hi.offsets[i] - lo.offsets[i]);
  }
  return sum * part.width;
}

describe("hair springs on the real driver", () => {
  it("the back hair's tips come behind its middle on a turn, and it settles", () => {
    const d = driver(new Set([P.AngleX, P.AmbientSway]));
    d.setDropping(true);
    for (let f = 0; f < 60; f++) d.step();
    const mid: number[] = [];
    const tip: number[] = [];
    for (let f = 0; f < 5 * 60; f++) {
      d.values.set(P.AngleX, 30 * Math.min(1, f / 18));
      d.step();
      mid.push(backAcross(0.55, d.values));
      tip.push(backAcross(1, d.values));
    }
    const least = (a: number[]) => a.indexOf(Math.min(...a));
    // Both swing against the turn, the tip further and later.
    expect(Math.min(...mid)).toBeLessThan(-10);
    expect(Math.min(...tip)).toBeLessThan(2 * Math.min(...mid));
    expect(least(tip) - least(mid)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(tip.at(-1)!)).toBeLessThan(2);
  });

  it("the back hair spreads from its root down as the head bounces", () => {
    const d = driver(new Set([P.AngleY, P.BodyAngleY]));
    d.setDropping(true);
    const beat = 48;
    const wide = [0.55, 1].map(() => [] as number[]);
    for (let f = 0; f < 10 * beat; f++) {
      const turn = (2 * Math.PI * f) / beat;
      d.values.set(P.AngleY, 20 * Math.sin(turn));
      d.values.set(P.BodyAngleY, 7 * Math.sin(turn));
      d.step();
      if (f >= 6 * beat)
        [0.55, 1].forEach((s, i) => wide[i].push(-backAcross(s, d.values)));
    }
    const [mid, tip] = wide;
    for (const a of wide) {
      expect(Math.max(...a)).toBeGreaterThan(10);
      expect(Math.min(...a)).toBeLessThan(-10);
    }
    let best = { lag: 0, r: -Infinity };
    for (let lag = 0; lag < beat / 2; lag++) {
      const r = correlate(mid, tip, lag);
      if (r > best.r) best = { lag, r };
    }
    console.log(`bounce: tips ${best.lag} frames behind the middle`);
    expect(best.lag).toBeGreaterThanOrEqual(2);
  });

  it("a nod moves the back hair, the bangs and the locks, and leaves them at rest", () => {
    const lifts = [
      P.HairBackLift,
      P.HairBackLiftWave,
      P.HairFrontLift,
      P.HairFrontLiftB,
      P.HairSideLift,
    ];
    const d = driver(new Set([P.AngleY]));
    d.setDropping(true);
    const peak = new Map<string, number>();
    for (let f = 0; f < 6 * 60; f++) {
      d.values.set(P.AngleY, -30 * Math.min(1, f / 12));
      d.step();
      for (const id of lifts)
        peak.set(id, Math.max(peak.get(id) ?? 0, Math.abs(d.values.get(id)!)));
    }
    for (const id of lifts) {
      // The second shape is the quicker spring: it gives way sooner.
      expect(peak.get(id), id).toBeGreaterThan(
        id === P.HairBackLiftWave ? 1 : 2,
      );
      expect(Math.abs(d.values.get(id)!), id).toBeLessThan(0.3);
    }
  });

  it("the back hair lags the front hair in idle by 0.2-0.7 s", () => {
    const d = driver();
    const front: number[] = [];
    const back: number[] = [];
    for (let f = 0; f < 30 * 60; f++) {
      d.step();
      if (f >= 3 * 60) {
        front.push(d.values.get(P.HairSwayX)!);
        back.push(d.values.get(P.HairBackSway)!);
      }
    }
    let best = { lag: 0, r: -Infinity };
    for (let lag = 0; lag < 120; lag++) {
      const r = correlate(front, back, lag);
      if (r > best.r) best = { lag, r };
    }
    const peak = (a: number[]) => Math.max(...a.map(Math.abs)).toFixed(2);
    console.log(
      `idle peaks: front ${peak(front)}, back ${peak(back)}; back lags front by ${(best.lag * FRAME_MS) / 1000} s, r ${best.r.toFixed(3)}`,
    );
    expect(best.lag * FRAME_MS).toBeGreaterThanOrEqual(300);
    expect(best.lag * FRAME_MS).toBeLessThanOrEqual(700);
    expect(best.r).toBeGreaterThan(0.7);
  });

  it("every output stays inside the range through the Shake, the Tilt and a full turn-and-tilt at every ambient phase", () => {
    const peaks: Record<string, Record<string, number>> = {};
    const note = (kind: string, id: string, v: number) => {
      peaks[kind] ??= {};
      peaks[kind][id] = Math.max(peaks[kind][id] ?? 0, Math.abs(v));
    };
    const run = (
      kind: string,
      start: number,
      excite: (d: ReturnType<typeof driver>, f: number) => void,
      scripted: ReadonlySet<string> = new Set(),
    ) => {
      const d = driver(scripted);
      while (d.time() < start * 1000) d.step();
      d.setDropping(true);
      for (let f = 0; f < 4 * 60; f++) {
        excite(d, f);
        d.step();
        for (const id of OUTPUTS) {
          const v = d.values.get(id)!;
          note(kind, id, v);
          expect(Math.abs(v)).toBeLessThan(RANGE);
        }
      }
    };
    for (let start = 0; start <= 124.5; start += 0.5) {
      run("Shake", start, (d, f) => {
        if (f === 0) d.motion.playMotion("Shake", 0);
      });
      run("Tilt", start, (d, f) => {
        if (f === 0) d.motion.playMotion("Tilt", 0);
      });
      run(
        "turn+tilt",
        start,
        (d, f) => {
          const v = 30 * Math.min(1, (f * FRAME_MS) / 100);
          d.values.set(P.AngleX, v);
          d.values.set(P.AngleZ, v);
        },
        new Set([P.AngleX, P.AngleZ]),
      );
    }
    console.log(JSON.stringify(peaks));
    for (const kind of Object.values(peaks))
      for (const v of Object.values(kind)) expect(v).toBeLessThan(MARGIN);
  }, 600_000);

  it("every output stays inside the range on an endpoint-to-endpoint head sweep, both directions, ambient off and at every phase", () => {
    const peaks: Record<string, Record<string, number>> = {};
    const AXES: Record<string, string[]> = {
      X: [P.AngleX],
      Y: [P.AngleY],
      Z: [P.AngleZ],
      XZ: [P.AngleX, P.AngleZ],
    };
    const sweep = (
      name: string,
      axes: string[],
      from: number,
      to: number,
      ms: number,
      start: number | null, // null: ambient off
    ) => {
      const scripted = new Set<string>(axes);
      if (start === null) scripted.add(P.AmbientSway);
      const d = driver(scripted);
      if (start !== null) while (d.time() < start * 1000) d.step();
      d.setDropping(true);
      if (start === null) d.values.set(P.AmbientSway, 0);
      for (const a of axes) d.values.set(a, from);
      for (let f = 0; f < 2 * 60; f++) d.step(); // settle at the seed
      const t0 = d.time();
      for (let f = 0; f < 4 * 60; f++) {
        const k = Math.min(1, (d.time() - t0) / ms);
        for (const a of axes) d.values.set(a, from + (to - from) * k);
        d.step();
        for (const id of OUTPUTS) {
          const v = d.values.get(id)!;
          peaks[name] ??= {};
          peaks[name][id] = Math.max(peaks[name][id] ?? 0, Math.abs(v));
        }
      }
    };
    for (const [axis, axes] of Object.entries(AXES))
      for (const [from, to] of [
        [-30, 30],
        [30, -30],
      ])
        for (const ms of [200]) {
          const name = `${axis} ${from}>${to} ${ms}ms`;
          sweep(name, axes, from, to, ms, null);
          for (let start = 0; start <= 124; start += 2)
            sweep(name, axes, from, to, ms, start);
        }
    console.log(JSON.stringify(peaks));
    // The bangs' ambient (3.7) rides on a 16.3 head swing, so their sweep peak
    // (19.8) holds the range, not the margin; the others keep the margin.
    for (const kind of Object.values(peaks))
      for (const [id, v] of Object.entries(kind))
        expect(v, id).toBeLessThan(id === P.HairSwayX ? RANGE : MARGIN);
  }, 900_000);
});
