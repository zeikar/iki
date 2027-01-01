import { describe, expect, it } from "vitest";
import type { IkiGrid2DWarp, IkiParameter, IkiWarp } from "@ikijs/format";
import { ParameterStore } from "@ikijs/engine";
import {
  applyPartKeyforms,
  applyWarps,
  dropZeroOffsets,
  dropZeroOffsets2d,
} from "../src/warp";

// --- helpers ------------------------------------------------------------------

function makeStore(params: IkiParameter[] = []): ParameterStore {
  return new ParameterStore(params);
}

// 2-vertex rest fixture: [x0, y0, x1, y1]
const REST = new Float32Array([0, 0, 1, 0]);

const PARAM_ANGLE_X: IkiParameter = {
  id: "ParamAngleX",
  min: -30,
  max: 30,
  default: 0,
};

// --- (a) single keyform -------------------------------------------------------

describe("applyWarps — single keyform", () => {
  it("applies its offsets regardless of the live value", () => {
    const warp: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [{ value: 0, offsets: [1, 2, 3, 4] }],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    const out = new Float32Array(4);

    // Value well above the single keyform's value — should still use that keyform.
    store.set("ParamAngleX", 25);
    applyWarps(REST, [warp], store, out);

    expect(out[0]).toBeCloseTo(0 + 1);
    expect(out[1]).toBeCloseTo(0 + 2);
    expect(out[2]).toBeCloseTo(1 + 3);
    expect(out[3]).toBeCloseTo(0 + 4);
  });
});

// --- (b) value below first keyform → clamp to first -------------------------

describe("applyWarps — clamp below first keyform", () => {
  it("uses first keyform offsets when value is below first keyform value", () => {
    const warp: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [
        { value: -10, offsets: [5, 6, 7, 8] },
        { value: 10, offsets: [1, 2, 3, 4] },
      ],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    store.set("ParamAngleX", -30); // below -10
    const out = new Float32Array(4);

    applyWarps(REST, [warp], store, out);

    // Should use ks[0].offsets: [5, 6, 7, 8]
    expect(out[0]).toBeCloseTo(0 + 5);
    expect(out[1]).toBeCloseTo(0 + 6);
    expect(out[2]).toBeCloseTo(1 + 7);
    expect(out[3]).toBeCloseTo(0 + 8);
  });
});

// --- (c) value above last keyform → clamp to last ---------------------------

describe("applyWarps — clamp above last keyform", () => {
  it("uses last keyform offsets when value is above last keyform value", () => {
    const warp: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [
        { value: -10, offsets: [5, 6, 7, 8] },
        { value: 10, offsets: [1, 2, 3, 4] },
      ],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    store.set("ParamAngleX", 30); // above 10
    const out = new Float32Array(4);

    applyWarps(REST, [warp], store, out);

    // Should use ks[last].offsets: [1, 2, 3, 4]
    expect(out[0]).toBeCloseTo(0 + 1);
    expect(out[1]).toBeCloseTo(0 + 2);
    expect(out[2]).toBeCloseTo(1 + 3);
    expect(out[3]).toBeCloseTo(0 + 4);
  });
});

// --- (d) value exactly on a keyform value ------------------------------------

describe("applyWarps — value exactly on keyform", () => {
  it("uses that keyform's offsets exactly", () => {
    const warp: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [
        { value: -10, offsets: [5, 6, 7, 8] },
        { value: 0, offsets: [1, 2, 3, 4] },
        { value: 10, offsets: [9, 8, 7, 6] },
      ],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    store.set("ParamAngleX", 0); // exactly on middle keyform
    const out = new Float32Array(4);

    applyWarps(REST, [warp], store, out);

    // v === ks[1].value == 0, so lo=ks[1], hi=ks[2], t=0 → exactly ks[1].offsets
    expect(out[0]).toBeCloseTo(0 + 1);
    expect(out[1]).toBeCloseTo(0 + 2);
    expect(out[2]).toBeCloseTo(1 + 3);
    expect(out[3]).toBeCloseTo(0 + 4);
  });
});

// --- (e) midway lerp ---------------------------------------------------------

describe("applyWarps — midway interpolation", () => {
  it("linearly interpolates offsets and adds to rest", () => {
    const warp: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [
        { value: -10, offsets: [0, 0, 0, 0] },
        { value: 10, offsets: [4, 6, 8, 10] },
      ],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    store.set("ParamAngleX", 0); // midway between -10 and 10 → t=0.5
    const out = new Float32Array(4);

    applyWarps(REST, [warp], store, out);

    // t=0.5: offsets = 0 + (4-0)*0.5=2, 0+(6)*0.5=3, 0+(8)*0.5=4, 0+(10)*0.5=5
    // out = rest + offsets = [0+2, 0+3, 1+4, 0+5]
    expect(out[0]).toBeCloseTo(2);
    expect(out[1]).toBeCloseTo(3);
    expect(out[2]).toBeCloseTo(5);
    expect(out[3]).toBeCloseTo(5);
  });
});

