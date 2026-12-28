/**
 * The lip set open: the shapes a mouth takes between shut and wide, and the
 * warps that put its five parts on them. `mouth.ts` reads the drawing and
 * shuts it; the shut mouth here is that fold, untouched.
 *
 * A mouth that only blends from its shut line to its open drawing is a flat
 * triangle with pointed corners half way. So each stop has a shape of its own
 * (`lipsAt`): how wide the opening is, where the upper line runs, how far the
 * lower edge hangs under it, and how round the ends of that gap are. MouthOpen
 * 1 at rest is the art as drawn. The shapes are read against the drawing's own
 * curves (`drawnMouth`), smooth fits of the per-column reads: an integer-row
 * read moved onto a smooth curve would leave its staircase in the lip line.
 *
 * Every part then moves by the same two curves, one map per column:
 * - `lip_upper` rides the line, from the shut line's thinned and tapered ink
 *   to the drawn one, and the flick past a corner goes with the corner.
 * - `mouth_inner` is cut on rows that follow its own drawn edges
 *   (`innerMesh`), so the outline along its bottom keeps its thickness at
 *   every opening instead of thinning with the interior.
 * - `mouth_teeth` hang from the line and come out from under it once there is
 *   room; `mouth_tongue` lies on the opening's floor, as tall as the opening
 *   lets it be. A hidden one keeps a sliver of its height, past the edge of
 *   the interior that clips it, so no triangle of it folds flat.
 * - `lip_lower` rides the opening's lower edge.
 *
 * MouthOpen and MouthForm keep a one-parameter warp each, what the fold and
 * the bend are at the other's rest; a lattice on both adds what the pair
 * lacks. MouthWidth is a lattice with MouthOpen too, since a pursed mouth is
 * another shape at every opening. MouthX and MouthCorner move the mouth alike
 * at every opening. The offsets add up, so a smile on a pursed mouth is the
 * sum of the two and not a shape of its own.
 *
 * The numbers are our own, picked by eye on Stella (2026-12) against the
 * previous mouth, and hold in shares of the drawn mouth's own size.
 */

import {
  StandardParameter as P,
  type IkiGrid2DWarp,
  type IkiMesh,
  type IkiWarp,
} from "@ikijs/format";
import { FROWN_WIDEN, localWarp, SMILE_WIDEN } from "./drivers";
import {
  bh,
  boxOfLayer,
  bw,
  clamp,
  columnMesh,
  columnRuns,
  fitQuadratic,
  meshPoints,
  roundTo,
  smoothstep,
  type Box,
} from "./layout";
import {
  columnOfKnot,
  CLOSED_MOUTH_EASE,
  FLICK_PULL,
  frownDepth,
  inkedLine,
  mouthMesh,
  shutFold,
  UPPER_THIN,
  type MouthRig,
  type Opening,
} from "./mouth";
import type { LipInsideRole, LipRole } from "./roles";
import type { LayerInput } from "./types";

type Role = LipRole | LipInsideRole;
type Vec = [number, number];

/** The MouthOpen stops a mouth shape is written at: close together over
 *  0–0.3, where a syllable starts and a closed mouth's drawn line hands over
 *  (`CLOSED_MOUTH_EASE`). */
export const MOUTH_OPENS = [0, 0.1, 0.2, 0.3, 0.45, 0.7, 1];

/** How far the chin goes down at full open, over the drawn opening's height:
 *  a jaw that stays put reads as a mouth cut into a mask, and past about a
 *  third the face visibly stretches. */
export const CHIN_DROP = 0.2;

/** The share of its height a hidden inside part keeps. Under a tenth of its
 *  area a triangle counts as folded (`checkFolds`), and a pursed mouth is half
 *  as wide. */
const HIDDEN = 0.21;

/** The most of a gap the outline along its bottom may take, a nearly shut
 *  mouth's. */
const RIM_SHARE = 0.6;

/** Px by which a part keeps clear of an edge it is not to show at: an edge
 *  read off alpha is up to a pixel off the paint's. */
const CLEAR = 0.75;

/** What an offset is rounded to, in shares of the part's size, as
 *  `localWarp` rounds its own. */
