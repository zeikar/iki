import type { IkiMesh } from "@ikijs/format";
import type { LayerInput } from "./types";

/** An axis-aligned box in model space (origin canvas centre, +y up). */
export interface Box {
  x0: number;
  x1: number;
  /** Bottom edge (smaller y). */
  y0: number;
  /** Top edge (larger y). */
  y1: number;
}

export function boxOfLayer(layer: LayerInput): Box {
  return boxOfPixels(layer.bbox, layer.canvasW, layer.canvasH);
}

export function boxOfPixels(
  b: { x: number; y: number; w: number; h: number },
  canvasW: number,
  canvasH: number,
): Box {
  return {
    x0: b.x - canvasW / 2,
    x1: b.x + b.w - canvasW / 2,
    y0: canvasH / 2 - (b.y + b.h),
    y1: canvasH / 2 - b.y,
  };
}

export const cx = (b: Box): number => (b.x0 + b.x1) / 2;
export const cy = (b: Box): number => (b.y0 + b.y1) / 2;
export const bw = (b: Box): number => b.x1 - b.x0;
export const bh = (b: Box): number => b.y1 - b.y0;

export function unionBoxes(boxes: Box[]): Box {
  return {
    x0: Math.min(...boxes.map((b) => b.x0)),
    x1: Math.max(...boxes.map((b) => b.x1)),
    y0: Math.min(...boxes.map((b) => b.y0)),
    y1: Math.max(...boxes.map((b) => b.y1)),
  };
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export function smoothstep(e0: number, e1: number, v: number): number {
  if (e1 === e0) return v < e0 ? 0 : 1;
  const t = clamp((v - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export const DEG = Math.PI / 180;

/** Round for the written model: every number the rig emits goes through one
 *  of these, so the file stays small and a re-rig is byte-stable. */
export const roundTo = (v: number, step: number): number => {
  const r = Math.round(v / step) * step;
  // Normalise -0 and float noise from the multiply (0.30000000000000004).
  return r === 0
    ? 0
    : Number(r.toFixed(Math.max(0, -Math.floor(Math.log10(step)))));
};

/** How finely a mesh or grid is cut: about `px` per cell, `min`…`max` cells
 *  a side. */
export interface Cells {
  /** Target cell size, px. */
  px: number;
  min: number;
  max: number;
}

/** Cells for a span of `size` px at about `cell` px each. */
export function cellsFor(
  size: number,
  cell: number,
  min: number,
  max: number,
): number {
  return clamp(Math.ceil(size / cell), min, max);
}

/**
 * A regular grid mesh in part-local ±0.5 space, row 0 on top — the layout of
 * `createGridMesh`, with vertex coordinates rounded so the file stays small.
 */
export function gridMesh(cols: number, rows: number): IkiMesh {
  const vertices: number[] = [];
  const uvs: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      vertices.push(
        roundTo(c / cols - 0.5, 1e-5),
        roundTo(0.5 - r / rows, 1e-5),
      );
      uvs.push(roundTo(c / cols, 1e-5), roundTo(r / rows, 1e-5));
    }
  }
  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = r * (cols + 1) + c;
      const tr = tl + 1;
      const bl = tl + cols + 1;
      const br = bl + 1;
      indices.push(bl, br, tl, tl, br, tr);
    }
  }
  return { vertices, uvs, indices };
}

/** A mesh over `b` on `grid` (rows need not be even); row 0 on top, each cell split as `gridMesh`'s. */
export function columnMesh(
  b: Box,
  grid: { xs: number[]; ys: number[] },
): IkiMesh {
  const { xs, ys } = grid;
  const rows = ys.length - 1;
  const vertices: number[] = [];
  const uvs: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const v = (ys[0] - ys[r]) / (ys[0] - ys[rows]);
    for (const x of xs) {
      const u = (x - b.x0) / bw(b);
      vertices.push(roundTo(u - 0.5, 1e-5), roundTo(0.5 - v, 1e-5));
      uvs.push(roundTo(u, 1e-5), roundTo(v, 1e-5));
    }
  }
  const n = xs.length;
  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c + 1 < n; c++) {
      const tl = r * n + c;
      const bl = tl + n;
      indices.push(bl, bl + 1, tl, tl, bl + 1, tl + 1);
    }
  }
  return { vertices, uvs, indices };
}

