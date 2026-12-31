/**
 * What a projected nod (`nod.angle`) lays over a rig whose keyforms are done:
 * the coupled motion of a turn and a nod, and the curve between their ends
 * that keeps the head moving smoothly through the level.
 * Each head part takes them in a `warp2d` of its own, the features in their
 * grids.
 */

import {
  StandardParameter as P,
  type IkiDeformer,
  type IkiGrid2DWarp,
  type IkiMesh,
  type IkiPart,
  type IkiWarp,
  type IkiWarpDeformer,
} from "@ikijs/format";
import { rigidFit } from "./bakes";
import type { Region } from "./face-mesh";
import { blendStops, PROJECTED_STEP } from "./grid";
import {
  boxOfPixels,
  meshPoints,
  mirrorSplit,
  roundTo,
  triangleAt,
  type Box,
} from "./layout";
import type { HeadNod } from "./projection";
import type { CustomPart } from "./types";

/** The stops of what a projected nod adds between and at the corners. The tip
 *  grows faster than the turn and the nod: over their own stops, a face passing
 *  the middle drops and rises in a V. */
const NOD_X = [-30, -15, 0, 15, 30];
const NOD_Y = [-30, -20, -10, 0, 10, 20, 30];

/** What a part or a grid takes at an AngleY besides its own nod, per offset. */
type Ease = (ay: number) => number[];

/** Correction from a straight blend on either side of zero to the same
 *  quadratic through both ends as `angleArc`. Applied to the unpatched
 *  offsets only, so an authored correction keeps its linear falloff. */
function nodEase(down: number[], up: number[]): Ease {
  return (ay) => {
    const t = Math.abs(ay) / 30;
    return down.map((d, k) => 0.5 * (d + up[k]) * (t * t - t));
  };
}

/** How far a mesh part's own warps take it at `v`, per offset. */
function ownAt({ mesh }: IkiPart, warps: IkiWarp[], v: number): number[] {
  const out = mesh!.vertices.map(() => 0);
  for (const { keyforms } of warps)
    blendStops(
      keyforms.map((k) => k.value),
      keyforms.map((k) => k.offsets),
      v,
    ).forEach((o, k) => (out[k] += o));
  return out;
}

/** An authored intermediate key or a one-way bake keeps its own curve. */
function paired({ keyforms }: IkiWarp): boolean {
  return (
    keyforms.length === 3 &&
    keyforms[0].value === -30 &&
    keyforms[1].value === 0 &&
    keyforms[2].value === 30
  );
}

function partEase(part: IkiPart): Ease {
  const warps = (part.warps ?? []).filter(
    (w) => w.parameter === P.AngleY && paired(w),
  );
  return nodEase(ownAt(part, warps, -30), ownAt(part, warps, 30));
}

/** A pin turns about its tie. The two axial bakes add displacements,
 *  which stretches a pin when both rotate it. Fit the combined motion
 *  to one rotation, keeping the tie exactly where the mesh put it. */
function rigidPin(
  part: IkiPart,
  box: Box,
  tie: [number, number],
  turn: IkiWarp[],
) {
  const { width, height, mesh } = part;
  const rest = meshPoints(mesh!, box);
  // The regular grid (also after a remesh) fills the pin's box.
  const weights = triangleAt(rest, mesh!.indices, ...tie)!;
  const at = (v: number[], j: number) =>
    weights.reduce((sum, [i, w]) => sum + w * v[2 * i + j], 0);
  const nod = (part.warps ?? []).filter((w) => w.parameter === P.AngleY);
  return {
    across: (x: number[]) => at(x, 0),
    restore(x: number[], ax: number, ay: number, eased: number[]) {
      // On a single axis restore the span only between paired ends.
      if (
        (!ax && (!nod.some(paired) || Math.abs(ay) === 30)) ||
        (!ay && (!turn.some(paired) || Math.abs(ax) === 30))
      )
        return eased;
      const y = ownAt(part, nod, ay);
      const delta = (k: number) => x[k] + y[k] + eased[k];
      const moved = rest.map(([px, py], i): [number, number] => [
        px + delta(2 * i) * width,
        py + delta(2 * i + 1) * height,
      ]);
      const fit = rigidFit(rest, moved);
      const correction = rest.flatMap((p, i) => {
        const [u, v] = fit(p);
        return [(u - moved[i][0]) / width, (v - moved[i][1]) / height];
      });
      const anchor = [at(correction, 0), at(correction, 1)];
      return eased.map((d, k) => d + correction[k] - anchor[k % 2]);
    },
  };
}

