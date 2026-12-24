/**
 * The lip set: a mouth that folds open the way the eyelid folds shut. Three
 * parts, back to front: `mouth_inner` (the interior and the opening's lower
 * outline band), `lip_lower` (the lower lip's skin) and `lip_upper` (the upper
 * lip line and the corner hooks). Between the interior and the skin it may
 * carry two inside parts, `mouth_tongue` then `mouth_teeth`, cut from the
 * interior and clipped to it: the rig reads nothing off the tongue but its
 * box, and off the teeth their own paint's top and bottom edges, for the
 * smile (`teethLift`).
 *
 * What the rig reads is the layers' own alpha edges, as exclusive run
 * boundaries in model y (+y up; a run of crop rows `[a, b)` is the span
 * `[rowTop(b), rowTop(a)]`). Per canvas column inside the opening (where
 * `mouth_inner` has a run): the interior's top `T` and bottom `Bb`, the line
 * of `lip_upper` at the interior's top (`Tu` its bottom edge, `lineTop` its
 * top) and the skin's top `Bl`. Each part has one affine warp per column that
 * lands its OWN boundary on its target, so no relation between two parts'
 * boundaries enters the closure; there is no colour read. The art's contract:
 * the interior reaches the line (`T >= Tu`; lower would show the face between
 * them at rest) and the skin reaches the interior (`Bl >= Bb`; an overlap is
 * fine, a gap is not).
 *
 * The line is thinned at every key: its column is squashed toward its bottom
 * edge by `UPPER_THIN` (`Tu` in the opening, the line's own bottom past it),
 * one scale per column so the mesh, linear between its rows, keeps that edge
 * where it was drawn. The thin belongs to the stack above the line's bottom,
 * not to the line alone: the contract lets the interior reach up inside the
 * line's ink (`Tu <= T <= lineTop`), and a line thinned over it would uncover
 * it under its old top, so the interior's rows above `Tu` come down by the
 * same scale. The fold below acts on the thinned positions.
 *
 * MouthOpen 0 folds shut onto a seam, 1 is the art as drawn and thinned (no
 * `mouthWiden`: the lip set opens at its drawn width). The line comes down
 * until its bottom edge is on the seam, the skin until its top is one overlap
 * `w'` up under the line, and the interior's bottom rides the skin's top, so
 * the band is never covered. The interior's top closes onto the same edge,
 * `S + w'`: the whole column scales by `v` about it, so shut its height is
 * zero (a degenerate triangle draws nothing, at every column and between
 * knots; an inverted sliver would leak through texture filtering where the
 * line is thin), and its top sits `w'(1 - v)` above the line's bottom edge,
 * under the line's ink, so the slit between the line and the skin is always
 * backed. The slit opens once `v * H > w'(1 - v)`; that dead zone is accepted:
 * lip-sync noise near 0 does not flicker through it.
 *
 * Shut, the line is shaped the way an artist draws a closed mouth: from
 * `END_TAPER_FROM` of the opening's half-width out, each column is squashed
 * about its thinned centre row, down to `END_TAPER` of its height at the
 * line's box edge, so the ends taper; the drawn flick past a corner is pulled
 * toward it (`FLICK_PULL`) and squashed to `FLICK_SQUASH`. Every closed-key
 * shape is linear in `1 - v`. `w'` therefore follows the shaped line, not the
 * drawn one: it is measured up from the closed line's bottom edge (which the
 * taper raises by half the height it takes off) by the stroke `w` (the line's
 * height at the opening's centre), capped by the column's own ink and thinned
 * and squashed with the line. The skin's top and the interior's closing point
 * then stay inside the line's closed ink at every column, the tapered ends
 * included, and tucked skin never shows above the line.
 *
 * Shut, the line is a smooth parabola across the opening. Its chord joins the
 * line's smoothed bottom (below) at the two end columns; its depth below the
 * chord, half way, is the sag at the centre column of the drawn arc plus a
 * fitted closing travel: a cubic in the column index, pinned to zero at the
 * end columns and fitted by least squares to the raw per-column travel
 * `(T - UPPER_SHARE * H) - Tu`, how far the line's bottom is from the share's
 * point in the interior's span. That sag is capped at `CLOSED_SAG_MAX` of the
 * opening's width, the drawn arc included, so a deep opening closes into a
 * gentle smile and a line drawn deeper than the cap closes flatter than
 * drawn. The seam is `Tu` plus the column's travel: the parabola minus the
 * line's bottom averaged over 3 columns each side (the smoothed bottom), not
 * minus `Tu` itself, so the end columns do not travel. `Tu` is an integer-row read, and a curve minus that staircase
 * is a sawtooth the mesh would carry into the rendered line; against the
 * smoothed bottom the stroke (whose antialiased edge is smooth) moves as one
 * piece, and a kink drawn in it (a V at the centre) keeps only its offset
 * from that average, which the cap counts in. Every closed shape and the
 * preview are read off the seam.
 *
 * The lower lip's columns outside the opening (the corner hooks) do not fold,
 * the line's are only thinned and shaped (no travel), and the interior's edge
 * columns read the nearest opening column.
 *
 * The inside parts move rigidly per column, after the stack's thin: the teeth
 * by the line's travel, so they ride under its bottom edge (no taper: the
 * closed interior clips them away), the tongue by the interior's bottom-edge
 * travel, so it rides the opening's bottom.
 *
 * Knots: the parts share column knots every `MOUTH_KNOT_PX` plus the
 * opening's boundaries `x0`, `x1` and `x1 + 1`, each an integer canvas
 * boundary. The travel's x is the column index, which is the mesh's boundary
 * position: a knot at boundary `b` samples column `b`, so the mesh renders the
 * travel exactly at its knots and the pinned ends render as pinned (`x1` and
 * `x1 + 1` both sample the last column; the second sits at its right edge).
 * The preview resamples each column through the lip meshes' own landed rows
 * (`mouthRestShift`). A part's mesh rounds its local x, so one knot
 * reconstructs to slightly different model x per part; the fold therefore
 * reads the knot itself, by vertex index, and maps every knot through one rule
 * (`columnOfKnot`).
 *
 * A lip set generated over a picture's drawn mouth shuts onto the drawn line
 * (`closedMouth`): every part's column is shifted, on top of the fold, by the
 * drawn line minus the closed line's smooth centre (`closedCentre`: the
 * parabola plus half the thinned stroke, never the per-column reads, for the
 * staircase reason above). The shift's straight part, the chord through its
 * two ends, is where the corners go, and is held at every key; only its
 * curvature eases out as the mouth opens (`CLOSED_MOUTH_EASE`). A drooping
 * tip follows a rising drawn corner through speech, releasing at full open.
 *
 * The anchor (`mouthAnchor`) is where the head's frame and the turn read the
 * mouth's resting place (the chin lead, the chin estimate, the solve). A
 * single closed mouth is its box centre (its box the union with `mouth_open`);
 * for a lip set it is the seam at the opening's centre column, where the lips
 * meet, with the interior's centre across and the union of the three as box.
 */

