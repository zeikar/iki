import type { IkiGrid2DWarp, IkiPart } from "./types";

/**
 * Every two-parameter warp of a part, `warp2d` first and then `warps2d`: the
 * one accessor the engine and the tools read them through.
 */
export function partWarps2d(
  part: Pick<IkiPart, "warp2d" | "warps2d">,
): readonly IkiGrid2DWarp[] {
  return [...(part.warp2d ? [part.warp2d] : []), ...(part.warps2d ?? [])];
}
