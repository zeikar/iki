/**
 * How the hair moves behind the head: the springs, and the shape each one
 * draws (AUTO-RIG.md, "Hair sway").
 *
 * A strand hung from its root moves as a sum of fixed shapes, each on a spring
 * of its own: shape k is J0(j_k √(1 − s)) at s down the strand (0 its root, 1
 * its tip), its frequency goes with j_k, and a jerk of the root drives it by
 * 2 / (j_k J1(j_k)). A `lag` input's output is that shape's amount as it
 * stands, so two springs on the head's motion swing the back hair as a strand
 * does, its tip behind its middle, with nothing the engine lacks: two for a
 * turn, which carry it aside, and two for a nod, which carry it apart.
 */

import {
  StandardParameter as P,
  type IkiMesh,
  type IkiPhysics,
  type IkiPhysicsInput,
  type IkiWarp,
} from "@ikijs/format";
import { localWarp, SWAY_RANGE } from "./drivers";
import { sideRootBlend } from "./fields";
import { type HeadFrame } from "./head";
import { boxOfLayer, bw, clamp, smoothstep, type Box } from "./layout";
import { type LayerInput } from "./types";

// --- the measured hair ------------------------------------------------------

/** The back hair hangs free from this far above the eye row down, hh: above it
 *  the head carries it. */
const BACK_ROOT = 0.35;
/** The least free hair a layer has, hh, however short it is drawn. */
const LEAST_FREE = 0.5;
/** The bangs lift between these heights over the eye row, hh: from the first
 *  down, in full at the second. */
const FRINGE = { top: 1.15, full: -0.15 };
/** Half the forehead the bangs lift over, hh: the strands past it are long and
 *  lie on the cheek. Less where a side lock starts further in. */
const BROW_HALF = 0.56;
/** Where each hair layer hangs free, model px. */
export interface HairSwing {
  axisX: number;
  eyeY: number;
  hh: number;
  /** The back hair: its root, and the lowest tip that swings on its spring. */
  back?: { root: number; tip: number; half: number; cut: boolean };
  /** The longer side lock's free length, hh. */
  side?: number;
  /** Half the width of what lifts over the forehead. */
  browHalf: number;
  /** How much room remains for the bangs to spread at full yaw. */
  turnCos?: number;
}

/**
 * Reads the hair off the layers. `riders` are the boxes of the custom parts
 * baked on the back hair's sway (twin tails): the spring swings them as well,
 * so its strand is as long as the longest.
 */
export function measureHair(
  f: HeadFrame,
  byRole: ReadonlyMap<string, LayerInput>,
  riders: Box[] = [],
  turnCos?: number,
): HairSwing {
  const back = byRole.get("hair_back");
  const out: HairSwing = {
    axisX: f.axisX,
    eyeY: f.eyeY,
    hh: f.hh,
    browHalf: BROW_HALF * f.hh,
    turnCos,
  };
  if (back !== undefined) {
    const b = boxOfLayer(back);
    const tip = Math.min(b.y0, ...riders.map((r) => r.y0));
    out.back = {
      root: Math.min(
        b.y1,
        Math.max(f.eyeY + BACK_ROOT * f.hh, tip + LEAST_FREE * f.hh),
      ),
      tip,
      half: bw(b) / 2,
      // Hair the canvas cuts off holds at that edge, or its cut end shows.
      cut: f.backHairCut,
    };
  }
  for (const role of ["hair_side_L", "hair_side_R"] as const) {
    const lock = byRole.get(role);
    if (lock === undefined) continue;
    const b = boxOfLayer(lock);
    const { rootEnd } = sideRootBlend(f, role, b);
    out.side = Math.max(out.side ?? LEAST_FREE, (rootEnd - b.y0) / f.hh);
    // A lock carries on from the bangs' cut end, so they hold still over it.
    const runs = f.hairRuns(role, rootEnd - 0.5);
    const edges = runs !== undefined && runs.length > 0 ? runs : [b.x0, b.x1];
    out.browHalf = Math.min(
      out.browHalf,
      ...edges.map((x) => Math.abs(x - f.axisX)),
    );
  }
  return out;
}