import {
  StandardParameter as P,
  type IkiMesh,
  type IkiWarp,
} from "@ikijs/format";
import {
  FROWN_DROP,
  localWarp,
  mouthFrameOf,
  type MouthFrame,
} from "./drivers";
import {
  bh,
  bw,
  boxOfLayer,
  cellsFor,
  columnMesh,
  cx,
  cy,
  unionBoxes,
  type Box,
  columnRuns,
} from "./layout";
import { LIP_ROLES, type LipInsideRole, type LipRole } from "./roles";
import { checkedKeys } from "./solve";
import {
  ClosedMouthError,
  LayerGeometryError,
  type ClosedMouth,
  type ClosedMouthReport,
  type LayerInput,
} from "./types";

export { LIP_ROLES, type LipRole };

/** The share of the interior's span the upper lip takes when shut; it sets
 *  the closed line's sag. Picked by eye on bob's regenerated keyed mouth
 *  against the legacy closed drawing, 2026-10-09: at 0.4 the closed line's
 *  sag reads like the legacy closed smile (0.3 is shallower, 0.5 deeper). */
export const UPPER_SHARE = 0.4;
/** The most the closed line may sag below its two ends' mean, half way
 *  between them, as a share of the opening's width, the drawn arc and a drawn
 *  kink's offset included: a line drawn deeper closes flatter than drawn.
 *  Provisional. Measured on the uncapped fitted seam: bob's lips-gen2 0.113,
 *  its lips-gen 0.041, mint 0.178 (a 73 x 27 px opening that closed into a
 *  V). */
export const CLOSED_SAG_MAX = 0.1;
/** The share of its height the stack above the line's bottom edge keeps, at
 *  every key. The spike's on bob (`iki-char/gate/lips4`): 0.7; 0.5 broke a
 *  76 px mouth's line into dashes. */
export const UPPER_THIN = 0.7;
/** The closed line's height share, about its centre row, where the taper's
 *  ramp ends: at `lip_upper`'s box edge, reached in the opening only where
 *  no flick runs past the corner (a flick column takes `FLICK_SQUASH`; on
 *  bob's lips-gen2 the opening's end columns get 0.62 and 0.64). The
 *  spike's on bob: 0.35. */
export const END_TAPER = 0.35;
/** Where the closed line's taper starts, as a share of the opening's
 *  half-width from its centre. The spike's on bob: 0.7. */
export const END_TAPER_FROM = 0.7;
/** The share of its length the drawn flick past a corner keeps at the closed
 *  key: the rest it is pulled toward the corner. The spike's on bob: 0.5. */
export const FLICK_PULL = 0.5;
/** The drawn flick's height share at the closed key. The spike's on bob:
 *  0.25. */
export const FLICK_SQUASH = 0.25;
/** A lip set shut on a drawn line (`closedMouth`): its MouthOpen stops, each
 *  with the share of the shift's curvature it keeps; the straight part is
 *  kept whole at every stop. The corners must not move over MouthOpen 0–0.3,
 *  the lip-sync range: easing the whole shift bobbed one corner 5 px per
 *  syllable on mint (2026-12), the mouth rocking against the face. The
 *  shares are the prototype's the user picked (mint's "D2"). */
export const CLOSED_MOUTH_EASE: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.1, 0.45],
  [0.2, 0.12],
  [0.3, 0],
  [1, 0],
];
/** Column (and row) pitch of the lip meshes, px. */
export const MOUTH_KNOT_PX = 4;

export const isLipSet = (byRole: Map<string, LayerInput>): boolean =>
  LIP_ROLES.every((r) => byRole.has(r));

/** A run's exclusive edges in model y: its top (larger y) and bottom. */
const edgesOf = (layer: LayerInput, run: number[]) => ({
  top: layer.canvasH / 2 - (layer.bbox.y + run[0]),
  bottom: layer.canvasH / 2 - (layer.bbox.y + run[1]),
});