/** What eases the features' nod in their grid. It is the same at every turn. */
function gridEase({ warp2d }: IkiWarpDeformer): Ease {
  const { valuesX, valuesY, keyforms2d } = warp2d!;
  const at = (ay: number) => [
    ...keyforms2d[valuesY.indexOf(ay) * valuesX.length + valuesX.indexOf(0)]
      .offsets,
  ];
  return nodEase(at(-30), at(30));
}

/** `HeadNod.tip` on a mesh part, each vertex taking `share` of it, and its nod
 *  eased. A rigid part takes the tip whole, as the point `tie` that holds it
 *  does. */
function tipped(
  part: IkiPart,
  nod: HeadNod,
  share: (x: number, y: number, i: number) => number,
  ease: Ease,
  tie?: [number, number],
  rigid?: Box,
): IkiGrid2DWarp {
  const { mesh, width, height, transform } = part;
  const turn = (part.warps ?? []).filter((w) => w.parameter === P.AngleX);
  const pin = rigid && rigidPin(part, rigid, tie!, turn);
  const across = NOD_X.map((ax) => ownAt(part, turn, ax));
  return {
    parameter: P.AngleX,
    parameterY: P.AngleY,
    valuesX: [...NOD_X],
    valuesY: [...NOD_Y],
    keyforms2d: NOD_Y.flatMap((ay) => {
      const eased = ease(ay);
      return NOD_X.map((ax, c) => {
        const base = pin ? pin.restore(across[c], ax, ay, eased) : eased;
        const pinned = pin?.across(across[c]);
        const at = mesh!.vertices;
        const offsets = new Array<number>(at.length);
        for (let k = 0; k < at.length; k += 2) {
          const x = rigid ? tie![0] : at[k] * width + transform.x;
          const y = rigid ? tie![1] : at[k + 1] * height + transform.y;
          // A rigid pin takes the same extra displacement at every vertex.
          const dx = (pinned ?? across[c][k]) * width;
          const landed = x + dx;
          // Average the taper along the turn with more weight at its end,
          // where the tip is largest. A temple turning in keeps some hold.
          const weight = (share(x, y, k / 2) + 2 * share(landed, y, k / 2)) / 3;
          const tip = nod.tip(x, landed, y, ax, ay) * weight;
          // Use the tie's height throughout an attachment. Otherwise its
          // length adds a spurious sideways push on a diagonal.
          const row = tie?.[1] ?? y;
          const cross = nod.cross(row, dx, ax, ay) * share(landed, row, k / 2);
          offsets[k] = roundTo(base[k] + cross / width, 1e-4);
          offsets[k + 1] = roundTo(base[k + 1] + tip / height, 1e-4);
        }
        return { offsets };
      });
    }),
  };
}

/** A feature's grid with the tip and the eased nod added, as `tipped` gives them
 *  to the skin under them. */
function tippedGrid(
  { grid: { points }, warp2d }: IkiWarpDeformer,
  nod: HeadNod,
  ease: Ease,
): IkiGrid2DWarp {
  const { valuesX, valuesY, keyforms2d } = warp2d!;
  return {
    ...warp2d!,
    valuesY: [...NOD_Y],
    keyforms2d: NOD_Y.flatMap((ay) => {
      const eased = ease(ay);
      return valuesX.map((ax, c) => {
        const own = blendStops(
          valuesY,
          valuesY.map((_, r) => keyforms2d[r * valuesX.length + c].offsets),
          ay,
        );
        const offsets = new Array<number>(own.length);
        for (let k = 0; k < own.length; k += 2) {
          const x = points[k];
          const cross = nod.cross(points[k + 1], own[k], ax, ay);
          const tip = nod.tip(x, x + own[k], points[k + 1], ax, ay);
          offsets[k] = roundTo(own[k] + eased[k] + cross, PROJECTED_STEP);
          offsets[k + 1] = roundTo(
            own[k + 1] + eased[k + 1] + tip,
            PROJECTED_STEP,
          );
        }
        return { offsets };
      });
    }),
  };
}

