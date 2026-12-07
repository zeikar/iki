// The editor's default model, the initial EditorDocument source. It began as a
// copy of examples/playground/src/sample-model.ts; the two are now separate
// models and are edited independently.
import {
  StandardParameter,
  type IkiBinding,
  type IkiMesh,
  type IkiModel,
  type IkiPart,
  type IkiWarp,
  type IkiWarpGrid,
} from "@ikijs/format";
import { bakeHeadTurnGridWarp } from "./mesh-generator";

/**
 * A hand-authored flat-shaded ("vector") anime bust, built entirely from
 * solid-color polygon meshes — no texture assets. Shading is faked by stacking
 * parts: the iris is three nested ellipses under a lid shadow, the hair is a
 * dark back mass, a mid front mass, dark strand lines and a light shine band.
 * It exists to make the default model read as a real character while still
 * exercising the whole rig: blink (eyelid fold), gaze (iris/pupil translate),
 * lip-sync (mouth open/form warps), brows, head-turn (faceWarp cylinder bend),
 * breath (body + head bob), and hair-sway physics (side locks and ahoge).
 *
 * Authoring convention: every mesh is built in MODEL-PIXEL units centered on the
 * part's local origin, and each part uses `width: 1, height: 1` so the mesh
 * coordinates pass through untouched except for the part `transform`. That keeps
 * `scaleX`/`rotate` bindings (mouth, brows, locks) acting about each part's own
 * origin, `translateX/Y` bindings (gaze) moving a part as a whole, and `warps`
 * keyforms (eyelid fold, mouth) deforming a mesh per-vertex. Shapes are drawn
 * in absolute model space and shifted onto the part origin when meshed.
 */

type Rgba = [number, number, number, number];
type Pt = readonly [number, number];

// --- palette (RGBA, 0..1) ---------------------------------------------------
const SKIN: Rgba = [1.0, 0.91, 0.86, 1];
const SKIN_SHADOW: Rgba = [0.97, 0.78, 0.75, 1];
const NOSE: Rgba = [0.9, 0.66, 0.64, 1];
const BLUSH: Rgba = [1.0, 0.55, 0.58, 0.32];
const BLUSH_LINE: Rgba = [0.94, 0.47, 0.52, 0.55];
const HAIR: Rgba = [0.42, 0.26, 0.25, 1];
const HAIR_DARK: Rgba = [0.29, 0.17, 0.18, 1];
const HAIR_BACK: Rgba = [0.36, 0.22, 0.22, 1];
const HAIR_LIGHT: Rgba = [0.6, 0.39, 0.35, 1];
const HAIR_SHINE: Rgba = [0.74, 0.52, 0.47, 0.9];
const EYE_WHITE: Rgba = [1.0, 1.0, 1.0, 1];
const IRIS_RIM: Rgba = [0.09, 0.25, 0.36, 1];
const IRIS: Rgba = [0.15, 0.5, 0.6, 1];
const IRIS_LIGHT: Rgba = [0.46, 0.86, 0.8, 1];
const PUPIL: Rgba = [0.05, 0.1, 0.16, 1];
const LID_SHADE: Rgba = [0.24, 0.27, 0.48, 0.3];
const HIGHLIGHT: Rgba = [1.0, 1.0, 1.0, 0.95];
const LASH: Rgba = [0.16, 0.09, 0.11, 1];
const LASH_SOFT: Rgba = [0.42, 0.24, 0.24, 1];
const MOUTH: Rgba = [0.58, 0.2, 0.24, 1];
const TONGUE: Rgba = [0.95, 0.5, 0.53, 1];
const SHIRT: Rgba = [0.97, 0.96, 0.97, 1];
const SHIRT_SHADE: Rgba = [0.82, 0.82, 0.9, 1];
const COLLAR: Rgba = [0.17, 0.21, 0.38, 1];
const COLLAR_LINE: Rgba = [0.96, 0.96, 0.98, 1];
const RIBBON: Rgba = [0.86, 0.24, 0.3, 1];
const RIBBON_DARK: Rgba = [0.64, 0.14, 0.2, 1];

// --- shape helpers ----------------------------------------------------------
// uvs are required by the format (length === vertices length, each in 0..1) but
// unused for color-only parts, so every vertex gets a harmless (0.5, 0.5).

/**
 * A mesh under construction, in PART-LOCAL px. `ref` holds, per vertex, the y
 * the vertex folds about (a stroke's centerline y, or 0 for a filled shape), so
 * the eyelid fold can collapse a stroke onto the closed-lid curve while keeping
 * its thickness.
 */
interface Shape {
  vertices: number[];
  indices: number[];
  ref: number[];
}

function toMesh(shape: Shape): IkiMesh {
  return {
    vertices: shape.vertices,
    uvs: shape.vertices.map(() => 0.5),
    indices: shape.indices,
  };
}

function merge(...shapes: Shape[]): Shape {
  const out: Shape = { vertices: [], indices: [], ref: [] };
  for (const s of shapes) {
    const base = out.vertices.length / 2;
    out.vertices.push(...s.vertices);
    out.indices.push(...s.indices.map((i) => i + base));
    out.ref.push(...s.ref);
  }
  return out;
}

const mirror = (pts: readonly Pt[]): Pt[] => pts.map(([x, y]) => [-x, y]);