/** What the fold reads off one canvas column, all model y. */
export interface OpeningColumn {
  /** The interior's top and bottom edges. */
  T: number;
  Bb: number;
  /** The upper line's bottom and top edges, and its height. */
  Tu: number;
  lineTop: number;
  lineH: number;
  /** The skin's top edge. */
  Bl: number;
  /** The interior's span. */
  H: number;
  /** How far the skin tucks up under the line shut: inside the thinned,
   *  squashed line's ink. */
  overlap: number;
  /** Where the lips meet when shut: the line's bottom edge after its closing
   *  travel. */
  seam: number;
}

export interface Opening {
  /** The first and last canvas columns where `mouth_inner` has a run. */
  x0: number;
  x1: number;
  /** The opening's centre column: where the stroke and the anchor are read. */
  centre: number;
  canvasW: number;
  /** The stroke: the line's height at the opening's centre column. */
  w: number;
  /** A column's values; outside `x0..x1`, or in a gap, the nearest one's. */
  at(col: number): OpeningColumn;
  /** The closed line's smooth centre at canvas column `col` (fractional
   *  between columns), model y: the parabola the seam is built on plus half the thinned stroke
   *  (the taper squashes about the centre row, so it does not move it).
   *  Outside `x0..x1`, the nearest end's. */
  closedCentre(col: number): number;
  /** The upper line at a column of `lip_upper`, model y: inside the opening
   *  the run the contract reads (`Tu`, `lineTop`) and the closed taper's
   *  squash; past it (the drawn flick) the column's own ink span and
   *  `FLICK_SQUASH`; `undefined` where `lip_upper` has no run. */
  line(
    col: number,
  ): { bottom: number; top: number; squash: number } | undefined;
}

