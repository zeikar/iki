import type { IkiView } from "@ikijs/engine";
import type { IkiModel } from "@ikijs/format";

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Where the eyes are in the framed view, as fractions of the canvas from its
 *  top left: midway between the auto-rig's irises, else a guess for a bust. */
export function faceIn(
  model: IkiModel,
  view: IkiView,
): { x: number; y: number } {
  const irises = model.parts.filter((p) => /^iris_[LR]$/.test(p.id));
  if (irises.length !== 2) return { x: 0.5, y: 0.4 };
  const mid = (axis: "x" | "y") =>
    (irises[0].transform[axis] + irises[1].transform[axis]) / 2;
  return {
    x: 0.5 + (mid("x") - view.x) / view.width,
    y: 0.5 - (mid("y") - view.y) / view.height,
  };
}

/** The gaze target (`EyeballX/Y` units, +y up) that looks at a point on the
 *  page: from the face, full at half the stage away. */
export function gazeAt(
  point: { x: number; y: number },
  face: { x: number; y: number },
  canvas: DOMRect,
  stage: DOMRect,
): { x: number; y: number } {
  return {
    x: clamp(
      (point.x - canvas.left - canvas.width * face.x) / (stage.width / 2),
    ),
    y: clamp(
      (canvas.top + canvas.height * face.y - point.y) / (stage.height / 2),
    ),
  };
}