/** Sample a Catmull-Rom spline through `ctrl` (a closed loop or an open path). */
function spline(ctrl: readonly Pt[], closed: boolean, steps = 5): Pt[] {
  const n = ctrl.length;
  const at = (i: number): Pt =>
    closed ? ctrl[(i + n) % n] : ctrl[Math.max(0, Math.min(n - 1, i))];
  const out: Pt[] = [];
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t * t * t);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(ctrl[n - 1]);
  return out;
}

/**
 * An open path of quadratic curves with SHARP joints: segment i bows sideways
 * by `bends[i]` px (positive = to the left of travel). Used for hair, whose
 * strand tips must stay pointed where a spline would round them off.
 */
function bow(pts: readonly Pt[], bends: readonly number[], steps = 4): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const cx = (ax + bx) / 2 - ((by - ay) / len) * bends[i];
    const cy = (ay + by) / 2 + ((bx - ax) / len) * bends[i];
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      out.push([
        u * u * ax + 2 * u * t * cx + t * t * bx,
        u * u * ay + 2 * u * t * cy + t * t * by,
      ]);
    }
  }
  return out;
}

/** Ear-clipping triangulation of a simple polygon (either winding). */
function triangulate(pts: readonly Pt[]): number[] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    area += x0 * y1 - x1 * y0;
  }
  const ring = pts.map((_, i) => i);
  if (area < 0) ring.reverse();
  const cross = (a: Pt, b: Pt, c: Pt) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out: number[] = [];
  while (ring.length > 3) {
    let clipped = false;
    for (let i = 0; i < ring.length && !clipped; i++) {
      const ia = ring[(i + ring.length - 1) % ring.length];
      const ib = ring[i];
      const ic = ring[(i + 1) % ring.length];
      const [a, b, c] = [pts[ia], pts[ib], pts[ic]];
      if (cross(a, b, c) <= 0) continue;
      const blocked = ring.some(
        (j) =>
          j !== ia &&
          j !== ib &&
          j !== ic &&
          cross(a, b, pts[j]) > 0 &&
          cross(b, c, pts[j]) > 0 &&
          cross(c, a, pts[j]) > 0,
      );
      if (blocked) continue;
      out.push(ia, ib, ic);
      ring.splice(i, 1);
      clipped = true;
    }
    // A static asset: a self-intersecting outline is an authoring bug.
    if (!clipped)
      throw new Error("sample-model: outline is not a simple polygon");
  }
  out.push(ring[0], ring[1], ring[2]);
  return out;
}

/** A filled outline (absolute model px), shifted onto the part origin. */
function fill(outline: readonly Pt[], ox: number, oy: number): Shape {
  const pts = outline.filter(
    (p, i) =>
      Math.hypot(
        p[0] - outline[(i + 1) % outline.length][0],
        p[1] - outline[(i + 1) % outline.length][1],
      ) > 0.01,
  );
  return {
    vertices: pts.flatMap(([x, y]) => [x - ox, y - oy]),
    indices: triangulate(pts),
    ref: pts.map(() => 0),
  };
}

/** A filled ellipse fan around its center (absolute center, radii in px). */
function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  ox: number,
  oy: number,
  segments = 32,
): Shape {
  const vertices = [cx - ox, cy - oy];
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    vertices.push(cx - ox + Math.cos(a) * rx, cy - oy + Math.sin(a) * ry);
    indices.push(0, i + 1, i === segments - 1 ? 1 : i + 2);
  }
  return { vertices, indices, ref: new Array<number>(segments + 1).fill(0) };
}

/**
 * A closed outline that is single-valued in x (an eye), meshed as a strip of
 * upper/lower vertex pairs at shared x columns. Every triangle spans one narrow
 * column, so when the eyelid fold flattens the shape onto a curve no triangle
 * bridges a long chord above it (an ear-clipped fill would).
 */