const OFFSET_STEP = 1e-4;

/** Columns each side a drawn curve is fitted over. */
const FIT_REACH = 5;

/** Linear between `stops`, held at the ends. */
const table =
  (...stops: [number, number][]) =>
  (v: number): number => {
    let i = 1;
    while (i < stops.length - 1 && stops[i][0] < v) i++;
    const [[a, p], [b, q]] = [stops[i - 1], stops[i]];
    return mix(p, q, clamp((v - a) / (b - a), 0, 1));
  };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How far the line has gone from the shut one to the drawn one. */
const PROGRESS = table(
  [0, 0],
  [0.1, 0.06],
  [0.2, 0.16],
  [0.3, 0.28],
  [0.45, 0.48],
  [0.7, 0.78],
  [1, 1],
);

/** A shape at each MouthOpen. `w` is the opening's width and `gap` its height
 *  at the middle, both over the drawn one's; `q` bends the drawn gap's
 *  profile, its ends rounder the further it is under 1; `corner` and `arch`
 *  are the shares MouthForm's bend keeps, of the corners' travel and of the
 *  line's curve between them. */
interface FormShape {
  w: (open: number) => number;
  gap: (open: number) => number;
  q: (open: number) => number;
  corner: (open: number) => number;
  arch: (open: number) => number;
}
const FORMS: Record<-1 | 0 | 1, FormShape> = {
  // A frown eases as the jaw drops: at full bend the lower edge runs level
  // with the corners, and every open frown is one dome.
  [-1]: {
    w: table([0, 1 - FROWN_WIDEN], [0.3, 0.86], [0.7, 0.92], [1, 0.95]),
    gap: table([0, 0], [0.1, 0.07], [0.2, 0.17], [0.3, 0.29], [1, 1]),
    // Never over the rest shape's: a pursed mouth has no gap to spare near its
    // corners, and a frown put on it would turn the interior over there.
    q: table([0, 1], [0.3, 0.95], [0.5, 0.88], [1, 1]),
    corner: table([0, 1], [0.3, 0.75], [0.7, 0.5], [1, 0.4]),
    arch: table([0, 1], [0.3, 0.75], [0.7, 0.4], [1, 0.3]),
  },
  // A talking mouth is narrower than it is shut or wide open, and keeps the
  // shut line's smile: of one width all through it is a slot that only gets
  // taller, and flat ends make a mouth just open a dark bar.
  0: {
    w: table([0, 1], [0.1, 0.95], [0.3, 0.86], [0.45, 0.87], [1, 1]),
    gap: table([0, 0], [0.1, 0.07], [0.2, 0.17], [0.3, 0.29], [1, 1]),
    q: table([0, 1.15], [0.2, 1.05], [0.5, 0.88], [1, 1]),
    corner: () => 0,
    arch: () => 0,
  },
  // A laugh opens wider and deeper than the drawing.
  1: {
    w: table([0, 1 + SMILE_WIDEN], [0.3, 0.96], [1, 1.12]),
    gap: table([0, 0], [0.1, 0.08], [0.2, 0.2], [0.5, 0.55], [1, 1.28]),
    q: table([0, 1.1], [0.4, 0.95], [1, 0.95]),
    corner: table([0, 1], [0.3, 0.95], [1, 0.85]),
    arch: table([0, 1], [0.3, 1], [1, 1.25]),
  },
};
/** What is left, by MouthOpen, of the depth a shut frown adds
 *  (`frownDepth`): the shut line's own smile goes as the mouth opens. */
const FROWN_EASE = table([0, 1], [0.1, 0.65], [0.3, 0.1], [0.45, 0]);

/** MouthWidth −1, a small round "o", in px of a 60 px mouth rather than in
 *  shares of the drawn gap: `tall` at its middle, its line an arch of its own,
 *  `corner` over the drawn corners and `arch` high. `round` is the exponent of
 *  an ellipse's half, `low` times it the lower half's: the drawn paint reaches
 *  a little past its edge near the corners, which a true ellipse stretches into
 *  a jowl. */
