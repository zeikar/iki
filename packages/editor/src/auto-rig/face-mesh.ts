/**
 * The face plate's mesh: the head, and — when the face layer paints them — the
 * neck and the ears as further islands of the same drawing, drawn first so the
 * head slides over them. The head island ends just under the jaw's outline and
 * along the head's own outline under each ear; the neck island runs from the
 * collar up under the jaw. Its hidden top carries the shade below the jaw
 * so a rising chin uncovers it. Each ear island reaches in under the head a little —
 * on the near side that tuck rides the head, on the far side it slides deeper
 * under it as the ear lags — so an ear never opens a gap beside it.
 */

import type { IkiMesh } from "@ikijs/format";
import { fadeToOutline, type HeadFrame } from "./head";
import {
  bh,
  bw,
  cellsFor,
  clamp,
  cx,
  cy,
  roundTo,
  type Box,
  type Cells,
} from "./layout";
import { AMPLITUDE } from "./profile";

export type Region = "head" | "neck" | "ear";

export interface FaceMesh {
  mesh: IkiMesh;
  /** Per vertex: the island it belongs to. */
  region: Region[];
  /** The head island's triangles start at this index into `mesh.indices`. */
  headStart: number;
}

/** How far below the cut the neck's hidden top samples the drawing, hh: in
 *  the neck's shade, clear of the jaw's own line and its darkest band, so the
 *  neck a chin uncovers is one even tone. */
const SAMPLE_BELOW = 0.04;
/** How far an ear island reaches in under the head's outline, hh: enough to
 *  stay under the head island's edge, which follows that line only through
 *  the island's columns and strays a little either side of it between them.
 *  On the near side the tuck rides the head; on the far side it slides
 *  deeper under it as the ear lags. */
const EAR_TUCK = 0.08;
/** Merge columns this close. A strip that narrow loses both triangles
 *  to the short-edge check, leaving a vertical gap in the cheek. */
const MERGE_DISTANCE = 0.5;

