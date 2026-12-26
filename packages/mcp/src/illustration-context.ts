/**
 * What the stages of an in-place cut share: the context they cut from, a
 * layer in memory, a check, and the fills every stage builds layers with.
 */

import {
  and,
  andNot,
  dilate,
  erode,
  or,
  polygonMask,
  pushPull,
  type CanvasPicture,
  type CanvasSize,
  type Illustration,
  type Mask,
  type Point,
} from "./illustration";
import {
  HAIR,
  SKIN,
  type ColourClassifier,
  type SampleReads,
} from "./illustration-colour";
import type { IllustrationLabels } from "./illustration-labels";
import type { IllustrationLandmarks } from "./illustration-landmarks";

/** A channel off by more than this many levels counts as off: past the
 *  rounding of a soft edge, short of a visible change. */
export const STACK_LEVELS = 24;

/** One number an agent acts on. */
export interface CutCheck {
  id: string;
  /** `fail`: the cut is wrong and `passed` is false while it fails.
   *  `warn`: worth a look; `passed` ignores it. */
  level: "fail" | "warn";
  pass: boolean;
  /** Null when there is nothing to measure (no face on the eye row). */
  value: number | null;
  /** Null for a number reported without a limit. */
  limit: number | null;
  /** Which landmark to move, and which way, when the check fails. */
  hint: string;
  /** Measured apart from `value`: on `stack`, the share of the mouth box's
   *  own pixels off (the mouth is replaced later, so it does not count) and,
   *  with face-feature layers in use, the share of their zone off (generated
   *  strokes are not the picture's pixels). */
  apart?: { mouthBox: number; faceFeatures?: number };
  /** On `pockets`: the hair-rung pockets keyed as backdrop on their own, a
   *  point inside each. */
  keyed?: Point[];
}

/** A layer in memory: the paint's colour and its coverage per pixel. Its
 *  `rgb` is the picture's own, shared, until a fill writes to it. */
export interface LayerPaint {
  rgb: Float32Array;
  alpha: Float32Array;
}

/** Everything the cut works from, for the stages that build layers. */
export interface CutContext {
  pic: Illustration;
  source: CanvasPicture;
  lm: IllustrationLandmarks;
  classifier: ColourClassifier;
  reads: SampleReads;
  labels: IllustrationLabels;
  /** Pockets keyed as backdrop on their own, a point inside each. */
  keyed: Point[];
}

/** The head's shell: everything above the `shellLower` line, edge to edge. */
export function shellArea(
  size: CanvasSize,
  { shellLower }: Pick<IllustrationLandmarks, "shellLower">,
): Mask {
  const first = shellLower[0];
  const last = shellLower.at(-1)!;
  return polygonMask(size, [
    [0, 0],
    [size.width - 1, 0],
    [size.width - 1, last[1]],
    ...[...shellLower].reverse(),
    [0, first[1]],
  ]);
}

/** How far, in px, the skin under the front hair stops short of the line that
 *  parts it from the hair beyond. */
const SEAM_GAP = 2;

/** The front hair's edge where hair goes on past it: in the back hair, in a
 *  custom part, or in a strip of hair the face layer holds (`holes`, the
 *  features lifted off the face, are no hair: a brow is often its colour). No
 *  skin goes under it: skin ending on that same line shows through as dots,
 *  both edges being half covered once drawn off the pixel grid. Inside the
 *  shell only, where the back hair is filled behind it. A side lock is left
 *  out: the skin under it is meant to show when it swings, so where it meets
 *  the front hair side by side the line can still show. */
export function hairSeam(
  { pic, lm, labels }: Pick<CutContext, "pic" | "lm" | "labels">,
  holes: Mask,
  owned: Pick<IllustrationLabels, "face" | "hairFront" | "hairBack"> & {
    parts: readonly { mask: Mask }[];
  } = labels,
): Mask {
  // A strand's soft edge on the skin reads as hair too, and the skin runs on
  // under that one: hair right beside skin that shows is left out.
  const shows = owned.face.map((v, i) =>
    v && labels.classes[i] === SKIN ? 1 : 0,
  );
  const strip = owned.face.map((v, i) =>
    v && !holes[i] && labels.classes[i] === HAIR ? 1 : 0,
  );
  const inFace = andNot(strip, dilate(pic, shows, SEAM_GAP + 1));
  const hair = owned.parts.reduce(
    (all, p) => or(all, p.mask),
    or(owned.hairBack, inFace),
  );
  const beyond = dilate(pic, hair, SEAM_GAP);
  return and(and(owned.hairFront, beyond), shellArea(pic, lm));
}

/** Every side lock's hair, or null with no `sideHair` polygon. */
export function sideLocks(labels: IllustrationLabels): Mask | null {
  const { L, R } = labels.hairSide;
  return L && R ? or(L, R) : (L ?? R ?? null);
}

/** A fill's sources stay this far inside their paint: a pixel beside a line
 *  is half line, and its colour would streak the fill. */
export const SOURCE_INSET = 2;

/** Skin a fill may read from: the face's flood, skin by colour, solid, off
 *  `holes` (the features, once they leave the face) and inset from lines. */
export function skinSources(ctx: CutContext, holes: Mask | null): Mask {
  const { labels } = ctx;
  const k = labels.skin.map((v, i) =>
    v && labels.solid[i] && labels.classes[i] === SKIN && !holes?.[i] ? 1 : 0,
  );
  return erode(ctx.pic, k, SOURCE_INSET);
}

/** Hair a fill may read from inside `mask`: hair by colour (no ink), solid,
 *  inset from lines. */
export function hairSources(ctx: CutContext, mask: Mask): Mask {
  const { labels } = ctx;
  const k = mask.map((v, i) =>
    v && labels.solid[i] && labels.classes[i] === HAIR ? 1 : 0,
  );
  return erode(ctx.pic, k, SOURCE_INSET);
}

/** The picture's colours with every pixel off `sources` filled from them. */
export function fillFrom(pic: Illustration, sources: Mask): Float32Array {
  return pushPull(pic, pic.rgb, sources);
}

/** A layer of the picture's own paint over `mask`. */
export function paintOf(pic: Illustration, mask: Mask): LayerPaint {
  const alpha = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i]) alpha[i] = pic.alpha[i];
  return { rgb: pic.rgb, alpha };
}