const PURSED = {
  w: table([0, 0.6], [0.3, 0.48], [1, 0.5]),
  tall: table([0, 0], [0.1, 3], [0.3, 13], [1, 35]),
  corner: table([0, -1], [0.3, -4], [1, -10]),
  arch: table([0, -2.5], [0.1, 0.5], [0.3, 6.5], [1, 16]),
  round: (open: number) => mix(1, 0.5, smoothstep(0, 0.3, open)),
  low: 1.2,
  tongue: 0.6,
  flick: 0.1,
};
/** MouthWidth +1, the lips pulled apart for an "ee": over the shape at rest,
 *  its line this far toward a shallow arc of `sag` px. */
const PULLED = { w: 1.2, gap: 0.6, corner: 1.5, sag: 3, flat: 0.6 };

/** MouthX ±1: the mouth to one side of the face, px on a 60 px mouth, that
 *  side up a little and the whole a little narrower. */
const SIDE = { dx: 9, tilt: 3, narrow: 0.1 };
/** MouthCorner ±1: one corner up, px on a 60 px mouth, eased over the whole
 *  width: a lift that starts at the middle bends the line into a tick. */
const CORNER = { lift: 10.5, power: 2.2, dx: 1.5 };

/** The drawing's own curves, at `u` from −1 to 1 across the opening. */
export interface DrawnMouth {
  /** The opening's middle and half its width, model x. */
  c: number;
  half: number;
  /** Px per px of a 60 px wide mouth. */
  k: number;
  /** The opening's height, line to lower edge, where it is tallest. */
  height: number;
  /** The upper line's bottom edge, model y. */
  line(u: number): number;
  /** The gap under it, px. */
  gap(u: number): number;
  /** How far the skin's top reaches up over the interior's bottom, px. */
  skin(u: number): number;
  /** How far the interior reaches up under the line's ink, px. */
  tuck(u: number): number;
}

export function drawnMouth({ opening }: MouthRig): DrawnMouth {
  const { x0, x1, canvasW } = opening;
  const half = (x1 + 1 - x0) / 2;
  const mid = (x0 + x1 + 1) / 2;
  // A column is read at its middle; a curve at `u` is the quadratic through
  // the columns within reach of it. Every row and pose asks at the same few
  // `u`, so each is fitted once.
  const curve = (read: (col: number) => number) => {
    const fitted = new Map<number, number>();
    return (u: number) => {
      let v = fitted.get(u);
      if (v === undefined) fitted.set(u, (v = fitAt(read, u)));
      return v;
    };
  };
  const fitAt = (read: (col: number) => number, u: number) => {
    const at = mid + clamp(u, -1, 1) * half;
    const near: Vec[] = [];
    for (let c = x0; c <= x1; c++)
      if (Math.abs(c + 0.5 - at) <= FIT_REACH) near.push([c + 0.5, read(c)]);
    const fit = near.length > 3 ? fitQuadratic(near) : undefined;
    if (fit === undefined)
      return near.reduce((s, [, v]) => s + v, 0) / near.length;
    const t = at - fit.mean;
    return fit.a * t * t + fit.b * t + fit.c;
  };
  const under = (f: (u: number) => number) => (u: number) => Math.max(0, f(u));
  const gap = under(curve((c) => opening.at(c).Tu - opening.at(c).Bb));
  // Never 0, which the profiles divide by: a line drawn over the whole interior
  // leaves no gap under it.
  let height = 1e-6;
  for (let c = x0; c <= x1; c++)
    height = Math.max(height, gap((c + 0.5 - mid) / half));
  return {
    c: mid - canvasW / 2,
    half,
    k: (2 * half) / 60,
    height,
    line: curve((c) => opening.at(c).Tu),
    gap,
    skin: under(curve((c) => opening.at(c).Bl - opening.at(c).Bb)),
    tuck: under(curve((c) => opening.at(c).T - opening.at(c).Tu)),
  };
}

/** A pose of the opening: `form` and `width` at a stop, one of them 0. */
interface Pose {
  open: number;
  form: -1 | 0 | 1;
  width: -1 | 0 | 1;
}