function band(
  outline: readonly Pt[],
  ox: number,
  oy: number,
  cols = 24,
): Shape {
  const xs = outline.map(([x]) => x);
  const lo = xs.indexOf(Math.min(...xs));
  const hi = xs.indexOf(Math.max(...xs));
  const n = outline.length;
  const chain = (from: number, to: number, step: number): Pt[] => {
    const out: Pt[] = [outline[from]];
    for (let i = from; i !== to; ) {
      i = (i + step + n) % n;
      out.push(outline[i]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };
  const yAt = (c: Pt[], x: number) => {
    for (let i = 1; i < c.length; i++) {
      if (x <= c[i][0]) {
        const t = (x - c[i - 1][0]) / (c[i][0] - c[i - 1][0] || 1);
        return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
      }
    }
    return c[c.length - 1][1];
  };
  const a = chain(lo, hi, 1);
  const b = chain(lo, hi, -1);
  const out: Shape = { vertices: [], indices: [], ref: [] };
  for (let i = 0; i <= cols; i++) {
    const x = xs[lo] + ((xs[hi] - xs[lo]) * i) / cols;
    out.vertices.push(x - ox, yAt(a, x) - oy, x - ox, yAt(b, x) - oy);
    out.ref.push(0, 0);
    if (i > 0) {
      const k = (i - 1) * 2;
      out.indices.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
  }
  return out;
}

/**
 * A tapered stroke along a spline through `ctrl` (absolute px), `widths` given
 * per control point. Strip-triangulated, so it never self-intersects badly.
 */
function stroke(
  ctrl: readonly Pt[],
  widths: readonly number[],
  ox: number,
  oy: number,
  steps = 5,
): Shape {
  const center = spline(ctrl, false, steps);
  const width = (i: number) => {
    const f = (i / (center.length - 1)) * (ctrl.length - 1);
    const k = Math.min(ctrl.length - 2, Math.floor(f));
    return widths[k] + (widths[k + 1] - widths[k]) * (f - k);
  };
  const out: Shape = { vertices: [], indices: [], ref: [] };
  center.forEach(([x, y], i) => {
    const [px, py] = center[Math.max(0, i - 1)];
    const [nx, ny] = center[Math.min(center.length - 1, i + 1)];
    const len = Math.hypot(nx - px, ny - py) || 1;
    const hx = (-(ny - py) / len) * (width(i) / 2);
    const hy = ((nx - px) / len) * (width(i) / 2);
    out.vertices.push(x + hx - ox, y + hy - oy, x - hx - ox, y - hy - oy);
    out.ref.push(y - oy, y - oy);
    if (i > 0) {
      const a = (i - 1) * 2;
      out.indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  });
  return out;
}

// --- part builder -----------------------------------------------------------
interface PartOptions {
  deformer?: string;
  bindings?: IkiBinding[];
  masks?: string[];
  warps?: IkiWarp[];
}

function part(
  id: string,
  color: Rgba,
  order: number,
  x: number,
  y: number,
  shape: Shape,
  { deformer = "faceWarp", bindings, masks, warps }: PartOptions = {},
): IkiPart {
  return {
    id,
    color,
    width: 1,
    height: 1,
    order,
    transform: { x, y },
    deformer,
    mesh: toMesh(shape),
    ...(bindings ? { bindings } : {}),
    ...(masks ? { clip: { masks } } : {}),
    ...(warps ? { warps } : {}),
  };
}

// --- warp grid (head-turn) --------------------------------------------------
/**
 * Generate (cols+1)*(rows+1) MODEL-space grid control points, row-major.
 * Row 0 is the TOP (y = maxY); y decreases with row index (+y up).
 * Column 0 is left (x = minX); x increases with column index.
 */
function generateGridPoints(
  cols: number,
  rows: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): number[] {
  const pts: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const y = maxY - t * (maxY - minY);
    for (let col = 0; col <= cols; col++) {
      const s = col / cols;
      const x = minX + s * (maxX - minX);
      pts.push(x, y);
    }
  }
  return pts;
}

// Face warp grid: 6×6 cells spanning the whole head, front hair and side locks
// included — a vertex outside the grid would be pinned to its edge, so every
// faceWarp part (and its sway reach) must stay inside it.
const faceGrid: IkiWarpGrid = {
  cols: 6,
  rows: 6,
  points: generateGridPoints(6, 6, -320, 320, -360, 500),
};
// Cylinder-bend keyforms for the group warp — curvature lives here only; the
// rigid tilt/translate stays on headDeformer (no double-apply). The bake's
// cylinder is sized to the grid, which is wider than the face, so its offsets
// are scaled back to the head's own depth.
const TURN_DEPTH = 0.36;
const bakedTurn = bakeHeadTurnGridWarp(faceGrid, StandardParameter.AngleX);
const faceWarp = {
  ...bakedTurn,
  keyforms: bakedTurn.keyforms.map((k) => ({
    ...k,
    offsets: k.offsets.map((o) => o * TURN_DEPTH),
  })),
};

// --- eyes -------------------------------------------------------------------
const EYE_X = 96;
const EYE_Y = 14;
/** Closed-lid curve in eye-local px: a soft "︶" the whole eye folds onto. */
const LID_CLOSED_Y = -8;
const LID_SAG = 7;
// 60 = the eye's half-width, so the sag fades out at the corners.
const lidCurve = (x: number) =>
  LID_CLOSED_Y - LID_SAG * (1 - Math.min(1, (x / 60) ** 2));

/**
 * Eyelid FOLD blink (Live2D-style): instead of sliding a lid down, every eye
 * part deforms — as EyeOpen → 0 each vertex maps onto the shared closed-lid
 * curve, keeping `k` of its height about its fold reference (`shape.ref`: 0
 * for a filled shape, the centerline for a stroke). Because every eye part
 * collapses onto the SAME curve, the lash covers the flattened eyeball.
 * EyeOpen=1 → rest (zero offsets = the authored open shape); =0 → folded.
 */
function lidFold(
  parameter: string,
  shape: Shape,
  k: number,
  lift = 0,
): IkiWarp {
  const closed: number[] = [];
  const zeros: number[] = [];
  for (let i = 0; i < shape.vertices.length; i += 2) {
    const vx = shape.vertices[i];
    const vy = shape.vertices[i + 1];
    const ref = shape.ref[i / 2];
    closed.push(0, lidCurve(vx) + lift + (vy - ref) * k - vy);
    zeros.push(0, 0);
  }
  return {
    parameter,
    keyforms: [
      { value: 0, offsets: closed },
      { value: 1, offsets: zeros },
    ],
  };
}

const gaze = (): IkiBinding[] => [
  {
    parameter: StandardParameter.EyeballX,
    channel: "translateX",
    from: -20,
    to: 20,
  },
  {
    parameter: StandardParameter.EyeballY,
    channel: "translateY",
    from: -12,
    to: 12,
  },
];

// Eye outlines are authored for the character's RIGHT eye (screen-left, outer
// corner toward -x) in eye-local px; the left eye mirrors them.
const EYE_WHITE_PTS: Pt[] = [
  [-58, 2],
  [-50, 24],
  [-30, 40],
  [-4, 46],
  [22, 43],
  [44, 31],
  [57, 12],
  [50, -12],
  [32, -30],
  [6, -38],
  [-20, -35],
  [-42, -22],
];
const LID_SHADE_PTS: Pt[] = [
  [-64, 4],
  [-42, 20],
  [-16, 29],
  [10, 30],
  [36, 23],
  [62, 8],
  [62, 62],
  [-64, 62],
];

/** One eye's parts. `side` is the character's side; `dir` mirrors the art. */
function eye(side: "L" | "R"): IkiPart[] {
  const dir = side === "L" ? 1 : -1;
  const ex = dir * EYE_X;
  const open =
    side === "L"
      ? StandardParameter.EyeOpenLeft
      : StandardParameter.EyeOpenRight;
  const art = (pts: readonly Pt[]) =>
    (side === "L" ? mirror(pts) : pts).map(([x, y]): Pt => [x + ex, y + EYE_Y]);
  const at = (dx: number, dy: number): [number, number] => [
    ex + dx,
    EYE_Y + dy,
  ];

  const white = band(art(spline(EYE_WHITE_PTS, true, 4)), ex, EYE_Y);
  const shade = fill(art(spline(LID_SHADE_PTS, false, 4)), ex, EYE_Y);
  const lash = merge(
    stroke(
      art([
        [-71, -6],
        [-62, 8],
        [-50, 28],
        [-30, 44],
        [-4, 50],
        [22, 46],
        [44, 35],
        [58, 17],
      ]),
      [1, 12, 15, 12, 10, 8, 6, 2],
      ex,
      EYE_Y,
    ),
    stroke(
      art([
        [-46, 38],
        [-58, 48],
        [-70, 52],
      ]),
      [7, 4, 0],
      ex,
      EYE_Y,
      3,
    ),
    stroke(
      art([
        [-56, 24],
        [-68, 28],
        [-78, 26],
      ]),
      [7, 4, 0],
      ex,
      EYE_Y,
      3,
    ),
  );
  const lashLower = stroke(
    art([
      [-60, -2],
      [-52, -16],
      [-40, -26],
    ]),
    [4, 3.5, 0],
    ex,
    EYE_Y,
    3,
  );
  const lidLine = stroke(
    art([
      [-50, 42],
      [-32, 58],
      [-8, 64],
      [14, 62],
    ]),
    [0, 3.5, 3, 0],
    ex,
    EYE_Y,
  );
  const clip = { masks: [`eyeWhite${side}`] };
  const irisPart = (
    id: string,
    color: Rgba,
    order: number,
    dx: number,
    dy: number,
    rx: number,
    ry: number,
  ) => {
    const [x, y] = at(dx, dy);
    return part(id, color, order, x, y, ellipse(x, y, rx, ry, x, y), {
      bindings: gaze(),
      ...clip,
    });
  };

  return [
    // The sclera doubles as the clip mask for everything inside the eye AND
    // folds closed on blink: collapsing the white shuts the clip region, so the
    // eyeball vanishes under the descending lid.
    part(`eyeWhite${side}`, EYE_WHITE, 4, ex, EYE_Y, white, {
      warps: [lidFold(open, white, 0.03)],
    }),
    // Iris gradient: dark rim, mid ring, light lower glow, pupil. They stay
    // static and round (no fold) — the closing sclera clips them away.
    irisPart(`iris${side}`, IRIS_RIM, 4.1, 0, 2, 31, 38),
    irisPart(`irisMid${side}`, IRIS, 4.2, 0, -3, 26, 31),
    irisPart(`irisLight${side}`, IRIS_LIGHT, 4.3, 0, -19, 19, 12),
    irisPart(`pupil${side}`, PUPIL, 4.4, 0, 3, 12, 17),
    // Upper-lid shadow over sclera and iris; folds with the lid.
    part(`eyeShade${side}`, LID_SHADE, 4.5, ex, EYE_Y, shade, {
      ...clip,
      warps: [lidFold(open, shade, 0.03)],
    }),
    // Highlights sit up-left in BOTH eyes (one light source), not mirrored.
    irisPart(`highlight${side}`, HIGHLIGHT, 4.6, -11, 16, 9, 11),
    irisPart(`highlight2${side}`, HIGHLIGHT, 4.7, 12, -15, 4.5, 4.5),
    part(`lashLower${side}`, LASH_SOFT, 5, ex, EYE_Y, lashLower, {
      warps: [lidFold(open, lashLower, 0.6, -2)],
    }),
    // Upper lash — rests as the arc over the open eye, then FOLDS onto the
    // closed-lid curve (the visible closed-eye line).
    part(`lash${side}`, LASH, 5.1, ex, EYE_Y, lash, {
      warps: [lidFold(open, lash, 0.75)],
    }),
    part(`lidLine${side}`, LASH_SOFT, 5.2, ex, EYE_Y, lidLine, {
      warps: [lidFold(open, lidLine, 0.3)],
    }),
  ];
}

function brow(side: "L" | "R"): IkiPart {
  const dir = side === "L" ? 1 : -1;
  const bx = dir * 94;
  const by = 98;
  const pts: Pt[] = [
    [-46, -8],
    [-24, 3],
    [0, 7],
    [24, 4],
    [40, -3],
  ];
  const art = (side === "L" ? mirror(pts) : pts).map(
    ([x, y]): Pt => [x + bx, y + by],
  );
  const y =
    side === "L" ? StandardParameter.BrowLeftY : StandardParameter.BrowRightY;
  const angle =
    side === "L"
      ? StandardParameter.BrowLeftAngle
      : StandardParameter.BrowRightAngle;
  return part(
    `brow${side}`,
    HAIR_DARK,
    6,
    bx,
    by,
    stroke(art, [2, 5, 6.5, 7.5, 6], bx, by),
    {
      bindings: [
        { parameter: y, channel: "translateY", from: -14, to: 14 },
        { parameter: angle, channel: "rotate", from: -12, to: 12 },
      ],
    },
  );
}

// --- mouth ------------------------------------------------------------------
const MOUTH_Y = -122;
const MOUTH_HALF_W = 26;
const MOUTH_COLS = 13;

/** The OPEN mouth (rest mesh): top and bottom rows of a strip, corners met. */
function mouthShape(): Shape {
  const top: number[] = [];
  const bottom: number[] = [];
  for (let i = 0; i < MOUTH_COLS; i++) {
    const x = -MOUTH_HALF_W + (2 * MOUTH_HALF_W * i) / (MOUTH_COLS - 1);
    const u2 = (x / MOUTH_HALF_W) ** 2;
    top.push(x, 4 + 2 * u2);
    bottom.push(x, 4 + 2 * u2 - 36 * (1 - u2) ** 0.75);
  }
  const indices: number[] = [];
  for (let i = 0; i < MOUTH_COLS - 1; i++) {
    const b = MOUTH_COLS + i;
    indices.push(i, i + 1, b + 1, i, b + 1, b);
  }
  const vertices = [...top, ...bottom];
  return { vertices, indices, ref: new Array<number>(MOUTH_COLS * 2).fill(0) };
}
const mouth = mouthShape();

/** Per-vertex offsets for every mouth vertex, from a target function. */
function mouthKeyform(
  target: (x: number, y: number, isTop: boolean) => Pt,
): number[] {
  const offsets: number[] = [];
  for (let i = 0; i < mouth.vertices.length; i += 2) {
    const [x, y] = [mouth.vertices[i], mouth.vertices[i + 1]];
    const [tx, ty] = target(x, y, i / 2 < MOUTH_COLS);
    offsets.push(tx - x, ty - y);
  }
  return offsets;
}
// MouthOpen 0 collapses the open mouth onto a small closed smile line.
const mouthOpenWarp: IkiWarp = {
  parameter: StandardParameter.MouthOpen,
  keyforms: [
    {
      value: 0,
      offsets: mouthKeyform((x, _y, isTop) => {
        const cx = x * 0.72;
        const u2 = (x / MOUTH_HALF_W) ** 2;
        return [cx, -3 * (1 - u2) + (isTop ? 2.2 : -2.2)];
      }),
    },
    { value: 1, offsets: mouthKeyform((x, y) => [x, y]) },
  ],
};
// MouthForm bends the corners: −1 frown (corners down), +1 smile (corners up).
const mouthFormWarp: IkiWarp = {
  parameter: StandardParameter.MouthForm,
  keyforms: [
    {
      value: -1,
      offsets: mouthKeyform((x, y) => [x, y + 3 - 9 * (x / MOUTH_HALF_W) ** 2]),
    },
    { value: 0, offsets: mouthKeyform((x, y) => [x, y]) },
    {
      value: 1,
      offsets: mouthKeyform((x, y) => [
        x,
        y - 1.5 + 8 * (x / MOUTH_HALF_W) ** 2,
      ]),
    },
  ],
};

// --- hair -------------------------------------------------------------------
// ParamHairSwayX (driven by the PhysicsMotion spring) swings the side locks
// about their roots so they lag + overshoot the head turn.
const lockSway = (): IkiBinding[] => [
  {
    parameter: StandardParameter.HairSwayX,
    channel: "rotate",
    from: -5,
    to: 5,
  },
  {
    parameter: StandardParameter.HairSwayX,
    channel: "translateX",
    from: -6,
    to: 6,
  },
];

// Bangs' lower edge, left → right: alternating notches and pointed strand tips.
const BANG_EDGE: Pt[] = [
  [-238, 270],
  [-240, 150],
  [-214, 26],
  [-190, 150],
  [-160, 112],
  [-140, 186],
  [-102, 120],
  [-78, 180],
  [-38, 80],
  [-10, 172],
  [28, 114],
  [58, 182],
  [98, 122],
  [128, 184],
  [160, 110],
  [188, 152],
  [214, 28],
  [240, 150],
  [238, 270],
];
// Strand sides bow outward a little (convex strands); the outer temple strands
// curve in toward the face.
const BANG_BENDS = [
  0, -10, -14, -6, -6, -6, -8, -10, -10, -8, -6, -6, -6, -6, -6, -14, -10, 0,
];
const BANG_TOP: Pt[] = [
  [205, 345],
  [110, 376],
  [0, 384],
  [-110, 376],
  [-205, 345],
];
const bangOutline = [...bow(BANG_EDGE, BANG_BENDS), ...BANG_TOP];
const notches = BANG_EDGE.filter((_, i) => i % 2 === 1 && i > 1 && i < 17);

/** Crown shine ("angel ring"): an arc band with a toothed lower edge. */
function shineOutline(): Pt[] {
  const top: Pt[] = [];
  const bottom: Pt[] = [];
  // uneven tooth lengths so the band reads as light on strands, not a tiara
  const teeth = [0, 16, 4, 26, 6, 14, 5, 30, 4, 18, 6, 24, 4, 14, 0];
  const n = teeth.length - 1;
  for (let i = 0; i <= n; i++) {
    const x = -184 + (368 * i) / n;
    const y = 352 - 0.0021 * x * x;
    const taper = Math.sqrt(Math.max(0, 1 - (x / 190) ** 2));
    top.push([x, y + 5 * taper]);
    bottom.push([x, y - (4 + teeth[i]) * taper]);
  }
  return [...top, ...bottom.reverse()];
}

function sideLock(side: "L" | "R"): IkiPart[] {
  const dir = side === "L" ? 1 : -1;
  const rx = dir * 206;
  const ry = 236;
  const flip = (pts: readonly Pt[]) => pts.map(([x, y]): Pt => [dir * x, y]);
  const lock = stroke(
    flip([
      [206, 250],
      [212, 120],
      [210, 0],
      [204, -120],
      [214, -232],
      [228, -330],
    ]),
    [54, 52, 46, 40, 26, 0],
    rx,
    ry,
  );
  const shade = merge(
    stroke(
      flip([
        [222, 200],
        [228, 80],
        [224, -40],
        [220, -150],
        [226, -250],
      ]),
      [10, 16, 14, 10, 0],
      rx,
      ry,
    ),
    stroke(
      flip([
        [196, 60],
        [194, -40],
        [196, -150],
        [208, -240],
      ]),
      [0, 7, 6, 0],
      rx,
      ry,
    ),
  );
  return [
    part(`sideLock${side}`, HAIR, 8, rx, ry, lock, { bindings: lockSway() }),
    part(`sideLockShade${side}`, HAIR_DARK, 8.1, rx, ry, shade, {
      bindings: lockSway(),
    }),
  ];
}

// --- body (static: rides bodyDeformer, never the head turn) ------------------
// An open spline from one bottom corner over the shoulders to the other, so
// the bottom edge closes straight: a closed spline overshoots the sharp corners
// past the side shading.
const SHIRT_OUTLINE = spline(
  [
    [346, -530],
    [334, -450],
    [306, -388],
    [252, -345],
    [150, -310],
    [60, -282],
    [0, -298],
    [-60, -282],
    [-150, -310],
    [-252, -345],
    [-306, -388],
    [-334, -450],
    [-346, -530],
  ],
  false,
  4,
);
const LAPEL: Pt[] = [
  [-56, -280],
  [-140, -304],
  [-236, -338],
  [-288, -374],
  [-214, -428],
  [-124, -484],
  [-64, -530],
  [0, -530],
  [0, -458],
  [-22, -402],
  [-42, -334],
];
const COLLAR_STRIPE: Pt[] = [
  [-130, -318],
  [-226, -352],
  [-262, -375],
  [-202, -420],
  [-116, -472],
  [-66, -510],
];
const RIBBON_LOOP: Pt[] = [
  [-6, -444],
  [-30, -420],
  [-62, -414],
  [-74, -438],
  [-64, -464],
  [-30, -462],
];
const RIBBON_TAIL: Pt[] = [
  [-6, -452],
  [-34, -508],
  [-14, -516],
  [4, -462],
];

const bodyBreath = { deformer: "bodyDeformer" } as const;

export const sampleModel: IkiModel = {
  version: 1,
  name: "Anime Girl",
  canvas: { width: 1000, height: 1000 },
  textures: [],
  parameters: [
    {
      id: StandardParameter.MouthOpen,
      name: "Mouth Open",
      min: 0,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.MouthForm,
      name: "Mouth Form",
      min: -1,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.EyeOpenLeft,
      name: "Eye L",
      min: 0,
      max: 1,
      default: 1,
    },
    {
      id: StandardParameter.EyeOpenRight,
      name: "Eye R",
      min: 0,
      max: 1,
      default: 1,
    },
    {
      id: StandardParameter.EyeballX,
      name: "Gaze X",
      min: -1,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.EyeballY,
      name: "Gaze Y",
      min: -1,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.AngleX,
      name: "Head Angle",
      min: -30,
      max: 30,
      default: 0,
    },
    {
      id: StandardParameter.Breath,
      name: "Breath",
      min: 0,
      max: 1,
      default: 0,
    },
    {
      // Driven by the PhysicsMotion spring (not the host directly).
      id: StandardParameter.HairSwayX,
      name: "Hair Sway X",
      min: -20,
      max: 20,
      default: 0,
    },
    {
      id: StandardParameter.BrowLeftY,
      name: "Brow L Y",
      min: -1,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.BrowRightY,
      name: "Brow R Y",
      min: -1,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.BrowLeftAngle,
      name: "Brow L Angle",
      min: -1,
      max: 1,
      default: 0,
    },
    {
      id: StandardParameter.BrowRightAngle,
      name: "Brow R Angle",
      min: -1,
      max: 1,
      default: 0,
    },
  ],
  // bodyDeformer lifts the bust on breath. headDeformer (its child) tilts and
  // shifts the head as one rigid body about the neck pivot; faceWarp (parented
  // to it) adds the cylinder-bend curvature of the turn on top.
  deformers: [
    {
      id: "bodyDeformer",
      pivot: { x: 0, y: -500 },
      bindings: [
        {
          parameter: StandardParameter.Breath,
          channel: "translateY",
          from: 0,
          to: 6,
        },
      ],
    },
    {
      id: "headDeformer",
      parent: "bodyDeformer",
      pivot: { x: 0, y: -350 },
      bindings: [
        {
          parameter: StandardParameter.AngleX,
          channel: "rotate",
          from: 5,
          to: -5,
        },
        {
          parameter: StandardParameter.AngleX,
          channel: "translateX",
          from: -20,
          to: 20,
        },
        {
          parameter: StandardParameter.Breath,
          channel: "translateY",
          from: 0,
          to: 4,
        },
      ],
    },
    {
      kind: "warp" as const,
      id: "faceWarp",
      parent: "headDeformer",
      grid: faceGrid,
      warps: [faceWarp],
    },
  ],
  parts: [
    // back hair: the head's silhouette plus the long fall behind the
    // shoulders. Rigid on headDeformer, so the turning face slides over it.
    part(
      "backHair",
      HAIR_BACK,
      0,
      0,
      0,
      fill(
        spline(
          [
            [0, 428],
            [168, 400],
            [262, 318],
            [292, 180],
            [296, 0],
            [292, -170],
            [306, -320],
            [292, -452],
            [210, -470],
            [-210, -470],
            [-292, -452],
            [-306, -320],
            [-292, -170],
            [-296, 0],
            [-292, 180],
            [-262, 318],
            [-168, 400],
          ],
          true,
        ),
        0,
        0,
      ),
      { deformer: "headDeformer" },
    ),
    // the underside of the hair, seen beside the neck
    part(
      "backHairShade",
      HAIR_DARK,
      0.5,
      0,
      -160,
      fill(
        spline(
          [
            [0, 150],
            [204, 110],
            [244, -100],
            [264, -300],
            [244, -462],
            [-244, -462],
            [-264, -300],
            [-244, -100],
            [-204, 110],
          ],
          true,
        ),
        0,
        -160,
      ),
      { deformer: "headDeformer" },
    ),

    // neck + bust
    part(
      "neck",
      SKIN,
      1,
      0,
      -200,
      fill(
        [
          [-48, -60],
          [48, -60],
          [50, -230],
          [58, -296],
          [72, -340],
          [-72, -340],
          [-58, -296],
          [-50, -230],
        ],
        0,
        -200,
      ),
      bodyBreath,
    ),
    // jaw shadow: follows the chin (faceWarp), clipped to the still neck
    part(
      "neckShadow",
      SKIN_SHADOW,
      1.1,
      0,
      -200,
      fill(
        spline(
          [
            [-90, -120],
            [90, -120],
            [100, -170],
            [56, -228],
            [0, -246],
            [-56, -228],
            [-100, -170],
          ],
          true,
          4,
        ),
        0,
        -200,
      ),
      { masks: ["neck"] },
    ),
    part("body", SHIRT, 1.5, 0, -400, fill(SHIRT_OUTLINE, 0, -400), bodyBreath),
    part(
      "bodyShade",
      SHIRT_SHADE,
      1.6,
      0,
      -400,
      merge(
        fill(
          [
            [-60, -282],
            [0, -298],
            [60, -282],
            [44, -330],
            [0, -350],
            [-44, -330],
          ],
          0,
          -400,
        ),
        fill(
          [
            [-306, -388],
            [-334, -450],
            [-346, -530],
            [-300, -530],
            [-296, -450],
          ],
          0,
          -400,
        ),
        fill(
          [
            [306, -388],
            [296, -450],
            [300, -530],
            [346, -530],
            [334, -450],
          ],
          0,
          -400,
        ),
      ),
      bodyBreath,
    ),
    part(
      "collar",
      COLLAR,
      1.7,
      0,
      -400,
      merge(fill(LAPEL, 0, -400), fill(mirror(LAPEL), 0, -400)),
      bodyBreath,
    ),
    part(
      "collarStripe",
      COLLAR_LINE,
      1.8,
      0,
      -400,
      merge(
        stroke(COLLAR_STRIPE, [7, 7, 7, 7, 7, 7], 0, -400),
        stroke(mirror(COLLAR_STRIPE), [7, 7, 7, 7, 7, 7], 0, -400),
      ),
      bodyBreath,
    ),
    part(
      "ribbon",
      RIBBON,
      1.9,
      0,
      -446,
      merge(
        fill(spline(RIBBON_LOOP, true, 3), 0, -446),
        fill(spline(mirror(RIBBON_LOOP), true, 3), 0, -446),
        fill(RIBBON_TAIL, 0, -446),
        fill(mirror(RIBBON_TAIL), 0, -446),
      ),
      bodyBreath,
    ),
    part(
      "ribbonKnot",
      RIBBON_DARK,
      1.95,
      0,
      -446,
      fill(
        spline(
          [
            [-12, -432],
            [12, -432],
            [14, -458],
            [-14, -458],
          ],
          true,
          3,
        ),
        0,
        -446,
      ),
      bodyBreath,
    ),

    // ears (ride the face turn), mostly under the side locks
    part(
      "earR",
      SKIN_SHADOW,
      2,
      -200,
      8,
      fill(
        spline(
          [
            [-200, 46],
            [-222, 36],
            [-228, 6],
            [-220, -24],
            [-202, -38],
            [-190, 0],
          ],
          true,
        ),
        -200,
        8,
      ),
    ),
    part(
      "earL",
      SKIN_SHADOW,
      2,
      200,
      8,
      fill(
        spline(
          mirror([
            [-200, 46],
            [-222, 36],
            [-228, 6],
            [-220, -24],
            [-202, -38],
            [-190, 0],
          ]),
          true,
        ),
        200,
        8,
      ),
    ),

    // face skin
    part(
      "faceSkin",
      SKIN,
      3,
      0,
      40,
      fill(
        spline(
          [
            [0, 336],
            [150, 304],
            [196, 190],
            [200, 64],
            [194, -30],
            [176, -98],
            [126, -158],
            [62, -202],
            [26, -217],
            [0, -222],
            [-26, -217],
            [-62, -202],
            [-126, -158],
            [-176, -98],
            [-194, -30],
            [-200, 64],
            [-196, 190],
            [-150, 304],
          ],
          true,
        ),
        0,
        40,
      ),
    ),
    // shadow the bangs cast on the forehead (offset copy, clipped to the skin)
    part(
      "hairShadow",
      SKIN_SHADOW,
      3.2,
      0,
      200,
      fill(
        bangOutline.map(([x, y]): Pt => [x + 8, y - 16]),
        0,
        200,
      ),
      { masks: ["faceSkin"] },
    ),

    // blush
    part(
      "blushR",
      BLUSH,
      3.4,
      -124,
      -48,
      ellipse(-124, -48, 44, 20, -124, -48),
    ),
    part("blushL", BLUSH, 3.4, 124, -48, ellipse(124, -48, 44, 20, 124, -48)),
    // The hatch strokes slant the same way on both cheeks ("///"), as drawn
    // blush does; not mirrored on purpose.
    part(
      "blushLinesR",
      BLUSH_LINE,
      3.5,
      -124,
      -48,
      merge(
        ...[-148, -128, -108].map((x) =>
          stroke(
            [
              [x + 6, -38],
              [x - 4, -58],
            ],
            [3, 3],
            -124,
            -48,
            1,
          ),
        ),
      ),
    ),
    part(
      "blushLinesL",
      BLUSH_LINE,
      3.5,
      124,
      -48,
      merge(
        ...[108, 128, 148].map((x) =>
          stroke(
            [
              [x + 6, -38],
              [x - 4, -58],
            ],
            [3, 3],
            124,
            -48,
            1,
          ),
        ),
      ),
    ),

    ...eye("R"),
    ...eye("L"),
    brow("R"),
    brow("L"),

    // nose: a small side shadow, as anime noses are drawn
    part(
      "nose",
      NOSE,
      5.5,
      4,
      -62,
      fill(
        [
          [2, -46],
          [10, -66],
          [6, -72],
          [-4, -72],
          [4, -66],
        ],
        4,
        -62,
      ),
    ),

    // mouth: the open shape, folded shut by MouthOpen and bent by MouthForm
    part("mouth", MOUTH, 5.6, 0, MOUTH_Y, mouth, {
      bindings: [
        {
          parameter: StandardParameter.MouthForm,
          channel: "scaleX",
          from: -0.12,
          to: 0.12,
        },
      ],
      warps: [mouthOpenWarp, mouthFormWarp],
    }),
    part(
      "tongue",
      TONGUE,
      5.7,
      0,
      MOUTH_Y - 26,
      ellipse(0, MOUTH_Y - 28, 16, 12, 0, MOUTH_Y - 26),
      { masks: ["mouth"] },
    ),

    ...sideLock("R"),
    ...sideLock("L"),

    // scalp / crown (in front of the upper face)
    part(
      "topHair",
      HAIR,
      10,
      0,
      300,
      fill(
        spline(
          [
            [-238, 150],
            [-258, 262],
            [-212, 366],
            [-112, 420],
            [0, 432],
            [112, 420],
            [212, 366],
            [258, 262],
            [238, 150],
            [180, 250],
            [0, 290],
            [-180, 250],
          ],
          true,
        ),
        0,
        300,
      ),
    ),
    // a single upright strand on the crown, swaying with the locks
    part(
      "ahoge",
      HAIR,
      10.2,
      14,
      420,
      stroke(
        [
          [14, 420],
          [30, 458],
          [66, 476],
          [98, 464],
        ],
        [16, 11, 6, 0],
        14,
        420,
      ),
      {
        bindings: [
          {
            parameter: StandardParameter.HairSwayX,
            channel: "rotate",
            from: -12,
            to: 12,
          },
        ],
      },
    ),

    // front bangs — pointed strands over the forehead
    part("bangFront", HAIR, 11, 0, 200, fill(bangOutline, 0, 200)),
    // dark partings running up from each notch between strands
    part(
      "bangStrands",
      HAIR_DARK,
      11.5,
      0,
      200,
      merge(
        ...notches.map(([x, y]) =>
          stroke(
            [
              [x, y - 4],
              [x - 4, y + 50],
              [x - 12, y + 120],
            ],
            [8, 4, 0],
            0,
            200,
            3,
          ),
        ),
      ),
    ),
    part("hairShine", HAIR_SHINE, 11.6, 0, 340, fill(shineOutline(), 0, 340)),
    part(
      "bangHighlight",
      HAIR_LIGHT,
      11.55,
      0,
      260,
      merge(
        ...[-150, -66, 24, 112, 176].map((x) =>
          stroke(
            [
              [x, 318],
              [x + 3, 280],
              [x + 8, 236],
            ],
            [0, 8, 0],
            0,
            260,
            3,
          ),
        ),
      ),
    ),
  ],
  // Secondary motion: a spring lags ParamAngleX onto ParamHairSwayX so the side
  // locks sway behind the head turn (constants are SECONDS-based, underdamped).
  physics: [
    {
      id: "hairSway",
      input: { parameter: StandardParameter.AngleX, weight: 1 },
      output: { parameter: StandardParameter.HairSwayX, scale: -10 },
      mass: 1,
      stiffness: 80,
      damping: 10,
    },
  ],
};