/** Splits the cells left of `axisX` along their other diagonal, in place, so
 *  that a mesh of `gridMesh`'s cells is its own mirror image about the axis: a
 *  dome's outline then runs along the diagonals on both sides, and a bent row
 *  does not notch it at every cell on one of them. */
export function mirrorSplit(mesh: IkiMesh, box: Box, axisX: number): void {
  const at = meshPoints(mesh, box);
  const { indices } = mesh;
  for (let i = 0; i < indices.length; i += 6) {
    const [bl, br, tl] = indices.slice(i, i + 3);
    const tr = indices[i + 5];
    if ((at[tl][0] + at[tr][0]) / 2 < axisX)
      indices.splice(i, 6, bl, br, tr, tl, bl, tr);
  }
}

/** Model-space position of each mesh vertex of a part laid over `box`. */
export function meshPoints(mesh: IkiMesh, box: Box): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < mesh.vertices.length; i += 2) {
    out.push([
      cx(box) + mesh.vertices[i] * bw(box),
      cy(box) + mesh.vertices[i + 1] * bh(box),
    ]);
  }
  return out;
}

/** The triangle under (x,y) in a mesh at rest, as [vertex, weight] pairs.
 *  `from` skips the islands drawn behind the one to sample. */
export function triangleAt(
  rest: [number, number][],
  idx: number[],
  x: number,
  y: number,
  from = 0,
): [number, number][] | undefined {
  for (let t = from; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const [ax0, ay0] = rest[a];
    const [bx0, by0] = rest[b];
    const [cx0, cy0] = rest[c];
    const d = (by0 - cy0) * (ax0 - cx0) + (cx0 - bx0) * (ay0 - cy0);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((by0 - cy0) * (x - cx0) + (cx0 - bx0) * (y - cy0)) / d;
    const v = ((cy0 - ay0) * (x - cx0) + (ax0 - cx0) * (y - cy0)) / d;
    const w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    return [
      [a, u],
      [b, v],
      [c, w],
    ];
  }
  return undefined;
}

/** Per canvas column, its opaque runs as `[top, bottom)` crop rows, top
 *  first: the transpose of `rowRuns`. */
export function columnRuns(layer: LayerInput): Map<number, number[][]> {
  const cols = new Map<number, number[][]>();
  (layer.rowRuns ?? []).forEach((runs, k) => {
    for (let i = 0; i < runs.length; i += 2) {
      for (let c = runs[i]; c < runs[i + 1]; c++) {
        const list = cols.get(c) ?? [];
        const last = list[list.length - 1];
        if (last !== undefined && last[1] === k) last[1] = k + 1;
        else list.push([k, k + 1]);
        cols.set(c, list);
      }
    }
  });
  return cols;
}

/** v = a t² + b t + c with t = u - mean. */
export interface Quadratic {
  mean: number;
  a: number;
  b: number;
  c: number;
}

/** The quadratic through `points`, [u, v], by least squares; `undefined` where
 *  they do not settle one (fewer than three different u). */
export function fitQuadratic(
  points: [number, number][],
): Quadratic | undefined {
  // About the mean of u, for conditioning.
  const mean = points.reduce((s, [u]) => s + u, 0) / points.length;
  const s = [0, 0, 0, 0, 0];
  const r = [0, 0, 0];
  for (const [u, v] of points) {
    const t = u - mean;
    for (let k = 0; k <= 4; k++) s[k] += t ** k;
    for (let k = 0; k <= 2; k++) r[k] += t ** k * v;
  }
  // The normal equations, by Cramer's rule.
  const det3 = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const m = [
    [s[4], s[3], s[2]],
    [s[3], s[2], s[1]],
    [s[2], s[1], s[0]],
  ];
  const rhs = [r[2], r[1], r[0]];
  const d = det3(m);
  const [a, b, c] = [0, 1, 2].map(
    (j) =>
      det3(m.map((row, i) => row.map((v, k) => (k === j ? rhs[i] : v)))) / d,
  );
  return [a, b, c].every(Number.isFinite) ? { mean, a, b, c } : undefined;
}