export function mouthOpening(byRole: Map<string, LayerInput>): Opening {
  const inner = byRole.get("mouth_inner")!;
  const upper = byRole.get("lip_upper")!;
  const lower = byRole.get("lip_lower")!;
  const innerCols = columnRuns(inner);
  if (innerCols.size === 0) {
    throw new LayerGeometryError(
      `auto-rig: layer "${inner.fileName}": mouth_inner has no opaque pixel (alpha ≥ 128) to read the opening off`,
    );
  }
  const upperCols = columnRuns(upper);
  const lowerCols = columnRuns(lower);
  const cols = [...innerCols.keys()];
  const x0 = Math.min(...cols);
  const x1 = Math.max(...cols);

  const read = (
    col: number,
  ): Omit<OpeningColumn, "overlap" | "seam"> | undefined => {
    const runs = innerCols.get(col);
    if (runs === undefined) return undefined;
    // Several runs in one column (a tooth, a tongue gap) are one interior:
    // the fold spans the first run's top to the last run's bottom.
    const T = edgesOf(inner, runs[0]).top;
    const Bb = edgesOf(inner, runs[runs.length - 1]).bottom;
    // The lowest run of the upper lip whose top edge is at or above the
    // interior's top: on contract art the one containing it.
    const line = [...(upperCols.get(col) ?? [])]
      .reverse()
      .map((r) => edgesOf(upper, r))
      .find((e) => e.top >= T);
    const Tu = line?.bottom ?? T;
    const lineTop = line?.top ?? T;
    const skin = lowerCols.get(col)?.[0];
    return {
      T,
      Bb,
      Tu,
      lineTop,
      lineH: lineTop - Tu,
      Bl: skin === undefined ? Bb : edgesOf(lower, skin).top,
      H: T - Bb,
    };
  };

  // Every column of the opening, a gap reading the nearest column with a run.
  const reads: Omit<OpeningColumn, "overlap" | "seam">[] = [];
  for (let c = x0; c <= x1; c++) {
    // The left neighbour wins a tie.
    let r: Omit<OpeningColumn, "overlap" | "seam"> | undefined;
    for (let d = 0; (r = read(c - d) ?? read(c + d)) === undefined; d++);
    reads.push(r);
  }

  // The sag, off the travel's fit: D(x) = (x - x0)(x - x1)(p + q (x - m)), p
  // and q from the 2x2 normal equations over the opening's columns. Under 4
  // columns the system is singular (at 3 only the middle column has a nonzero
  // basis, and (x - m) is 0 there), so the travel is zero and the closed line
  // is the drawn line.
  const n = reads.length;
  const m = (x0 + x1) / 2;
  const centre = Math.round(m);
  // 3 columns each side: the window the mint and bob renders were judged at,
  // 2026-10-11.
  const smooth = reads.map((_, i) => {
    const near = reads.slice(Math.max(0, i - 3), i + 4);
    return near.reduce((s, r) => s + r.Tu, 0) / near.length;
  });
  let sag = 0;
  if (n >= 4) {
    let s11 = 0;
    let s12 = 0;
    let s22 = 0;
    let t1 = 0;
    let t2 = 0;
    reads.forEach((r, i) => {
      const x = x0 + i;
      const b1 = (x - x0) * (x - x1);
      const b2 = b1 * (x - m);
      const d = r.T - UPPER_SHARE * r.H - r.Tu;
      s11 += b1 * b1;
      s12 += b1 * b2;
      s22 += b2 * b2;
      t1 += b1 * d;
      t2 += b2 * d;
    });
    const det = s11 * s22 - s12 * s12;
    const p = (t1 * s22 - t2 * s12) / det;
    const q = (s11 * t2 - s12 * t1) / det;
    // At the centre column, in model y (+y up, so a sag is the ends' mean
    // minus the centre): the drawn arc plus the travel there, capped, so a
    // line drawn deeper than the cap closes flatter than drawn. The seam
    // keeps each column's offset from the smoothed bottom, so the centre's
    // (the drawn arc past the smoothed one's) counts toward the cap too,
    // against the parabola's depth there, `k` of its vertex's.
    const c = centre - x0;
    const D = c * (centre - x1) * (p + q * (centre - m));
    const arc = (reads[0].Tu + reads[n - 1].Tu) / 2 - reads[c].Tu;
    const t = c / (n - 1);
    const k = 4 * t * (1 - t);
    const offset =
      arc - (smooth[0] + (smooth[n - 1] - smooth[0]) * t - smooth[c]);
    sag = Math.min(arc - D, CLOSED_SAG_MAX * n - Math.max(0, offset) / k);
  }
  const columns: Omit<OpeningColumn, "overlap">[] = reads.map((r, i) => {
    if (n < 4) return { ...r, seam: r.Tu };
    const t = i / (x1 - x0);
    const parabola =
      smooth[0] + (smooth[n - 1] - smooth[0]) * t - sag * 4 * t * (1 - t);
    return { ...r, seam: r.Tu + parabola - smooth[i] };
  });
  const clamp = (col: number) => Math.min(x1, Math.max(x0, col));
  const base = (col: number) => columns[clamp(col) - x0];
  const w = base(centre).lineH;
  // The closed taper: 1 out to its start, then linear in the distance from
  // the centre down to END_TAPER at lip_upper's box-edge column on that side.
  const from = END_TAPER_FROM * ((x1 - x0 + 1) / 2);
  const squash = (col: number) => {
    const d = Math.abs(col - centre);
    const edge =
      col < centre
        ? centre - upper.bbox.x
        : upper.bbox.x + upper.bbox.w - 1 - centre;
    const t = d <= from ? 0 : d >= edge ? 1 : (d - from) / (edge - from);
    return 1 - (1 - END_TAPER) * t;
  };
  return {
    x0,
    x1,
    centre,
    canvasW: inner.canvasW,
    w,
    closedCentre(col) {
      // One stroke for every column, the centre's: a column's own (an
      // integer-row read) would step the centre by half a row wherever it
      // changes, the staircase the smoothed bottom avoids. The closed line is
      // squashed about its centre row, so only that height enters, thinned:
      // a column drawn a row thicker or thinner than the centre puts its own
      // centre 0.35 px off this one.
      const t =
        x1 > x0 ? (Math.min(x1, Math.max(x0, col)) - x0) / (x1 - x0) : 0;
      return (
        smooth[0] +
        (smooth[n - 1] - smooth[0]) * t -
        sag * 4 * t * (1 - t) +
        (UPPER_THIN * w) / 2
      );
    },
    at(col) {
      const b = base(col);
      const s = squash(clamp(col));
      // Up from the closed line's bottom, which the taper raises by half the
      // height it takes off: the capped stroke, thinned and squashed with
      // the line, so the skin's top stays inside the closed ink.
      return {
        ...b,
        overlap:
          UPPER_THIN * ((b.lineH * (1 - s)) / 2 + Math.min(w, b.lineH) * s),
      };
    },
    line(col) {
      if (col >= x0 && col <= x1) {
        const b = base(col);
        return { bottom: b.Tu, top: b.lineTop, squash: squash(col) };
      }
      const runs = upperCols.get(col);
      if (runs === undefined) return undefined;
      return {
        bottom: edgesOf(upper, runs[runs.length - 1]).bottom,
        top: edgesOf(upper, runs[0]).top,
        squash: FLICK_SQUASH,
      };
    },
  };
}

/**
 * `[dx, dy]` of a model-y rest position at pixel column `col` for MouthOpen
 * `v` (0 shut, 1 as drawn), the thin first at every `v` and the fold on the
 * thinned position. `lip_upper`'s column is squashed toward its line's bottom;
 * shut, squashed by its `squash` about the thinned centre row and carried by
 * the travel, or past the opening (the drawn flick, which now moves too)
 * squashed and pulled toward the corner. `lip_lower` moves by its travel in
 * the opening and 0 outside it. `mouth_inner`, its rows above `Tu` thinned,
 * scales its column by `v` about `S + w'`, which carries its top and bottom
 * edges along the line and the skin and needs no read of its own height.
 * `mouth_teeth`, its rows above `Tu` thinned, moves by the line's travel and
 * `mouth_tongue` by the interior's bottom edge's, each one number per column.
 */