// --- (f) undefined warps → identity copy ------------------------------------

describe("applyWarps — undefined warps", () => {
  it("copies rest into out unchanged when warps is undefined", () => {
    const out = new Float32Array(4);
    applyWarps(REST, undefined, makeStore(), out);

    expect(out[0]).toBe(REST[0]);
    expect(out[1]).toBe(REST[1]);
    expect(out[2]).toBe(REST[2]);
    expect(out[3]).toBe(REST[3]);
  });
});

// --- (g) two warps accumulate additively -------------------------------------

describe("applyWarps — multiple warps accumulate additively", () => {
  it("adds contributions from two warps together", () => {
    const warp1: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [{ value: 0, offsets: [1, 0, 0, 0] }],
    };
    const warp2: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [{ value: 0, offsets: [0, 2, 0, 3] }],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    store.set("ParamAngleX", 0);
    const out = new Float32Array(4);

    applyWarps(REST, [warp1, warp2], store, out);

    // rest=[0,0,1,0] + warp1=[1,0,0,0] + warp2=[0,2,0,3]
    expect(out[0]).toBeCloseTo(0 + 1 + 0); // 1
    expect(out[1]).toBeCloseTo(0 + 0 + 2); // 2
    expect(out[2]).toBeCloseTo(1 + 0 + 0); // 1
    expect(out[3]).toBeCloseTo(0 + 0 + 3); // 3
  });
});

// --- (h) out mutated in place, rest unmutated --------------------------------

describe("applyWarps — no allocation, rest preserved", () => {
  it("writes into the provided out buffer without mutating rest", () => {
    const warp: IkiWarp = {
      parameter: "ParamAngleX",
      keyforms: [{ value: 0, offsets: [10, 20, 30, 40] }],
    };
    const store = makeStore([PARAM_ANGLE_X]);
    store.set("ParamAngleX", 0);

    const rest = new Float32Array([0, 0, 1, 0]);
    const out = new Float32Array(4);
    const restSnapshot = Array.from(rest);

    applyWarps(rest, [warp], store, out);

    // rest is unchanged
    expect(Array.from(rest)).toEqual(restSnapshot);

    // out is mutated in place (not reallocated)
    expect(out[0]).toBeCloseTo(0 + 10);
    expect(out[1]).toBeCloseTo(0 + 20);
    expect(out[2]).toBeCloseTo(1 + 30);
    expect(out[3]).toBeCloseTo(0 + 40);
  });
});

// --- applyPartKeyforms ----------------------------------------------------------

const PARAM_Y: IkiParameter = {
  id: "ParamAngleY",
  min: -30,
  max: 30,
  default: 0,
};

// Two vertices; the corners (x, y) in {-30, 30}^2, row-major (j * 2 + i).
function grid2d(corners: number[][]): IkiGrid2DWarp {
  return {
    parameter: "ParamAngleX",
    parameterY: "ParamAngleY",
    valuesX: [-30, 30],
    valuesY: [-30, 30],
    keyforms2d: corners.map((offsets) => ({ offsets })),
  };
}
const ZERO = [0, 0, 0, 0];

