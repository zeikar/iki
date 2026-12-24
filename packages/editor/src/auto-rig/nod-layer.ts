/**
 * What a projected nod (`nod.angle`) lays over a rig whose keyforms are done:
 * the tip of a head turned and looking down at once, which no sum of a turn and
 * a nod has, and the ease that starts the way down at the pace of the way up.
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
import type { Region } from "./face-mesh";
import { blendStops } from "./grid";
import { meshPoints, mirrorSplit, roundTo, type Box } from "./layout";
import type { HeadNod } from "./projection";
import type { CustomPart } from "./types";

/** The stops of what a projected nod adds between and at the corners. The tip
 *  grows faster than the turn and the nod: over their own stops, a face passing
 *  the middle drops and rises in a V. */
const NOD_X = [-30, -15, 0, 15, 30];
const NOD_Y = [-30, -20, -10, 0, 30];

/** What a part or a grid takes at an AngleY besides its own nod, per offset. */
type Ease = (ay: number) => number[];

/** What starts the way down at the pace of the way up, over a straight one:
 *  `down` and `up` are where the nod's two ends take each point. The head goes
 *  further down than up, and would change speed at once as it passes the
 *  level. */
function easeDown(down: number[], up: number[]): Ease {
  return (ay) => {
    const s = Math.max(0, -ay / 30);
    return down.map((d, k) => (d + up[k]) * (s * s - s));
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

/** What eases a mesh part's nod. A bake that writes one way only, or a stop on
 *  the way down, stays as written. */
function partEase(part: IkiPart): Ease {
  const warps = (part.warps ?? []).filter(({ parameter, keyforms }) => {
    const [first, second, third] = keyforms.map((k) => k.value);
    return parameter === P.AngleY && first === -30 && second === 0 && third > 0;
  });
  return easeDown(ownAt(part, warps, -30), ownAt(part, warps, 30));
}

/** What eases the features' nod in their grid. It is the same at every turn. */
function gridEase({ warp2d }: IkiWarpDeformer): Ease {
  const { valuesX, valuesY, keyforms2d } = warp2d!;
  const at = (ay: number) => [
    ...keyforms2d[valuesY.indexOf(ay) * valuesX.length + valuesX.indexOf(0)]
      .offsets,
  ];
  return easeDown(at(-30), at(30));
}

/** `HeadNod.tip` on a mesh part, each vertex taking `share` of it, and its nod
 *  eased. A rigid part takes the tip whole, as the point `tie` that holds it
 *  does. */
function tipped(
  part: IkiPart,
  tip: (x0: number, x: number, ax: number, ay: number) => number,
  share: (x: number, y: number, i: number) => number,
  ease: Ease,
  tie?: [number, number],
): IkiGrid2DWarp {
  const { mesh, width, height, transform } = part;
  const turn = (part.warps ?? []).filter((w) => w.parameter === P.AngleX);
  const across = NOD_X.map((ax) => ownAt(part, turn, ax));
  return {
    parameter: P.AngleX,
    parameterY: P.AngleY,
    valuesX: [...NOD_X],
    valuesY: [...NOD_Y],
    keyforms2d: NOD_Y.flatMap((ay) => {
      const eased = ease(ay);
      return NOD_X.map((ax, c) => ({
        offsets: mesh!.vertices.map((v, k, at) => {
          if (k % 2 === 0) return roundTo(eased[k], 1e-4);
          const [x, y] = tie ?? [
            at[k - 1] * width + transform.x,
            v * height + transform.y,
          ];
          // A rigid part turns as one: its first vertex tells how far.
          const landed = x + across[c][tie === undefined ? k - 1 : 0] * width;
          const tips = tip(x, landed, ax, ay) * share(landed, y, (k - 1) / 2);
          return roundTo(eased[k] + tips / height, 1e-4);
        }),
      }));
    }),
  };
}

/** A features' grid with the tip and the eased nod added, as `tipped` gives them
 *  to the skin under them. */
function tippedGrid(
  { grid: { points }, warp2d }: IkiWarpDeformer,
  tip: (x0: number, x: number, ax: number, ay: number) => number,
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
        const offsets = own.map((v, k) => {
          const x = points[k - 1];
          const tips = k % 2 === 0 ? 0 : tip(x, x + own[k - 1], ax, ay);
          return roundTo(v + eased[k] + tips, 0.1);
        });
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
  if (role === "face" || role.includes("_cover_")) return nod.tipSkin;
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
        nod.tip,
        shareOf(id, entry, tie),
        partEases.get(id) ?? partEase(part),
        entry?.rigid ? tie : undefined,
      );
    }
    for (const [d, ease] of grids) d.warp2d = tippedGrid(d, nod.tip, ease);
  };
}