/** Where a pose puts the two curves. */
interface Lips {
  /** The opening's width over the drawn one's. */
  w: number;
  /** How far the line's column at model x `x` moves off the drawn line. */
  line(x: number, col: number): number;
  /** The gap under the line at `u`, px. */
  gap(u: number): number;
  /** The gap at the middle over the drawn one, and what the tongue keeps. */
  open: number;
  tongue: number;
  teeth: number;
  /** What a flick past a corner keeps of its size. */
  flick: number;
}

function lipsAt(
  { opening, frame, shift, drawn, depth }: Mouth,
  { open, form, width }: Pose,
): Lips {
  const { c, half, k, height } = drawn;
  const uAt = (x: number) => clamp((x - c) / half, -1, 1);
  const rest = FORMS[0];
  const own = FORMS[form];
  const curvature = table(...(CLOSED_MOUTH_EASE as [number, number][]))(open);
  const tip = open <= 0.3 ? 1 : (1 - open) / 0.7;
  const straight = (col: number) => shift?.straight(col) ?? 0;
  // The shut line going over into the drawn one, and MouthForm's bend on it.
  const bend = (x: number) => {
    if (form === 0) return 0;
    const u = (x - frame.c) / frame.half;
    const lift = 0.7 * own.corner(open) - (1 - u * u) * own.arch(open);
    const deeper = form === -1 ? depth * FROWN_EASE(open) * (u * u - 0.3) : 0;
    return form * frame.amp * lift - deeper;
  };
  const line = (x: number, col: number) => {
    const inside = col >= opening.x0 && col <= opening.x1;
    const at = opening.at(col);
    const travel = inside ? (at.seam - at.Tu) * (1 - PROGRESS(open)) : 0;
    const drawnLine =
      shift === undefined
        ? 0
        : straight(col) +
          curvature * shift.curve(col) +
          tip * shift.tip(x + opening.canvasW / 2);
    return travel + drawnLine + bend(x);
  };
  const profile = (u: number) => drawn.gap(u) / height;
  if (width === 0) {
    const [w, gap, q] = [own.w(open), own.gap(open), own.q(open)];
    return {
      w,
      line,
      gap: (u) => height * gap * profile(u) ** q,
      open: gap,
      tongue: 1,
      teeth: 1,
      flick: 1,
    };
  }
  // The straight line through the drawn corners, which the "o" and the "ee"
  // arch on.
  const chord = (u: number) =>
    (drawn.line(-1) + drawn.line(1)) / 2 +
    ((drawn.line(1) - drawn.line(-1)) / 2) * u;
  if (width === 1) {
    const gap = rest.gap(open) * PULLED.gap;
    return {
      w: rest.w(open) * PULLED.w,
      line: (x, col) => {
        const u = uAt(x);
        const flat = chord(u) - PULLED.sag * k * (1 - u * u) - drawn.line(u);
        return (
          mix(line(x, col), flat + straight(col), PULLED.flat) +
          PULLED.corner * k
        );
      },
      gap: (u) => height * gap * profile(u) ** rest.q(open),
      open: gap,
      tongue: 1,
      teeth: 1,
      flick: 1,
    };
  }
  const tall = PURSED.tall(open) * k;
  return {
    w: PURSED.w(open),
    line: (x, col) => {
      const u = uAt(x);
      const arch = PURSED.arch(open) * (1 - u * u) ** PURSED.round(open);
      return (
        chord(u) -
        drawn.line(u) +
        (PURSED.corner(open) + arch) * k +
        straight(col)
      );
    },
    gap: (u) => tall * (1 - u * u) ** (PURSED.low * PURSED.round(open)),
    open: tall / height,
    tongue: PURSED.tongue,
    teeth: 0,
    flick: PURSED.flick,
  };
}

/** A rig's reads and what the shapes are measured against. */
interface Mouth extends MouthRig {
  drawn: DrawnMouth;
  depth: number;
}

/** `mouth_inner`'s mesh: rows along its own drawn edges, so that its lower
 *  outline is a band of cells of its own. Top to bottom: under the line's ink,
 *  the line's bottom edge, three rows of interior, the outline's inner and
 *  outer edges and a margin past them. */