describe("applyPartKeyforms", () => {
  const store = () => makeStore([PARAM_ANGLE_X, PARAM_Y]);
  const oneD: IkiWarp = {
    parameter: "ParamAngleX",
    keyforms: [
      { value: -30, offsets: [0, 0, 0, 0] },
      { value: 30, offsets: [3, 0, 3, 0] },
    ],
  };

  it("equals applyWarps without a warp2d", () => {
    const s = store();
    s.set("ParamAngleX", 15);
    const a = new Float32Array(4);
    const b = new Float32Array(4);
    applyWarps(REST, [oneD], s, a);
    applyPartKeyforms(REST, [oneD], [], s, b);
    expect(Array.from(b)).toEqual(Array.from(a));
  });

  it("lands each corner's offsets and blends the middle", () => {
    const w = grid2d([ZERO, ZERO, ZERO, [4, 8, 0, 0]]);
    const s = store();
    const out = new Float32Array(4);
    s.set("ParamAngleX", 30);
    s.set("ParamAngleY", 30);
    applyPartKeyforms(REST, undefined, [w], s, out);
    expect(Array.from(out)).toEqual([4, 8, 1, 0]);
    s.set("ParamAngleX", 30);
    s.set("ParamAngleY", -30);
    applyPartKeyforms(REST, undefined, [w], s, out);
    expect(Array.from(out)).toEqual([0, 0, 1, 0]);
    s.set("ParamAngleX", 0);
    s.set("ParamAngleY", 0);
    applyPartKeyforms(REST, undefined, [w], s, out);
    expect(out[0]).toBeCloseTo(1);
    expect(out[1]).toBeCloseTo(2);
  });

  it("sums with a 1D warp on the same parameter", () => {
    const w = grid2d([ZERO, [1, 0, 0, 0], ZERO, [1, 0, 0, 0]]);
    const s = store();
    s.set("ParamAngleX", 30);
    const out = new Float32Array(4);
    applyPartKeyforms(REST, [oneD], [w], s, out);
    expect(Array.from(out)).toEqual([0 + 3 + 1, 0, 1 + 3, 0]);
  });

  it("sums every two-parameter warp, on the same pair or not", () => {
    const x = grid2d([ZERO, [1, 0, 0, 0], ZERO, [1, 0, 0, 0]]);
    const y = grid2d([ZERO, ZERO, [0, 2, 0, 0], [0, 2, 0, 0]]);
    const s = store();
    s.set("ParamAngleX", 30);
    s.set("ParamAngleY", 30);
    const out = new Float32Array(4);
    applyPartKeyforms(REST, undefined, [x, y], s, out);
    expect(Array.from(out)).toEqual([1, 2, 1, 0]);
  });

  it("clamps outside the stops", () => {
    const w = grid2d([ZERO, [5, 0, 0, 0], ZERO, [5, 0, 0, 0]]);
    const s = store();
    const out = new Float32Array(4);
    s.set("ParamAngleX", 500);
    applyPartKeyforms(REST, undefined, [w], s, out);
    expect(out[0]).toBe(5);
  });

  it("leaves every component equal to the 1D result with all-zero corners", () => {
    const w = grid2d([ZERO, ZERO, ZERO, ZERO]);
    const s = store();
    s.set("ParamAngleX", 12.5);
    s.set("ParamAngleY", -7);
    const a = new Float32Array(4);
    const b = new Float32Array(4);
    applyWarps(REST, [oneD], s, a);
    applyPartKeyforms(REST, [oneD], [w], s, b);
    expect(Array.from(b)).toEqual(Array.from(a));
  });

  it("does not write rest", () => {
    const rest = Float32Array.from(REST);
    const s = store();
    s.set("ParamAngleX", 30);
    s.set("ParamAngleY", 30);
    applyPartKeyforms(
      rest,
      [oneD],
      [grid2d([ZERO, ZERO, ZERO, [9, 9, 9, 9]])],
      s,
      new Float32Array(4),
    );
    expect(Array.from(rest)).toEqual(Array.from(REST));
  });
});

// --- all-zero keyforms as empty lists -----------------------------------------

describe("dropZeroOffsets", () => {
  const ZERO = [0, 0, 0, 0];
  const A = [0.1, -0.7, 3.3, 0];
  const B = [-5.1, 0.2, 0, 9.9];
  const stops = [-30, -10, 10, 30];
  const values = [-30, -23.7, -10, -3.1, 0, 7.9, 10, 11.3, 30];
  const params = [PARAM_ANGLE_X, { ...PARAM_ANGLE_X, id: "ParamAngleY" }];

  it("lands every value where the whole lists do, and leaves the model's own alone", () => {
    const warps: IkiWarp[] = [
      [ZERO, A, ZERO, ZERO],
      [A, B, ZERO, B],
      [ZERO, ZERO, ZERO, ZERO],
    ].map((offsets) => ({
      parameter: "ParamAngleX",
      keyforms: offsets.map((o, i) => ({ value: stops[i], offsets: o })),
    }));
    const warps2d: IkiGrid2DWarp[] = [
      [ZERO, A, B, ZERO, ZERO, ZERO, A, ZERO, B],
      [A, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO, B],
      Array<number[]>(9).fill(ZERO),
    ].map((offsets) => ({
      parameter: "ParamAngleX",
      parameterY: "ParamAngleY",
      valuesX: [-30, 0, 30],
      valuesY: [-30, 0, 30],
      keyforms2d: offsets.map((o) => ({ offsets: o })),
    }));
    const before = JSON.stringify([warps, warps2d]);
    const short = dropZeroOffsets(warps);
    const short2d = dropZeroOffsets2d(warps2d);
    expect(short[0].keyforms.map((k) => k.offsets.length)).toEqual([
      0, 4, 0, 0,
    ]);
    expect(short[0].keyforms[1].offsets).toBe(A);
    expect(JSON.stringify([warps, warps2d])).toBe(before);

    const store = makeStore(params);
    for (const x of values) {
      for (const y of values) {
        store.set("ParamAngleX", x);
        store.set("ParamAngleY", y);
        const whole = new Float32Array(4);
        const dropped = new Float32Array(4);
        applyPartKeyforms(REST, warps, warps2d, store, whole);
        applyPartKeyforms(REST, short, short2d, store, dropped);
        expect(Array.from(dropped)).toEqual(Array.from(whole));
      }
    }
  });
});
