/**
 * The `eyeSets` generator input: eyes drawn for an expression, shown instead
 * of the normal eyes while it plays. Every entry is checked before anything is
 * rigged, so a refusal rigs nothing; each message starts at the path of the
 * field (`eyeSets[i].eyes.L`).
 */

import type { IkiBinding, IkiPart } from "@ikijs/format";
import { eyeSetParameter, isEyeSetExpressionId } from "../animations";
import { checkLayer } from "./custom-parts";
import {
  bh,
  boxOfPixels,
  bw,
  cellsFor,
  cx,
  cy,
  gridMesh,
  type Box,
  type Cells,
} from "./layout";
import { checkedKeys } from "./solve";
import { EyeSetError, type EyeSet, type LayerInput } from "./types";

const KEYS = ["expression", "eyes", "covers"];
const SIDES = ["L", "R"] as const;
type Side = (typeof SIDES)[number];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The ids a set's parts take: a part id no role yields, so `roleOfPart`
 *  never reads one as a role. */
export const eyePartId = (expression: string, side: Side): string =>
  `eyes_${expression}_${side}`;
export const coverPartId = (expression: string, side: Side): string =>
  `eyes_${expression}_cover_${side}`;

export function checkEyeSets(
  eyeSets: unknown,
  byRole: ReadonlyMap<string, LayerInput>,
  canvas: { width: number; height: number },
  customIds: ReadonlySet<string>,
): EyeSet[] {
  if (!Array.isArray(eyeSets)) {
    throw new EyeSetError(
      `eyeSets must be an array, got ${eyeSets === null ? "null" : typeof eyeSets}`,
    );
  }
  const seen = new Set<string>();
  const derived = new Set<string>();
  const emitted = new Set<string>();
  eyeSets.forEach((entry: unknown, i) => {
    const at = `eyeSets[${i}]`;
    if (!isObject(entry)) {
      throw new EyeSetError(`${at} must be a plain object`);
    }
    checkedKeys(at, entry, KEYS, EyeSetError);
    const { expression, eyes, covers } = entry;

    if (!isEyeSetExpressionId(expression)) {
      throw new EyeSetError(
        `${at}.expression must be a plain identifier (letters, digits, underscore; not starting with a digit) naming an expression of the model, got ${JSON.stringify(expression)}`,
      );
    }
    if (seen.has(expression)) {
      throw new EyeSetError(
        `${at}.expression "${expression}" repeats an earlier entry's`,
      );
    }
    const parameter = eyeSetParameter(expression);
    if (derived.has(parameter)) {
      throw new EyeSetError(
        `${at}.expression "${expression}" derives parameter "${parameter}", which an earlier entry's expression already derives`,
      );
    }
    seen.add(expression);
    derived.add(parameter);
    // The ids it will emit: the covers only with `covers`.
    for (const side of SIDES) {
      for (const id of [
        eyePartId(expression, side),
        ...(covers !== undefined ? [coverPartId(expression, side)] : []),
      ]) {
        if (customIds.has(id)) {
          throw new EyeSetError(
            `${at}.expression "${expression}" yields part "${id}", which a custom part already uses`,
          );
        }
        if (emitted.has(id)) {
          throw new EyeSetError(
            `${at}.expression "${expression}" yields part "${id}", which an earlier entry already yields`,
          );
        }
        emitted.add(id);
      }
    }

    if (!isObject(eyes)) {
      throw new EyeSetError(`${at}.eyes must be a plain object`);
    }
    checkedKeys(`${at}.eyes`, eyes, SIDES, EyeSetError);
    for (const side of SIDES) {
      const box = checkLayer(
        `${at}.eyes.${side}`,
        eyes[side],
        canvas,
        EyeSetError,
      );
      const own = byRole.get(`eye_${side}`)!.bbox;
      if (
        box.x >= own.x + own.w ||
        box.x + box.w <= own.x ||
        box.y >= own.y + own.h ||
        box.y + box.h <= own.y
      ) {
        throw new EyeSetError(
          `${at}.eyes.${side}.bbox ${JSON.stringify(box)} does not overlap the eye_${side} layer's box ${JSON.stringify(own)}: are the two sides swapped?`,
        );
      }
    }

    if (covers !== undefined) {
      if (!isObject(covers)) {
        throw new EyeSetError(`${at}.covers must be a plain object`);
      }
      checkedKeys(`${at}.covers`, covers, SIDES, EyeSetError);
      const missing = SIDES.find((side) => covers[side] === undefined);
      if (missing !== undefined) {
        throw new EyeSetError(
          `${at}.covers.${missing} is missing: covers are both sides or neither`,
        );
      }
      for (const side of SIDES) {
        checkLayer(`${at}.covers.${side}`, covers[side], canvas, EyeSetError);
      }
    }
  });
  return eyeSets as EyeSet[];
}

/** A set part's bare shell on `layer`'s box, placed as a role's is. `order` is
 *  left for the caller, who places it among the role parts. */
function shell(
  id: string,
  layer: EyeSet["eyes"][Side],
  canvas: { width: number; height: number },
  cells: Cells,
): IkiPart {
  const b: Box = boxOfPixels(layer.bbox, canvas.width, canvas.height);
  return {
    id,
    color: [1, 1, 1, 1],
    width: bw(b),
    height: bh(b),
    transform: { x: cx(b), y: cy(b) },
    order: 0,
    mesh: gridMesh(
      cellsFor(bw(b), cells.px, cells.min, cells.max),
      cellsFor(bh(b), cells.px, cells.min, cells.max),
    ),
  };
}

const fade = (parameter: string, from: number, to: number): IkiBinding => ({
  parameter,
  channel: "opacity",
  from,
  to,
});

/** A set's parts. The eyes mesh as an eye-family part does and carry no warp
 *  or gaze of their own (the caller hangs them on the eye lattices); two
 *  opacity bindings (they multiply) take them 0 to 1 with the set's
 *  parameter. A cover is one binding, hung by the caller as a blush is. */
export function buildEyeSetParts(
  set: EyeSet,
  canvas: { width: number; height: number },
  cells: Cells,
): { eyes: Record<Side, IkiPart>; covers: Record<Side, IkiPart> | undefined } {
  const parameter = eyeSetParameter(set.expression);
  const eye = (side: Side) => ({
    ...shell(eyePartId(set.expression, side), set.eyes[side], canvas, cells),
    bindings: [fade(parameter, 0, 1), fade(parameter, 0, 1)],
  });
  const cover = (side: Side) => ({
    ...shell(
      coverPartId(set.expression, side),
      set.covers![side],
      canvas,
      cells,
    ),
    bindings: [fade(parameter, 0, 1)],
  });
  return {
    eyes: { L: eye("L"), R: eye("R") },
    covers:
      set.covers === undefined ? undefined : { L: cover("L"), R: cover("R") },
  };
}

/** What a normal eye part takes on for one set: faded out by its parameter,
 *  twice, as the mouth pair's are, so the old eye is gone before the new one
 *  is half there. The white (`eye_L`, `eye_R`) is hidden once: it is the clip
 *  mask of the iris, pupil and highlight, and a mask under opacity 0.5 writes
 *  no coverage, so a mask hidden as fast as its clipped parts would cut them
 *  while the white is still half there, an empty pale eye. */
export const hideBindings = (
  expression: string,
  partId: string,
): IkiBinding[] =>
  Array.from({ length: partId === "eye_L" || partId === "eye_R" ? 1 : 2 }, () =>
    fade(eyeSetParameter(expression), 1, 0),
  );