export function mouthFold(
  role: LipRole | LipInsideRole,
  opening: Opening,
): (col: number, y: number, v: number) => [number, number] {
  const { x0, x1 } = opening;
  const stackThin = (c: OpeningColumn, y: number) =>
    y > c.Tu ? c.Tu + UPPER_THIN * (y - c.Tu) : y;
  return (col, y, v) => {
    const k = 1 - v;
    const inside = col >= x0 && col <= x1;
    switch (role) {
      case "lip_lower": {
        if (!inside) return [0, 0];
        const c = opening.at(col);
        return [0, (c.seam + c.overlap - c.Bl) * k];
      }
      case "mouth_inner": {
        const c = opening.at(col);
        const S = c.seam + c.overlap;
        return [0, S + v * (stackThin(c, y) - S) - y];
      }
      case "mouth_teeth": {
        const c = opening.at(col);
        return [0, stackThin(c, y) - y + (c.seam - c.Tu) * k];
      }
      case "mouth_tongue": {
        const c = opening.at(col);
        return [0, (c.seam + c.overlap - c.Bb) * k];
      }
      case "lip_upper": {
        // A column with no ink (the box's margin past the line's end) takes
        // the nearest inked one toward the opening, so the cells it shares
        // with the ink move with it.
        let c = col;
        let line = opening.line(c);
        while (line === undefined)
          line = opening.line((c += col < x0 ? 1 : -1));
        const thin = line.bottom + UPPER_THIN * (y - line.bottom);
        const mid = line.bottom + (UPPER_THIN * (line.top - line.bottom)) / 2;
        const travel = inside ? opening.at(col).seam - line.bottom : 0;
        const shut = mid + line.squash * (thin - mid) + travel;
        // A knot at canvas boundary `b` samples column `b`, so `col` is its x.
        const pull = inside
          ? 0
          : (1 - FLICK_PULL) * ((col < x0 ? x0 : x1 + 1) - col);
        return [pull * k, thin - y + (shut - thin) * k];
      }
    }
  };
}

/**
 * The share of a smile's corner lift (`mouthForm`'s `lift`) each vertex of
 * `mouth_teeth` takes, by its knot's column and its rest y: all of it at the
 * top edge of the teeth's own paint in that column and above, none at the
 * bottom edge and below, linear between. Teeth do not bend with the lips: on
 * the full bend their band, a few px thick, read as a white outline curling
 * up into the corners. Their top stays under the line, so no interior shows
 * between the two, and their bottom edge stays as straight as drawn; the
 * band is taller toward the corners, where a smile bares more of them (a
 * bottom edge taking half the lift was tried on the corpus and the straight
 * one picked by the user, 2026-12-05). A column with no paint reads the
 * nearest one with some (the left on a tie); a layer without `rowRuns` reads
 * as its crop.
 */
export function teethLift(
  teeth: LayerInput,
  xs: number[],
  opening: Opening,
): (p: [number, number], i: number) => number {
  const cols = columnRuns(teeth);
  const box = boxOfLayer(teeth);
  const span = (col: number) => {
    if (cols.size === 0) return { top: box.y1, bottom: box.y0 };
    let runs: number[][] | undefined;
    for (
      let d = 0;
      (runs = cols.get(col - d) ?? cols.get(col + d)) === undefined;
      d++
    );
    return {
      top: edgesOf(teeth, runs[0]).top,
      bottom: edgesOf(teeth, runs[runs.length - 1]).bottom,
    };
  };
  return ([, y], i) => {
    const { top, bottom } = span(columnOfKnot(xs[i % xs.length], opening));
    return Math.min(1, Math.max(0, (y - bottom) / (top - bottom)));
  };
}

/** The pixel column a knot (model x) samples: a knot at canvas boundary `c`
 *  samples column `c`, except the boundary after the opening's last column,
 *  which samples the last. */
export function columnOfKnot(knot: number, opening: Opening): number {
  const boundary = Math.round(knot + opening.canvasW / 2);
  return boundary === opening.x1 + 1 ? opening.x1 : boundary;
}

/** The MouthOpen fold as a warp on a part's mesh. `xs` are the model-x knots
 *  the mesh was cut on (`mouthMesh`); a vertex's knot is read by its index,
 *  never from its rounded position. With `shift` (`closedMouth`), every
 *  vertex of a column is moved, on top of the fold, by the shift's straight
 *  part at every stop of `CLOSED_MOUTH_EASE` and by the stop's share of its
 *  curvature; without it the warp has the two stops 0 and 1. */
export function mouthFoldWarp(
  role: LipRole | LipInsideRole,
  mesh: IkiMesh,
  xs: number[],
  box: Box,
  opening: Opening,
  shift?: MouthShift,
): IkiWarp {
  const fold = mouthFold(role, opening);
  if (shift === undefined) {
    return localWarp(P.MouthOpen, mesh, box, [0, 1], (p, v, i) =>
      fold(columnOfKnot(xs[i % xs.length], opening), p[1], v),
    );
  }
  const share = new Map(CLOSED_MOUTH_EASE);
  return localWarp(
    P.MouthOpen,
    mesh,
    box,
    CLOSED_MOUTH_EASE.map(([v]) => v),
    (p, v, i) => {
      const x = xs[i % xs.length];
      const col = columnOfKnot(x, opening);
      const [dx, dy] = fold(col, p[1], v);
      const tip = v === 1 ? 0 : shift.tip(x + opening.canvasW / 2);
      return [
        dx,
        dy + shift.straight(col) + share.get(v)! * shift.curve(col) + tip,
      ];
    },
  );
}

/** The `closedMouth` shift of a column, model y (+y up): the drawn line minus
 *  the closed line's smooth centre, split into its straight part (the chord
 *  through its values at the two ends of the line's span inside the
 *  opening) and its curvature (the rest). Past the span a column takes the
 *  nearest end's, so the curvature there is 0. */
export interface MouthShift {
  straight(col: number): number;
  curve(col: number): number;
  /** The lift of a drooping tip at a knot's own canvas boundary (x1 and
   *  x1 + 1 sample the same column but lift apart), on top of the rest at
   *  every stop but 1. */
  tip(boundary: number): number;
  report: ClosedMouthReport;
}