function innerMesh(
  box: Box,
  xs: number[],
  { opening, drawn }: Mouth,
): { mesh: IkiMesh; band: number } {
  const band = Math.max(1, opening.w / 2);
  const rows = 8;
  const mesh = columnMesh(box, {
    xs,
    ys: Array.from({ length: rows }, (_, r) => rows - r),
  });
  const n = xs.length;
  xs.forEach((x, i) => {
    const u = (x - drawn.c) / drawn.half;
    // A closed-up end still gets cells with some area at rest.
    const gap = Math.max(1, drawn.gap(u));
    const top = clamp(drawn.line(u), box.y0 + 1.4, box.y1 - 0.2);
    const bottom = Math.max(box.y0 + 0.2, top - gap);
    const inner = bottom + Math.min(band, RIM_SHARE * (top - bottom));
    const ys = [
      Math.min(box.y1, top + Math.max(0.75, drawn.tuck(u))),
      top,
      ...[0.25, 0.5, 0.75].map((t) => mix(top, inner, t)),
      inner,
      bottom,
      Math.max(box.y0, bottom - 1),
    ];
    ys.forEach((y, r) => {
      const v = (box.y1 - y) / bh(box);
      mesh.vertices[2 * (r * n + i) + 1] = roundTo(0.5 - v, 1e-5);
      mesh.uvs[2 * (r * n + i) + 1] = roundTo(v, 1e-5);
    });
  });
  return { mesh, band };
}

/** The mesh of a lip-set part and everything that moves it. */
export interface MouthPart {
  mesh: IkiMesh;
  warps: IkiWarp[];
  warps2d: IkiGrid2DWarp[];
}