// --- the springs --------------------------------------------------------------

/** The first two roots of J0. */
const ROOTS = [2.4048, 5.5201] as const;
/** What a jerk of the root puts into each shape, 2 / (j_k J1(j_k)). */
const DRIVE = [1.602, -1.065] as const;
/** A real head's eye row to chin, metres: what makes a drawn length one. */
const HH_METRES = 0.115;
/** Output per unit of a spring, so that the ±20 range is 3.3 units; one unit is
 *  what the head's whole turn gives at once. */
const SCALE = 6;
/** Each spring's damping ratio. */
const ZETA = {
  backSway: 0.24,
  backWave: 0.22,
  // Heavier than the turn's: the shapes then pass the swing down the strand,
  // its tips up to 0.2 s behind its root, rather than ring in step.
  backLift: 0.45,
  backLiftWave: 0.35,
  side: 0.26,
  fringe: 0.32,
};
/** The bangs' free length, hh, and how far apart their two springs are tuned:
 *  neighbouring strands lift out of step. */
const FRINGE_LENGTH = 1.3;
const FRINGE_SPLIT = [0.86, 1.16] as const;

/** The slowest swing of a strand `length` hh long, Hz. */
export function strandHz(length: number): number {
  const metres = HH_METRES * Math.max(LEAST_FREE, length);
  return ((ROOTS[0] / 2) * Math.sqrt(9.81 / metres)) / (2 * Math.PI);
}

const round = (v: number, step: number) =>
  Number((Math.round(v / step) * step).toFixed(4));

function spring(hz: number, zeta: number) {
  const w = 2 * Math.PI * hz;
  return {
    mass: 1,
    stiffness: round(w * w, 0.01),
    damping: round(2 * zeta * w, 0.001),
  };
}

/**
 * The hair's springs. `declared` are the model's parameters: a bust without a
 * body has no body angles to lag. Without `swing` (the checks that run before
 * the head is measured) their ids and outputs are right and their constants
 * are not.
 *
 * The bangs and the locks swing on `hairSway` and `hairTilt`. Both head inputs
 * lag: the hair trails a turn or tilt, overshoots and settles back to rest
 * while the head holds, since a held pose is the rig's job, not the spring's
 * (`hairHang` and `tiltHang` alone hang the hair under a roll). An instant
 * step of the head to its end swings the output at most scale × weight, 14 and
 * 9. `hairSway` also follows the idle's ambient sway at a quarter weight: a
 * lagging spring barely stirs under the idle's slow head sway, so this is the
 * hair's visible drift in idle. f₀ 1.40 Hz and ζ 0.40 (damping 7) let the hair
 * swing out and settle within about one overshoot; a lighter ζ 0.25 rang twice for ~0.8 s
 * after the Shake, and at the bangs' travel that read as jitter. Scale 14 is
 * picked so the Shake clip with the ambient at its peak stays inside the ±20
 * sway range.
 *
 * The rest swing as strands of their own length (`strandHz`).
 */