export function buildFaceMesh(
  frame: HeadFrame,
  b: Box,
  head: Cells,
  neckCells: Cells,
  /** Level rows shared by the head's columns, a column's own below its cut
   *  collapsed onto it: for a turn that moves neighbouring rows apart
   *  (`projection.ts`), which folds the slanting cells rows spread over each
   *  column's own height leave beside the cheek. */
  level = false,
): FaceMesh {
  const vertices: number[] = [];
  const uvs: number[] = [];
  const region: Region[] = [];
  const pos: [number, number][] = [];
  const add = (u: number, y: number, uy: number, r: Region, x = u): number => {
    vertices.push(
      roundTo((x - cx(b)) / bw(b), 1e-5),
      roundTo((y - cy(b)) / bh(b), 1e-5),
    );
    uvs.push(
      roundTo((u - b.x0) / bw(b), 1e-5),
      roundTo((b.y1 - uy) / bh(b), 1e-5),
    );
    region.push(r);
    pos.push([x, y]);
    return region.length - 1;
  };
  // A cell's two triangles, less either one with no area (a column that
  // lies wholly outside the head collapses to its top).
  const quad = (
    out: number[],
    tl: number,
    tr: number,
    bl: number,
    br: number,
    rising = false,
  ) => {
    const triangles = rising
      ? [
          [bl, br, tr],
          [bl, tr, tl],
        ]
      : [
          [bl, br, tl],
          [tl, br, tr],
        ];
    for (const [p, q, t] of triangles) {
      // Two corners on one spot (a collapsed column's rows) make a sliver
      // that only rounding gives an area.
      const apart = (i: number, j: number) =>
        Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]) >
        MERGE_DISTANCE;
      const area =
        (pos[q][0] - pos[p][0]) * (pos[t][1] - pos[p][1]) -
        (pos[t][0] - pos[p][0]) * (pos[q][1] - pos[p][1]);
      if (apart(p, q) && apart(q, t) && apart(p, t) && Math.abs(area) > 0.5)
        out.push(p, q, t);
    }
  };
  const pad = 3 + 0.1 * frame.wMax;
  // Whether the plate's paint reaches into [x0, x1] on any row between yTop
  // and yBot (but for a face read apart its row spans are half-widths about
  // the axis, so an off-centre row gets the pad).
  const painted = (
    x0: number,
    x1: number,
    yTop: number,
    yBot: number,
  ): boolean => {
    // A loose stroke below the jaw can be only one row high. Don't
    // discard the cell carrying it between two sparse samples.
    const steps =
      level && frame.jaw && yBot < frame.jaw.topAt((x0 + x1) / 2)
        ? Math.max(8, Math.ceil(yTop - yBot))
        : 8;
    for (let i = 0; i <= steps; i++) {
      const y = yTop + ((yBot - yTop) * i) / steps;
      const left = frame.paintedHalfAt(y, -1) + pad;
      const right = frame.paintedHalfAt(y, 1) + pad;
      if (x1 >= frame.axisX - left && x0 <= frame.axisX + right) return true;
      // Near a tilted crown even a narrow row may sit wholly to one side
      // of the axis. Its half-width alone would clip the visible tip.
      const runs = level ? frame.faceRuns(y) : undefined;
      if (runs?.length && x1 >= runs[0] && x0 <= runs[runs.length - 1])
        return true;
    }
    return false;
  };

  // A lattice whose rows run between a per-column top and bottom, cells kept
  // by `keep`; returns its triangles.
  const island = (
    xs: number[],
    rowsOf: (
      x: number,
      column: number,
    ) => { y: number; uy: number; x?: number }[],
    r0: Region,
    keep: (c: number, r: number, col: { y: number }[][]) => boolean,
  ): number[] => {
    const cols = xs.map(rowsOf);
    const ids = cols.map((col, c) =>
      col.map((p) => add(xs[c], p.y, p.uy, r0, p.x)),
    );
    const out: number[] = [];
    const rows = cols[0].length - 1;
    // Under an ear the cut can drop many rows in one column. Split that
    // edge at the rows of the taller column instead of fanning them all to
    // one high corner. The slivers of a fan fold on a diagonal turn.
    const edge = (c: number, other: number) => {
      const high = cols[c][rows].y;
      const low = cols[other][rows].y;
      if (!level || r0 !== "head" || high <= low || high === cols[c][0].y)
        return ids[c];
      return ids[c].map((id, r) => {
        if (r === 0 || cols[c][r - 1].y !== high) return id;
        const y = cols[other][r].y;
        if (y === low) return ids[other][r];
        const x = xs[c] + (xs[other] - xs[c]) * ((high - y) / (high - low));
        return add(x, y, y, r0);
      });
    };
    const strips = xs.slice(1).map((_, c) => [edge(c, c + 1), edge(c + 1, c)]);
    const jaw = level && r0 === "head" ? frame.jaw : undefined;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c + 1 < xs.length; c++) {
        if (!keep(c, r, cols)) continue;
        const [left, right] = strips[c];
        // Run the diagonal along the jaw. Across it, a vertex high in the
        // cheek pulls a short stretch of the stroke up with it on a nod.
        // Without an ear cut the mesh reaches the crop's bottom. Read
        // the stroke itself to find the cell it passes through.
        const end = cols[c + 1][r + 1].y;
        const rising =
          jaw &&
          xs[c] >= jaw.tip &&
          end <= jaw.edgeAt(xs[c + 1]) &&
          end < jaw.topAt(xs[c + 1]);
        quad(out, left[r], right[r], left[r + 1], right[r + 1], rising);
      }
    }
    return out;
  };

  // Columns at even steps, plus the chin's and the jaw corners' own, so the
  // cut's V runs through vertices rather than chording off its tip, the
  // chin's shade band's ends, so no cell chords the band on past them, and
  // on a face without a neck the end of the head's edge under an ear and the
  // chin's tip.
  // Without hair the painted face itself is the measured silhouette. Give
  // its two boundary points vertices so the rendered width matches the fit.
  const bare = level && !frame.hairShell;
  const columns = (
    x0: number,
    x1: number,
    n: number,
    silhouette = false,
  ): number[] => {
    const xs = Array.from(
      { length: n + 1 },
      (_, c) => x0 + ((x1 - x0) * c) / n,
    );
    const neck = frame.neck;
    const step = (x1 - x0) / n;
    // The head's own widest reach (its ears left out): past it a column is
    // wholly outside the head, and the head island must still reach it.
    const at = [
      frame.axisX - frame.headReach(-1) + 0.5,
      frame.axisX + frame.headReach(1) - 0.5,
    ];
    // A level row ends short of a column whose cut lies far higher, so between
    // that column and the next the head island chords inside the cheek's line
    // beside an ear, and the turn breaks the line there: a column between them
    // keeps it on the island.
    if (level) {
      const inner = (side: -1 | 1) => frame.headReach(side) - 0.5 - step / 2;
      at.push(frame.axisX - inner(-1), frame.axisX + inner(1));
      if (frame.jaw) {
        const { tip } = frame.jaw;
        const reach = Math.ceil((0.4 * frame.hh) / step);
        for (let j = -reach; j <= reach; j++) at.push(tip + (j * step) / 2);
      }
      if (silhouette) {
        at.push(
          frame.axisX - frame.paintedHalfAt(frame.eyeY, -1),
          frame.axisX + frame.paintedHalfAt(frame.eyeY, 1),
        );
      }
    }
    // Without a neck, where the head's edge under an ear ends: it is
    // straight from the head's widest reach (the column above) down to
    // there, so with a column at its end it follows the cheek's line rather
    // than chording across the bend into the jaw.
    if (neck === undefined) {
      // And the chin's tip, or the cells either side of it chord it off.
      if (!level && (frame.earOn(-1) ?? frame.earOn(1))) at.push(frame.tipX);
      for (const side of [-1, 1] as const) {
        // A mirrored ear column on a bare cheek crowds the level rows
        // against its edge and folds a sliver when the head turns.
        const ear =
          frame.earOn(side) ??
          (level ? undefined : frame.earOn(side < 0 ? 1 : -1));
        if (ear !== undefined)
          at.push(frame.axisX + side * ear.edgeAt(ear.bottom));
      }
    }
    if (neck !== undefined) {
      at.push(
        frame.axisX,
        frame.axisX - neck.half,
        frame.axisX + neck.half,
        frame.axisX - neck.waist,
        frame.axisX + neck.waist,
      );
      if (neck.bandEnd !== undefined)
        at.push(frame.axisX - neck.bandEnd, frame.axisX + neck.bandEnd);
    }
    // Each takes the even column near it (not an end), or one of its own —
    // never a column another has taken, so none of them is lost; one near an
    // end is left to it.
    const placed = new Set<number>();
    for (const k of at) {
      if (k <= x0 || k >= x1) continue;
      if ([...placed].some((i) => Math.abs(xs[i] - k) <= MERGE_DISTANCE))
        continue;
      const near = xs.findIndex(
        (x, i) => !placed.has(i) && Math.abs(x - k) < 0.3 * step,
      );
      if (near > 0 && near < n) {
        xs[near] = k;
        placed.add(near);
      } else if (near < 0 || (silhouette && Math.abs(xs[near] - k) >= 1))
        placed.add(xs.push(k) - 1);
    }
    return xs.sort((a, b) => a - b);
  };

  const indices: number[] = [];
  const neck = frame.neck;
  if (neck !== undefined) {
    const span = neck.span + pad;
    const nc = cellsFor(2 * span, neckCells.px, neckCells.min, neckCells.max);
    // Inside the crop: a collar flaring nearly as wide as the plate must not
    // put a vertex's texture off it.
    const xs = columns(
      Math.max(b.x0, frame.axisX - span),
      Math.min(b.x1, frame.axisX + span),
      nc,
    );
    // The hidden rows show the drawing SAMPLE_BELOW under the cut, thinning
    // to the row just under it at the neck's outline (which must run on
    // unbroken above the cut). Under the chin that is the neck below the
    // shade band the head carries; past the band's end, where the cut runs
    // just under the stroke, it is whatever shade the neck keeps there.
    const sampleBelow = (x: number) =>
      Math.max(
        1,
        SAMPLE_BELOW *
          frame.hh *
          fadeToOutline(Math.abs(x - frame.axisX), neck),
      );
    // The jaw's corners: the highest the cut runs across the neck. Beside
    // the neck a column's cut is the head's own side outline instead, up the
    // cheek (or, past the head's widest reach, the plate's top): there the
    // island only carries what the plate paints under the jaw's corners — a
    // collar's flare — or it would hold a still copy of the cheek beside the
    // turning head.
    let highest = -Infinity;
    for (const x of xs) {
      if (Math.abs(x - frame.axisX) <= neck.half)
        highest = Math.max(highest, frame.cutAt(x));
    }
    const cutOf = (x: number) => Math.min(frame.cutAt(x), highest);
    // One level top, above the jaw's corners: a top following the jaw's V
    // would show its own diagonal edge once the chin slides and lifts off it.
    // On a projected diagonal with roll the far cheek can lift clear
    // of the old top. Carry the paint to eye height before the pose.
    const reach = highest + AMPLITUDE.hiddenNeck * frame.hh;
    const top = Math.min(b.y1, level ? Math.max(reach, frame.eyeY) : reach);
    const realRows = cellsFor(
      highest - b.y0,
      neckCells.px,
      neckCells.min,
      neckCells.max,
    );
    // The face and neck share one picture. Cut a wider hidden top at
    // rest, carrying the side lines up with their shade. The visible
    // rows and every texture coordinate stay on the original drawing.
    const base = Math.max(highest + 2, neck.topY);
    const flare = level
      ? Math.max(
          0,
          Math.min((top - base) / 2, neck.waist / 2, bw(b) / 2 - span),
        )
      : 0;
    const hiddenRows = flare ? 4 : 3;
    indices.push(
      ...island(
        xs,
        (x) => {
          const cut = cutOf(x);
          const sample = Math.max(b.y0, cut - sampleBelow(x));
          const extra =
            flare * clamp((x - frame.axisX) / Math.max(1, neck.half), -1, 1);
          const pts: { y: number; uy: number; x?: number }[] = [
            { x: x + extra, y: top, uy: sample },
            {
              x: x + extra / 4,
              y: (top + (flare ? base : cut)) / 2,
              uy: sample,
            },
            ...(flare ? [{ y: base, uy: sample }] : []),
            { y: cut + 1, uy: sample },
            { y: cut, uy: cut },
          ];
          // Level rows, shared by every column (a column's own rows above
          // its cut collapse onto it): the neck's cells stay square rather
          // than slanting with the jaw's V.
          for (let r = 1; r <= realRows; r++) {
            const y = Math.min(
              cut,
              highest - ((highest - b.y0) * r) / realRows,
            );
            pts.push({ y, uy: y });
          }
          return pts;
        },
        "neck",
        (c, r, cols) => {
          const top = Math.max(cols[c][r].y, cols[c + 1][r].y);
          const bot = Math.min(cols[c][r + 1].y, cols[c + 1][r + 1].y);
          if (r < hiddenRows) {
            // The hidden rows show the drawing just under the jaw.
            const mid = (xs[c] + xs[c + 1]) / 2;
            const y = Math.max(b.y0, cutOf(mid) - sampleBelow(mid));
            return painted(xs[c], xs[c + 1], y, y);
          }
          return painted(xs[c], xs[c + 1], top, bot);
        },
      ),
    );
  }
  for (const side of [-1, 1] as const) {
    const ear = frame.earOn(side);
    if (ear === undefined || ear.layered) continue;
    // Rows over the band, each running from under the head's outline (by
    // EAR_TUCK) out past the ear.
    const tuck = EAR_TUCK * frame.hh;
    const yTop = Math.min(b.y1, ear.top + 2);
    const yBot = Math.max(b.y0, ear.bottom - 2);
    const nr = cellsFor(yTop - yBot, 16, 3, 10);
    const outer = ear.outer + pad;
    let inner = Infinity;
    for (let r = 0; r <= nr; r++)
      inner = Math.min(inner, ear.attachAt(yTop - ((yTop - yBot) * r) / nr));
    const nc = cellsFor(outer - (inner - tuck), 12, 2, 6);
    const ids: number[][] = [];
    const xsOf: number[][] = [];
    for (let r = 0; r <= nr; r++) {
      const y = yTop - ((yTop - yBot) * r) / nr;
      const d0 = Math.max(0, ear.attachAt(y) - tuck);
      const row: number[] = [];
      const xs: number[] = [];
      for (let c = 0; c <= nc; c++) {
        // Left to right whichever side, so the cells wind as the head's.
        const k = side < 0 ? nc - c : c;
        const x = clamp(
          frame.axisX + side * (d0 + ((outer - d0) * k) / nc),
          b.x0,
          b.x1,
        );
        xs.push(x);
        row.push(add(x, y, y, "ear"));
      }
      ids.push(row);
      xsOf.push(xs);
    }
    for (let r = 0; r < nr; r++) {
      for (let c = 0; c < nc; c++) {
        const x0 = Math.min(xsOf[r][c], xsOf[r + 1][c]);
        const x1 = Math.max(xsOf[r][c + 1], xsOf[r + 1][c + 1]);
        const yt = yTop - ((yTop - yBot) * r) / nr;
        const yb = yTop - ((yTop - yBot) * (r + 1)) / nr;
        if (!painted(x0, x1, yt, yb)) continue;
        quad(
          indices,
          ids[r][c],
          ids[r][c + 1],
          ids[r + 1][c],
          ids[r + 1][c + 1],
        );
      }
    }
  }

  const headStart = indices.length;
  const cols = cellsFor(bw(b), head.px, head.min, head.max);
  const rows = cellsFor(bh(b), head.px, head.min, head.max);
  const xs = columns(b.x0, b.x1, cols, bare);
  const bottoms = xs.map((x) => Math.max(b.y0, frame.cutAt(x)));
  if (level && frame.jaw && (frame.earOn(-1) ?? frame.earOn(1))) {
    // A straight edge between columns can cut across the ink on a curved
    // jaw. Move both ends down by the clearance it loses between them.
    // A steep edge can cross the jaw's upper limit between columns.
    // Check each sample, but never lower a corner in the ear itself.
    const cuts = bottoms.slice();
    for (let i = 1; i < xs.length; i++) {
      const left = xs[i - 1];
      const right = xs[i];
      const ear = frame.earOn((left + right) / 2 < frame.axisX ? -1 : 1);
      if (ear && Math.max(cuts[i - 1], cuts[i]) > ear.bottom) continue;
      let drop = 0;
      const first = b.x0 + Math.ceil(left - b.x0 - 0.5) + 0.5;
      for (let x = first; x < right; x++) {
        const t = (x - left) / (right - left);
        const line = cuts[i - 1] + (cuts[i] - cuts[i - 1]) * t;
        const cut = frame.cutAt(x);
        if (cut < frame.jaw.topAt(x)) drop = Math.max(drop, line - cut);
      }
      for (const j of [i - 1, i])
        bottoms[j] = Math.max(b.y0, Math.min(bottoms[j], cuts[j] - drop));
    }
  }
  const lowest = Math.min(...bottoms);
  indices.push(
    ...island(
      xs,
      (_, i) => {
        const bottom = bottoms[i];
        const last = level ? lowest : bottom;
        const step = (b.y1 - last) / rows;
        return Array.from({ length: rows + 1 }, (_, r) => {
          const row = b.y1 - ((b.y1 - last) * r) / rows;
          const eye =
            bare && r > 0 && r < rows && Math.abs(row - frame.eyeY) < step / 2;
          const even = Math.max(bottom, eye ? frame.eyeY : row);
          // A level row that ends just over the cut goes down to it: what is
          // left below is a sliver, and one fanned out to a column cut far
          // higher (under an ear) folds on the least shear.
          const y = level && even - bottom < 0.7 * step ? bottom : even;
          return { y, uy: y };
        });
      },
      "head",
      (c, r, cols) => {
        // A column wholly outside the head (past the ears' reach, beside the
        // neck) has collapsed to its top: fanning cells out of it would
        // sweep over the ear.
        const height = (k: number) =>
          cols[k][0].y - cols[k][cols[k].length - 1].y;
        if (height(c) < 1 || height(c + 1) < 1) return false;
        return painted(
          xs[c],
          xs[c + 1],
          Math.max(cols[c][r].y, cols[c + 1][r].y),
          Math.min(cols[c][r + 1].y, cols[c + 1][r + 1].y),
        );
      },
    ),
  );
  return { mesh: { vertices, uvs, indices }, region, headStart };
}