/** How much of `HeadNod.tip` a layer of `role`, or a custom part tied to it,
 *  takes at a point. */
function tipShare(
  role: string,
  nod: HeadNod,
): (x: number, y: number) => number {
  if (role === "hair_back") return nod.tipBack;
  if (role.startsWith("hair_")) return nod.tipFront;
  if (role === "face" || role.startsWith("ear_") || role.includes("_cover_"))
    return nod.tipSkin;
  return () => 1;
}

/** The island of the plate seen at a model point: the last drawn there. */
function regionAt(
  mesh: IkiMesh,
  box: Box,
  regionOf: Region[],
  [x, y]: [number, number],
): Region | undefined {
  const at = meshPoints(mesh, box);
  let region: Region | undefined;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const corners = mesh.indices.slice(t, t + 3);
    const sides = corners.map((k, n) => {
      const [ax, ay] = at[k];
      const [bx, by] = at[corners[(n + 1) % 3]];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    if (sides.every((s) => s >= 0) || sides.every((s) => s <= 0))
      region = regionOf[corners[0]];
  }
  return region;
}

/** What `nodLayer` reads off the finished rig. */
interface NodContext {
  canvas: { width: number; height: number };
  axisX: number;
  box: (role: string) => Box;
  /** The plate's island at each of its vertices. */
  regionOf: Region[];
  entries: readonly CustomPart[];
}

/** Reads what eases the nod off the rig's own motion, so it is called before
 *  the patches, which act as written. What it returns lays the tip and the ease
 *  on `parts` and `deformers`, last, off the turn the patches and the bakes
 *  left each part with. */
export function nodLayer(
  nod: HeadNod,
  parts: readonly IkiPart[],
  deformers: readonly IkiDeformer[],
): (rig: NodContext) => void {
  const onHead = (p: IkiPart) =>
    p.deformer === "headDeformer" && p.mesh !== undefined;
  const partEases = new Map(
    parts.filter(onHead).map((p) => [p.id, partEase(p)]),
  );
  const grids = deformers
    .filter(
      (d): d is IkiWarpDeformer =>
        d.kind === "warp" && d.parent === "headDeformer",
    )
    .map((d) => [d, gridEase(d)] as const);
  return ({ canvas, axisX, box, regionOf, entries }) => {
    const plate = parts.find((p) => p.id === "face")!.mesh!;
    const shareOf = (
      id: string,
      entry?: CustomPart,
      tie?: [number, number],
    ) => {
      if (id === "face")
        return (x: number, y: number, i: number) =>
          regionOf[i] === "neck" ? 0 : nod.tipSkin(x, y);
      // What is tied to the body, an arm or the neck stays with it.
      const off =
        entry !== undefined &&
        (/^(body|arm|forearm)/.test(entry.anchor) ||
          (entry.anchor === "face" &&
            regionAt(plate, box("face"), regionOf, tie!) === "neck"));
      return off ? () => 0 : tipShare(entry?.anchor ?? id, nod);
    };
    for (const part of parts.filter(onHead)) {
      const { id } = part;
      if (id === "hair_front" || id === "hair_back")
        mirrorSplit(part.mesh!, box(id), axisX);
      const entry = entries.find((e) => e.id === id);
      const tie: [number, number] | undefined = entry && [
        entry.tie[0] - canvas.width / 2,
        canvas.height / 2 - entry.tie[1],
      ];
      part.warp2d = tipped(
        part,
        nod,
        shareOf(id, entry, tie),
        partEases.get(id) ?? partEase(part),
        tie,
        entry?.rigid
          ? boxOfPixels(entry.layer.bbox, canvas.width, canvas.height)
          : undefined,
      );
    }
    for (const [d, ease] of grids) d.warp2d = tippedGrid(d, nod, ease);
  };
}