/** The shift of `line` (a `ClosedMouth` line, continuous canvas px) against
 *  `opening`'s closed line: a column `c` reads the line at its centre,
 *  `c + 0.5`, and the closed centre at `c`, the column the fold samples
 *  there. */
export function closedMouthShift(
  opening: Opening,
  line: readonly (readonly [number, number])[],
  canvasH: number,
): MouthShift {
  // The span in column indices: the columns whose centres the line reaches.
  const lo = Math.max(opening.x0, line[0][0] - 0.5);
  const hi = Math.min(opening.x1, line[line.length - 1][0] - 0.5);
  const clamp = (col: number) => Math.min(hi, Math.max(lo, col));
  const lineAt = (x: number) => {
    let k = 1;
    while (k < line.length - 1 && line[k][0] < x) k++;
    const [[xa, ya], [xb, yb]] = [line[k - 1], line[k]];
    return canvasH / 2 - (ya + ((x - xa) / (xb - xa)) * (yb - ya));
  };
  const shift = (col: number) => {
    const c = clamp(col);
    return lineAt(c + 0.5) - opening.closedCentre(c);
  };
  const [left, right] = [shift(lo), shift(hi)];
  const straight = (col: number) =>
    hi > lo ? left + ((right - left) * (clamp(col) - lo)) / (hi - lo) : left;
  const curve = (col: number) => shift(col) - straight(col);
  // A hooked stroke can hang below the smoothed bottom right where the
  // drawing turns up. Recover that drop over the last mesh interval and
  // continue the drawn slope for at most one more. Move whole columns so
  // the triangles at the already tapered tips keep their area. `edge` is the
  // end column's outer boundary, so a symmetric mouth lifts both tips alike.
  const tipLift = (col: number, edge: number, side: number) => {
    const step = MOUTH_KNOT_PX;
    const end = clamp(col);
    // The guide starts at the first dark column, so a faint end leaves it
    // short: its nearest slope stands in for up to one knot, then fades over
    // one more, rather than dropping one corner's lift at a missing column.
    const weight = Math.min(1, 2 - Math.abs(end - col) / step);
    if (hi - lo < 2 * step || weight <= 0) return () => 0;
    // Limit the extrapolation to one knot in either axis, even for a
    // near-vertical end to the guide. A nearly flat guide barely lifts.
    const rise = Math.min(
      step,
      lineAt(end + 0.5) - lineAt(end - side * step + 0.5),
    );
    const bottom = opening.closedCentre(col) - (UPPER_THIN * opening.w) / 2;
    const drop = Math.min(rise, bottom - opening.at(col).Tu);
    if (drop <= 0) return () => 0;
    return (boundary: number) => {
      const t = (side * (boundary - edge)) / step;
      return (
        weight *
        (t <= 0 ? drop * Math.max(0, 1 + t) : drop + Math.min(t, 1) * rise)
      );
    };
  };
  const leftTip = tipLift(opening.x0, opening.x0, -1);
  const rightTip = tipLift(opening.x1, opening.x1 + 1, 1);
  let curvature = 0;
  for (let c = Math.ceil(lo); c <= hi; c++)
    curvature = Math.max(curvature, Math.abs(curve(c)));
  return {
    straight,
    curve,
    tip: (boundary) => leftTip(boundary) + rightTip(boundary),
    // Canvas px, y down.
    report: {
      span: [lo + 0.5, hi + 0.5],
      straight: [-left, -right],
      curvature,
    },
  };
}

/** `closedMouth` checked against the layers and the canvas: a plain object
 *  with only `line`, of at least 2 points on the canvas, x strictly
 *  ascending, over a lip set, reaching the centres of at least half of the
 *  opening's columns (fewer would shut the rest on one end's shift), and
 *  nowhere further from the closed line than the lip set is tall. */
export function checkClosedMouth(
  v: unknown,
  byRole: Map<string, LayerInput>,
  canvas: { width: number; height: number },
): ClosedMouth {
  checkedKeys("closedMouth", v, ["line"], ClosedMouthError);
  const line = (v as { line?: unknown }).line;
  if (!Array.isArray(line) || line.length < 2) {
    throw new ClosedMouthError(
      `closedMouth.line must be an array of at least 2 [x, y] points, got ${JSON.stringify(line)}`,
    );
  }
  line.forEach((p: unknown, i) => {
    const at = `closedMouth.line[${i}]`;
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !p.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      throw new ClosedMouthError(
        `${at} must be [x, y], two finite numbers, got ${JSON.stringify(p)}`,
      );
    }
    const [x, y] = p as number[];
    if (x < 0 || x > canvas.width || y < 0 || y > canvas.height) {
      throw new ClosedMouthError(
        `${at} [${x}, ${y}] is off the ${canvas.width} x ${canvas.height} canvas`,
      );
    }
    if (i > 0 && x <= line[i - 1][0]) {
      throw new ClosedMouthError(
        `${at}[0] ${x} must be greater than closedMouth.line[${i - 1}][0] ${line[i - 1][0]}: x is strictly ascending`,
      );
    }
  });
  if (!isLipSet(byRole)) {
    throw new ClosedMouthError(
      `closedMouth needs the lip set ${LIP_ROLES.join(", ")}: the lip set shuts on the drawn line`,
    );
  }
  const opening = mouthOpening(byRole);
  const { x0, x1 } = opening;
  const first = line[0][0] as number;
  const last = line[line.length - 1][0] as number;
  const covered = Math.max(
    0,
    Math.floor(Math.min(x1, last - 0.5)) -
      Math.ceil(Math.max(x0, first - 0.5)) +
      1,
  );
  const n = x1 - x0 + 1;
  if (covered < n / 2) {
    throw new ClosedMouthError(
      `closedMouth.line spans canvas x ${first}..${last}, over the centres of ${covered} of the opening's ${n} columns (${x0}..${x1}): it must cover at least half of them`,
    );
  }
  // A line read off another feature, or given y up, would move the lips any
  // distance. The drawn mouth is where the lip set was placed, so its line
  // lies within the set's own height of the closed line: mint's straight
  // part is 5 px at most, its opening alone 27 px tall.
  const checked = line as [number, number][];
  const shift = closedMouthShift(
    opening,
    checked,
    byRole.get("lip_upper")!.canvasH,
  );
  const tall = bh(unionBoxes(LIP_ROLES.map((r) => boxOfLayer(byRole.get(r)!))));
  for (let c = x0; c <= x1; c++) {
    const d = Math.abs(shift.straight(c) + shift.curve(c));
    if (d > tall) {
      throw new ClosedMouthError(
        `closedMouth.line lies ${d.toFixed(1)} px from the lip set's closed line at canvas x ${c + 0.5}, more than the set's ${tall} px height: is it the mouth's line, in canvas px with y down?`,
      );
    }
  }
  return { line: checked };
}