export function hairPhysics(
  roles: ReadonlySet<string>,
  declared: ReadonlySet<string>,
  swing?: HairSwing,
): IkiPhysics[] {
  const lag = (inputs: [string, number][]): IkiPhysicsInput[] =>
    inputs
      .filter(([id]) => declared.has(id))
      .map(([parameter, weight]) => ({ parameter, weight, mode: "lag" }));
  const across = lag([
    [P.AngleX, 1],
    [P.AngleZ, 0.5],
    [P.BodyAngleX, 0.5],
    [P.BodyAngleZ, 0.6],
  ]);
  const down = lag([
    [P.AngleY, 1],
    [P.BodyAngleY, 0.5],
  ]);
  const rig = (
    id: string,
    parameter: string,
    inputs: IkiPhysicsInput[],
    hz: number,
    zeta: number,
  ): IkiPhysics => ({
    id,
    inputs,
    output: { parameter, scale: SCALE },
    ...spring(hz, zeta),
  });
  const front = { mass: 1, stiffness: 77, damping: 7 };
  const rigs: IkiPhysics[] = [
    {
      id: "hairSway",
      inputs: [
        { parameter: P.AngleX, weight: 1, mode: "lag" },
        { parameter: P.AmbientSway, weight: 0.25 },
      ],
      output: { parameter: P.HairSwayX, scale: 14 },
      ...front,
    },
    {
      id: "hairTilt",
      input: { parameter: P.AngleZ, weight: 1, mode: "lag" },
      output: { parameter: P.HairSwayZ, scale: 9 },
      ...front,
    },
  ];
  if (roles.has("hair_back")) {
    // The ambient lags on both: followed, it moved the back hair in step with
    // the bangs all through the idle, and so it comes 0.3 to 0.5 s behind.
    const b = swing?.back;
    const hz = strandHz(b === undefined ? 1 : (b.root - b.tip) / swing!.hh);
    rigs.push(
      rig(
        "hairBack",
        P.HairBackSway,
        [...across, { parameter: P.AmbientSway, weight: 1.1, mode: "lag" }],
        hz,
        ZETA.backSway,
      ),
      rig(
        "hairBackWave",
        P.HairBackWave,
        [...across, { parameter: P.AmbientSway, weight: 1.33, mode: "lag" }],
        (hz * ROOTS[1]) / ROOTS[0],
        ZETA.backWave,
      ),
      rig("hairBackLift", P.HairBackLift, down, hz, ZETA.backLift),
      rig(
        "hairBackLiftWave",
        P.HairBackLiftWave,
        down,
        (hz * ROOTS[1]) / ROOTS[0],
        ZETA.backLiftWave,
      ),
    );
  }
  const fringeHz = strandHz(FRINGE_LENGTH);
  rigs.push(
    rig(
      "hairFrontLift",
      P.HairFrontLift,
      down,
      fringeHz * FRINGE_SPLIT[0],
      ZETA.fringe,
    ),
    rig(
      "hairFrontLiftB",
      P.HairFrontLiftB,
      down,
      fringeHz * FRINGE_SPLIT[1],
      ZETA.fringe,
    ),
  );
  if (roles.has("hair_side_L") || roles.has("hair_side_R")) {
    const hz = strandHz(swing?.side ?? 1);
    rigs.push(
      rig(
        "hairSideWave",
        P.HairSideWave,
        [...across, { parameter: P.AmbientSway, weight: 0.3 }],
        hz,
        ZETA.side,
      ),
      rig("hairSideLift", P.HairSideLift, down, hz * 1.15, ZETA.side),
    );
  }
  return rigs;
}

// --- the shapes -----------------------------------------------------------------

/** The hair's own swing at one unit of its spring, hh unless it says otherwise.
 *  Picked by the user from motion renders. */
const TRAVEL = {
  /** The root's jerk on a whole turn, which `DRIVE` shares between the shapes. */
  back: 0.3,
  /** The second shape over the first's share: over 1, a livelier S. */
  wave: 1.2,
  /** The same two on a nod, which carries the back hair apart; and how far up
   *  its tips go. */
  nod: 0.3,
  nodWave: 1.8,
  backUp: 0.06,
  /** On a nod the bangs go apart (at 0.6 hh from the axis) and up. */
  fringeApart: 0.048,
  fringeUp: 0.09,
  /** On a nod a lock's tip goes aside and up, no further for being long: as an
   *  angle it closed Stella's long thin locks like a pair of tongs. */
  sideAside: 0.09,
  sideUp: 0.1,
  /** On a turn a lock curls this far at its tip, radians. */
  sideCurl: 0.26,
};
/** A strand's tip swings no further than this share of its length on the first
 *  shape (31° off plumb) and on the second, whose end is five times as steep;
 *  and on a nod's two, where each side goes its own way and the plan's
 *  `hair.sway` scales the limit too. */