export function mouthPart(
  role: Role,
  layer: LayerInput,
  rig: MouthRig,
): MouthPart {
  const mouth: Mouth = {
    ...rig,
    drawn: drawnMouth(rig),
    depth: frownDepth(rig),
  };
  const { opening, frame, drawn } = mouth;
  const { c, half, k } = drawn;
  const box = boxOfLayer(layer);
  const { mesh: plain, xs } = mouthMesh(box, rig.knots);
  const inner = role === "mouth_inner" ? innerMesh(box, xs, mouth) : undefined;
  const mesh = inner?.mesh ?? plain;
  const points = meshPoints(mesh, box);
  const paint = paintOf(layer);
  const shut = shutFold(role, rig);
  const shutLine = lipsAt(mouth, { open: 0, form: 0, width: 0 }).line;

  /** `[dx, dy]` of vertex `i` in a pose. */
  const place = (i: number, pose: Pose, lips: Lips): Vec => {
    const { open } = pose;
    const x = xs[i % xs.length];
    const y = points[i][1];
    const col = columnOfKnot(x, opening);
    const u = clamp((x - c) / half, -1, 1);
    const inside = Math.abs(x - c) <= half;
    const corner = c + u * half;
    const line = lips.line(x, col);
    // Past a corner a part goes with it, the line's drawn flick drawn in as
    // the mouth shuts and as it purses.
    const flick =
      role === "lip_upper"
        ? mix(FLICK_PULL, 1, smoothstep(0, 0.5, open)) * lips.flick
        : 1;
    const dx = inside
      ? (lips.w - 1) * (x - c)
      : (lips.w - 1) * (corner - c) + (flick - 1) * (x - corner);
    // The line's own shape shut, less the travel that puts it there.
    const shutBy = shut(x, y)[1] - shutLine(x, col);
    if (open === 0) return [dx, shutBy + line];
    const ease = smoothstep(0, 0.5, open);
    // The line's bottom and the opening's, where the pose puts them.
    const top = drawn.line(u) + line;
    const bottom = top - lips.gap(u);
    const floor = drawn.line(u) - drawn.gap(u);
    // How far the interior reaches up under the line: nearly shut, to the
    // middle of its thinned ink, which the taper squashes about.
    const under = mix(
      (UPPER_THIN * opening.at(col).lineH) / 2,
      UPPER_THIN * Math.max(0.75, drawn.tuck(u)),
      ease,
    );
    switch (role) {
      case "lip_upper": {
        // Thinned as it is shut, off the taper, a flick as short as it is
        // drawn in.
        const from = inkedLine(opening, col).bottom;
        const thin = (UPPER_THIN - 1) * (y - from);
        const small = inside ? 1 : lips.flick;
        const dy = mix(shutBy, thin, ease);
        return [dx, small * (y + dy - from) - (y - from) + line];
      }
      case "mouth_inner": {
        const row = Math.floor(i / xs.length);
        const gap = top - bottom;
        const rim = Math.min(inner!.band, RIM_SHARE * gap);
        const to = [
          top + under,
          top,
          ...[0.25, 0.5, 0.75].map((t) => mix(top, bottom + rim, t)),
          bottom + rim,
          bottom,
          bottom - 1,
        ][row];
        return [dx, to - y];
      }
      case "lip_lower": {
        if (!inside) return [dx, line];
        // Its top laps over the interior's outline as drawn once the mouth is
        // open, and only meets it while the gap is a few px.
        const lap = drawn.skin(u);
        const kept = Math.min(1, lips.gap(u) / Math.max(1, drawn.gap(u)));
        // Its shade shrinks with the opening's width, or under an "o" it hangs
        // like a drip.
        const short = (1 - mix(1, Math.min(1, lips.w), 0.7)) * ease;
        return [dx, bottom - floor - lap * (1 - kept) + short * (floor - y)];
      }
      case "mouth_teeth": {
        const size = smoothstep(0.3, 0.8, open) * TEETH(lips.open) * lips.teeth;
        const kept = Math.max(HIDDEN, size);
        const tall = Math.max(0, drawn.line(u) - paint(col).bottom);
        const away = (kept - size) / HIDDEN;
        return [
          dx,
          top +
            (y - drawn.line(u)) * kept +
            away * (tall * kept + under + CLEAR) -
            y,
        ];
      }
      case "mouth_tongue": {
        const size =
          clamp(lips.open, 0, 1.25) *
          mix(0.78, 1, smoothstep(0.3, 1, open)) *
          mix(0.5, 1, smoothstep(0.05, 0.17, lips.open)) *
          lips.tongue;
        const kept = Math.max(HIDDEN, size);
        // It lies on the inner edge of the lower outline, where it is drawn.
        const { top: tip, bottom: root } = paint(opening.centre);
        const mid = opening.at(opening.centre);
        const rim = Math.max(0, root - mid.Bb);
        const from = floor + Math.min(rim, RIM_SHARE * drawn.gap(u));
        const to = bottom + Math.min(rim, RIM_SHARE * lips.gap(u));
        const tall = Math.max(0, tip - root);
        const away = (kept - size) / HIDDEN;
        return [
          dx,
          to +
            (y - from) * kept -
            away * (tall * kept + to - bottom + CLEAR) -
            y,
        ];
      }
    }
  };

  // The interior's rows meet where the opening closes up, and rounding the
  // offsets would turn such a cell over: they stay a hair apart.
  const hair = 3 * OFFSET_STEP * bh(box);
  const at = (pose: Pose): number[] => {
    const lips = lipsAt(mouth, pose);
    const out = points.map((_, i) => place(i, pose, lips));
    if (role === "mouth_inner")
      for (let i = xs.length; i < out.length; i++) {
        const above = points[i - xs.length][1] + out[i - xs.length][1];
        out[i][1] = Math.min(out[i][1], above - hair - points[i][1]);
      }
    return out.flat();
  };
  const rest = new Map(
    MOUTH_OPENS.map((open) => [open, at({ open, form: 0, width: 0 })]),
  );
  // MouthForm at MouthOpen 0, the bend every line takes.
  const form = (v: number) =>
    xs.map((x): Vec => {
      if (v === 0) return [0, 0];
      const u = (x - frame.c) / frame.half;
      return [
        v * (v > 0 ? SMILE_WIDEN : FROWN_WIDEN) * (x - frame.c),
        v * frame.amp * (u * u - 0.3),
      ];
    });
  const lattice = (
    parameterY: string,
    delta: (open: number, v: -1 | 0 | 1) => number[],
  ): IkiGrid2DWarp => ({
    parameter: P.MouthOpen,
    parameterY,
    valuesX: MOUTH_OPENS,
    valuesY: [-1, 0, 1],
    keyforms2d: ([-1, 0, 1] as const).flatMap((v) =>
      MOUTH_OPENS.map((open) => ({
        offsets: (v === 0 ? points.flatMap(() => [0, 0]) : delta(open, v)).map(
          (d, i) => roundTo(d / (i % 2 === 0 ? bw(box) : bh(box)), OFFSET_STEP),
        ),
      })),
    ),
  });
  const sided = (parameter: string, f: (u: number, v: number) => Vec) =>
    localWarp(parameter, mesh, box, [-1, 0, 1], (_p, v, i) => {
      const x = xs[i % xs.length];
      return v === 0 ? [0, 0] : f(clamp((x - c) / half, -1, 1), v);
    });

  return {
    mesh,
    warps: [
      localWarp(P.MouthOpen, mesh, box, MOUTH_OPENS, (_p, open, i) => {
        const d = rest.get(open)!;
        return [d[2 * i], d[2 * i + 1]];
      }),
      localWarp(
        P.MouthForm,
        mesh,
        box,
        [-1, 0, 1],
        (_p, v, i) => form(v)[i % xs.length],
      ),
      sided(P.MouthX, (u, v) => [
        SIDE.dx * k * v - SIDE.narrow * u * half,
        SIDE.tilt * k * v * u,
      ]),
      sided(P.MouthCorner, (u, v) => [
        CORNER.dx * k * v,
        CORNER.lift * k * ((1 + u * v) / 2) ** CORNER.power,
      ]),
    ],
    warps2d: [
      lattice(P.MouthForm, (open, v) => {
        const own = at({ open, form: v, width: 0 });
        const bend = form(v);
        return own.map(
          (d, i) =>
            d - rest.get(open)![i] - bend[Math.floor(i / 2) % xs.length][i % 2],
        );
      }),
      lattice(P.MouthWidth, (open, v) =>
        at({ open, form: 0, width: v }).map((d, i) => d - rest.get(open)![i]),
      ),
    ],
  };
}