/** A lip's `[dx, dy]` at MouthOpen 0 at a canvas pixel `(col, row)` as the
 *  mesh renders it, for landing the drawn mouth's corner ink on `lip_upper`
 *  (@ikijs/mcp's `closedMouth.inkPath`): read at the pixel's centre off the STORED
 *  offsets (the numbers the `.iki` carries, rounded as `localWarp` rounds
 *  them) of the `columnMesh` triangle containing it — the
 *  cell by knot and row, its triangle by the cell's top-left–bottom-right
 *  diagonal, the three vertices weighted barycentrically. The thin and the
 *  taper move a column's rows by different amounts and the renderer is
 *  linear over a triangle, never bilinear over a cell, so no one row stands
 *  for the column. `undefined` for a pixel centre outside the part's box (the
 *  mesh's domain), which has no field. `byRole` must be the layers as the rig
 *  measures them (the canvas-sized ones): a box measured on a smaller frame
 *  clamps differently, and the knot grid starts at the union's edge. With
 *  `closedMouth` (checked by the caller) it reads that rig's keyform at 0,
 *  the drawn line's shift in it. */
export function mouthRestLanding(
  byRole: Map<string, LayerInput>,
  closedMouth?: ClosedMouth,
): (
  role: "lip_upper" | "lip_lower",
  col: number,
  row: number,
) => [number, number] | undefined {
  const rig = buildMouthRig(byRole, closedMouth);
  const fields = new Map<
    string,
    { box: Box; xs: number[]; rows: number; d: [number, number][] }
  >();
  for (const role of ["lip_upper", "lip_lower"] as const) {
    const box = boxOfLayer(byRole.get(role)!);
    const { mesh, xs } = mouthMesh(box, rig.knots);
    const warp = mouthFoldWarp(role, mesh, xs, box, rig.opening, rig.shift);
    const offsets = warp.keyforms[0].offsets;
    fields.set(role, {
      box,
      xs,
      rows: offsets.length / 2 / xs.length - 1,
      d: Array.from({ length: offsets.length / 2 }, (_, i) => [
        offsets[2 * i] * bw(box),
        offsets[2 * i + 1] * bh(box),
      ]),
    });
  }
  const { canvasW, canvasH } = byRole.get("lip_upper")!;
  return (role, col, row) => {
    const { box, xs, rows, d } = fields.get(role)!;
    const x = col + 0.5 - canvasW / 2;
    const y = canvasH / 2 - (row + 0.5);
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return undefined;
    let k = 1;
    while (k < xs.length - 1 && xs[k] < x) k++;
    // The cell's fractions: fx along the knots, fy down the rows (row 0 is
    // the box's top, as `mouthMesh` lays them).
    const down = ((box.y1 - y) / bh(box)) * rows;
    const r = Math.min(rows - 1, Math.floor(down));
    const fx = (x - xs[k - 1]) / (xs[k] - xs[k - 1]);
    const fy = down - r;
    const at = (i: number, j: number) => d[i * xs.length + j];
    const tl = at(r, k - 1);
    const br = at(r + 1, k);
    // The diagonal runs TL→BR, so the lower-left triangle [BL, BR, TL] is
    // the one with fx <= fy.
    const [a, s, t] =
      fx <= fy ? [at(r + 1, k - 1), fy, fx] : [at(r, k), fx, fy];
    const lerp = (c: number) => tl[c] + s * (a[c] - tl[c]) + t * (br[c] - a[c]);
    return [lerp(0), lerp(1)];
  };
}

/** A lip's dy at MouthOpen 0 at a canvas pixel `(col, row)` as the mesh
 *  renders it, for the composer's closed preview: the second of
 *  {@link mouthRestLanding}'s pair, for a rig built without `closedMouth`.
 *  `undefined` for a pixel centre outside the part's box. */
export function mouthRestShift(
  byRole: Map<string, LayerInput>,
): (
  role: "lip_upper" | "lip_lower",
  col: number,
  row: number,
) => number | undefined {
  const landing = mouthRestLanding(byRole);
  return (role, col, row) => landing(role, col, row)?.[1];
}