const LIMIT = { back: 0.6, wave: 0.13, nod: 0.12, nodWave: 0.08 };
/** Falling in on a nod, the back hair closes by no more than this share of its
 *  half width on each shape: the far side of a full turn is narrow already, and
 *  with a nod and a tilt at their ends too, 0.25 left its triangles 0.14 of
 *  their area (0.34 without the nod's springs). */
const CLOSE_LIMIT = 0.1;
/** A lock's swing, and how far up a nod takes the back hair's tips, tend to
 *  this many units, however hard the head is thrown. */
const LIFT_LIMIT = 2;
/** The bangs' limit is nearer: what lifts ends within a quarter of a head unit,
 *  and at 2 the strands there were squeezed to 0.23 of their area on the test
 *  character where a turn, a nod, a roll and every swing are at their ends. */
const FRINGE_LIMIT = 1.2;
/** Every swing eases off toward its limit, so it is keyed at one unit too: what
 *  the common motions stay near. */
const STOPS = [-SWAY_RANGE, -SCALE, 0, SCALE, SWAY_RANGE];

/** `x`, easing off toward ±`limit`. */
const soft = (x: number, limit: number) => limit * Math.tanh(x / limit);
/** The units of a spring at output `v`, eased. */
const lifted = (v: number, limit = LIFT_LIMIT) => soft(v / SCALE, limit);

/** J0, as the mean of cos(x sin t) over half a turn. */
function j0(x: number): number {
  const n = 32;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Math.cos(x * Math.sin(((i + 0.5) / n) * Math.PI));
  }
  return sum / n;
}
/** Shape `k` of a hanging strand, `s` of the way down it: 0 at its root, 1 at
 *  its tip. */
export const strandShape = (k: 0 | 1, s: number): number =>
  s <= 0 ? 0 : j0(ROOTS[k] * Math.sqrt(1 - Math.min(1, s)));

/** The back hair on its four springs; `amount` is the plan's `hair.sway`. */
export function backHairSwing(
  mesh: IkiMesh,
  box: Box,
  swing: HairSwing,
  amount: number,
): IkiWarp[] {
  const { root, tip, half, cut } = swing.back!;
  const { hh, axisX } = swing;
  const down = (y: number) => clamp((root - y) / (root - tip), 0, 1);
  const shape = (param: string, k: 0 | 1, travel: number, limit: number) =>
    localWarp(param, mesh, box, STOPS, ([, y], v) => [
      soft(
        (v / SCALE) * amount * travel * DRIVE[k] * hh,
        limit * (root - tip),
      ) * strandShape(k, down(y)),
      0,
    ]);
  const apart = (param: string, k: 0 | 1, travel: number, limit: number) =>
    localWarp(param, mesh, box, STOPS, ([x, y], v) => {
      const s = strandShape(k, down(y));
      // Hair narrower than a head opens by its own width, or its two sides
      // would part further than they are wide.
      const unit = travel * DRIVE[k] * Math.min(hh, half);
      // A common nod comes near this limit, so the plan scales what comes out:
      // going in, more would hardly show.
      const open = amount * soft((v / SCALE) * unit, limit * (root - tip)) * s;
      const by =
        open < 0 ? soft(open, CLOSE_LIMIT * half * Math.min(1, amount)) : open;
      const up =
        k === 1 || cut ? 0 : lifted(v * amount) * hh * s * TRAVEL.backUp;
      return [by * clamp((x - axisX) / half, -1, 1), up];
    });
  return [
    shape(P.HairBackSway, 0, TRAVEL.back, LIMIT.back),
    shape(P.HairBackWave, 1, TRAVEL.back * TRAVEL.wave, LIMIT.wave),
    apart(P.HairBackLift, 0, TRAVEL.nod, LIMIT.nod),
    apart(P.HairBackLiftWave, 1, TRAVEL.nod * TRAVEL.nodWave, LIMIT.nodWave),
  ];
}