/** The MouthOpen at which the lips part at the opening's centre: shut, the
 *  skin tucks up under the line by the column's overlap, and it comes down in a
 *  straight line to the first stop's gap. */
export function lipsPartAt(opening: Opening): number {
  const { H, overlap } = opening.at(opening.centre);
  const first = MOUTH_OPENS[1];
  return (first * overlap) / (overlap + FORMS[0].gap(first) * H);
}

/** The teeth's height over the drawn one's, by how open the mouth is. */
const TEETH = table([0.4, 0.8], [1, 1], [1.3, 1.25]);

/** The top and bottom edges, model y, of a layer's own paint at a column; a
 *  column with none reads the nearest one with some, a layer without
 *  `rowRuns` its crop. */
function paintOf(
  layer: LayerInput,
): (col: number) => { top: number; bottom: number } {
  const cols = columnRuns(layer);
  const box = boxOfLayer(layer);
  return (col) => {
    if (cols.size === 0) return { top: box.y1, bottom: box.y0 };
    let runs: number[][] | undefined;
    for (
      let d = 0;
      (runs = cols.get(col - d) ?? cols.get(col + d)) === undefined;
      d++
    );
    return {
      top: box.y1 - runs[0][0],
      bottom: box.y1 - runs[runs.length - 1][1],
    };
  };
}

/** The face's chin going down with the jaw: none at the mouth's corners, all
 *  of it at the chin, and only the head's own vertices (`moves`), not the
 *  neck's. */
export function chinDrop(
  mesh: IkiMesh,
  box: Box,
  rig: MouthRig,
  chinY: number,
  moves: (i: number) => boolean,
): IkiWarp {
  const drawn = drawnMouth(rig);
  const from = (drawn.line(-1) + drawn.line(1)) / 2;
  return localWarp(P.MouthOpen, mesh, box, [0, 1], ([, y], v, i) => [
    0,
    v === 1 && moves(i)
      ? -CHIN_DROP * drawn.height * smoothstep(from, chinY, y)
      : 0,
  ]);
}