/** The knots (model x) shared by the parts over the three's union: its edges,
 *  every `MOUTH_KNOT_PX` between, and the opening's first column, its last
 *  column and the boundary after it. */
export function mouthKnots(union: Box, opening: Opening): number[] {
  const half = opening.canvasW / 2;
  const step = MOUTH_KNOT_PX;
  const xs = [union.x0];
  while (xs[xs.length - 1] + step < union.x1 - 0.3 * step)
    xs.push(xs[xs.length - 1] + step);
  xs.push(union.x1);
  const fixed = new Set([union.x0, union.x1]);
  for (const x of [
    opening.x0 - half,
    opening.x1 - half,
    opening.x1 + 1 - half,
  ]) {
    // Fixed before the lookup: a boundary already on a grid knot must not be
    // replaced by the next one either.
    fixed.add(x);
    if (xs.includes(x)) continue;
    const near = xs.findIndex((v) => Math.abs(v - x) < 0.3 * step);
    // Unlike `hairFrontGrid`, which skips a bend within reach of an edge, the
    // opening's boundaries must be knots, at the cost of a ~1 px cell; an
    // edge or an earlier boundary is never replaced. `x1` is one so that the
    // last column's own index, where the travel is pinned, is a knot: the
    // boundary after it samples the same column but sits at its right edge.
    if (near >= 0 && !fixed.has(xs[near])) xs[near] = x;
    else xs.push(x);
  }
  xs.sort((p, q) => p - q);
  for (const x of xs) {
    if (!Number.isInteger(x + half)) {
      throw new Error(
        `auto-rig: mouth knot ${x} is not an integer canvas boundary`,
      );
    }
  }
  return xs;
}

/** A part's mesh over `box` on the knots inside it plus its edges, rows every
 *  `MOUTH_KNOT_PX`; `xs` is the knot list the fold indexes. */
export function mouthMesh(
  box: Box,
  knots: number[],
): { mesh: IkiMesh; xs: number[] } {
  const xs = [box.x0, ...knots.filter((k) => k > box.x0 && k < box.x1), box.x1];
  const rows = cellsFor(bh(box), MOUTH_KNOT_PX, 2, 40);
  const ys = Array.from(
    { length: rows + 1 },
    (_, r) => box.y1 - (bh(box) * r) / rows,
  );
  return { mesh: columnMesh(box, { xs, ys }), xs };
}

export interface MouthRig {
  opening: Opening;
  /** The Form frame of the three's union, shared by every part
   *  (the inside parts lie inside `mouth_inner`'s box). */
  frame: MouthFrame;
  knots: number[];
  union: Box;
  /** The drawn line's shift (`closedMouth`), when one is given. */
  shift?: MouthShift;
}

export function buildMouthRig(
  byRole: Map<string, LayerInput>,
  closedMouth?: ClosedMouth,
): MouthRig {
  const opening = mouthOpening(byRole);
  const union = unionBoxes(LIP_ROLES.map((r) => boxOfLayer(byRole.get(r)!)));
  return {
    opening,
    frame: mouthFrameOf(union),
    knots: mouthKnots(union, opening),
    union,
    ...(closedMouth !== undefined
      ? {
          shift: closedMouthShift(
            opening,
            closedMouth.line,
            byRole.get("lip_upper")!.canvasH,
          ),
        }
      : {}),
  };
}

/** The least share of the lips' width their opening is taken for in a frown;
 *  the corpus openings are 0.85 to 0.97 of it. */
const FROWN_REACH = 0.85;

/** The bend a frown still lacks on the shut mouth (`frownBend`), model units:
 *  what takes its corners from where `mouthForm` leaves them to `FROWN_DROP`
 *  of the mouth's width under its middle. The shut line's own bend is read
 *  from its ends and its middle, as the `u²` term of the shared frame; it runs
 *  flat past the opening, so an opening much narrower than the lips counts as
 *  `FROWN_REACH` of them, or the term would grow without end. 0 when the lips
 *  frown that far already. */
export function frownDepth({ opening, frame, shift }: MouthRig): number {
  const { x0, x1, centre } = opening;
  const y = (col: number) =>
    opening.closedCentre(col) +
    (shift === undefined ? 0 : shift.straight(col) + shift.curve(col));
  const reach = Math.max(FROWN_REACH, (x1 - x0 + 1) / 2 / frame.half);
  const smile = ((y(x0) + y(x1)) / 2 - y(centre)) / reach ** 2;
  return Math.max(0, FROWN_DROP * 2 * frame.half + smile - frame.amp);
}

/** Where the mouth is, for the head's frame and the turn: a lip set's
 *  interior centre across, the seam at the opening's centre down, and the
 *  union of its parts; a single closed mouth's centre and its box (with the
 *  open drawing's, when there is one). */
export function mouthAnchor(byRole: Map<string, LayerInput>): {
  at: { x: number; y: number };
  box: Box;
} {
  const box = (role: string) => boxOfLayer(byRole.get(role)!);
  if (isLipSet(byRole)) {
    const opening = mouthOpening(byRole);
    return {
      at: {
        x: cx(box("mouth_inner")),
        y: opening.at(opening.centre).seam,
      },
      box: unionBoxes(LIP_ROLES.map(box)),
    };
  }
  const m = box("mouth");
  return {
    at: { x: cx(m), y: cy(m) },
    box: byRole.has("mouth_open") ? unionBoxes([m, box("mouth_open")]) : m,
  };
}