/** The bangs over the forehead on a nod, neighbouring strands on one spring or
 *  the other. */
export function bangsLift(
  mesh: IkiMesh,
  box: Box,
  swing: HairSwing,
  amount: number,
): IkiWarp[] {
  const { hh, axisX, eyeY, browHalf, turnCos } = swing;
  const strand = (x: number) =>
    0.5 + 0.5 * Math.cos((2 * Math.PI * (x - axisX)) / (0.55 * hh) + 0.6);
  const lift = (param: string, share: (x: number) => number) =>
    localWarp(param, mesh, box, STOPS, ([x, y], v) => {
      const top = eyeY + FRINGE.top * hh;
      const depth = clamp((top - y) / ((FRINGE.top - FRINGE.full) * hh), 0, 1);
      const over =
        1 -
        smoothstep(
          browHalf * (turnCos === undefined ? 0.54 : 0.3),
          browHalf,
          Math.abs(x - axisX),
        );
      const by = lifted(v * amount, FRINGE_LIMIT) * hh * depth ** 1.4 * over;
      return [
        (by * TRAVEL.fringeApart * (turnCos ?? 1) * (x - axisX)) / (0.6 * hh),
        by * TRAVEL.fringeUp * share(x),
      ];
    });
  return [
    lift(P.HairFrontLift, strand),
    lift(P.HairFrontLiftB, (x) => 1 - strand(x)),
  ];
}

/** A side lock bends about where it leaves the bangs (`rootEnd`), its length
 *  kept: curling behind a turn, and on a nod aside and up. */
export function sideLockSwing(
  mesh: IkiMesh,
  box: Box,
  swing: HairSwing,
  rootEnd: number,
  amount: number,
): IkiWarp[] {
  const { hh, axisX } = swing;
  const length = rootEnd - box.y0;
  const mid = (box.x0 + box.x1) / 2;
  const side = Math.sign(mid - axisX);
  if (length <= 0) return [];
  // Under a head unit long, a lock takes less of the nod the shorter it is, or
  // a stub, wider than it is long, would fold over its root.
  const free = Math.min(1, length / hh) ** 2;
  /** Where (x, y) goes when the strand leans `lean(s)` radians at s. */
  const bend = (lean: (s: number) => number, x: number, y: number) => {
    const s = clamp((rootEnd - y) / length, 0, 1);
    const n = 24;
    let across = 0;
    let down = 0;
    for (let i = 0; i < n; i++) {
      const a = lean(((i + 0.5) / n) * s);
      across += (Math.sin(a) * s * length) / n;
      down += (Math.cos(a) * s * length) / n;
    }
    const a = lean(s);
    const w = x - mid;
    return [
      mid + across + w * Math.cos(a) - x,
      rootEnd - down + w * Math.sin(a) - y,
    ] as const;
  };
  return [
    localWarp(P.HairSideWave, mesh, box, STOPS, ([x, y], v) => {
      if (y >= rootEnd || v === 0) return [0, 0];
      const curl = lifted(v * amount) * TRAVEL.sideCurl;
      const [dx, dy] = bend((s) => curl * s, x, y);
      return [dx, dy];
    }),
    localWarp(P.HairSideLift, mesh, box, STOPS, ([x, y], v) => {
      if (y >= rootEnd || v === 0) return [0, 0];
      const by = lifted(v * amount) * hh * free;
      // A lean of a s^1.2 takes the tip a / 2.2 of the length aside.
      const lean = (side * by * TRAVEL.sideAside * 2.2) / length;
      const [dx, dy] = bend((s) => lean * s ** 1.2, x, y);
      const depth = clamp((rootEnd - y) / length, 0, 1);
      return [dx, dy + by * TRAVEL.sideUp * depth ** 1.2];
    }),
  ];
}
