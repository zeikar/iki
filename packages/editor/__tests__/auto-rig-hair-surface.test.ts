// The crown: the ellipse fitted to the front hair's outline, above the eyes.

import { describe, expect, it } from "vitest";
import { buildHeadFrame, fitCrown } from "../src/auto-rig/head";
import { boxOfLayer } from "../src/auto-rig/layout";
import type { LayerInput } from "../src/auto-rig/types";
import {
  CANVAS,
  CROWN_DOME,
  character,
  type CharacterOptions,
} from "./helpers/character";

function crownOf(opts: CharacterOptions, edit = (l: LayerInput) => l) {
  const layers = character(opts).layers.map(edit);
  const front = layers.find((l) => l.role === "hair_front")!;
  return fitCrown(buildHeadFrame(layers, {}), boxOfLayer(front));
}

describe("fitCrown", () => {
  it("fits the front hair's dome, its top cropped, within a pixel", () => {
    const crown = crownOf({ crownDome: true })!;
    expect(crown).toBeDefined();
    expect(
      Math.abs(crown.cy - (CANVAS.height / 2 - CROWN_DOME.row)),
    ).toBeLessThan(1);
    expect(Math.abs(crown.rx - CROWN_DOME.rx)).toBeLessThan(1);
    expect(Math.abs(crown.ry - CROWN_DOME.ry)).toBeLessThan(1);
  });

  it("finds none without the front hair's runs", () => {
    expect(
      crownOf({ crownDome: true }, (l) =>
        l.role === "hair_front" ? { ...l, rowRuns: undefined } : l,
      ),
    ).toBeUndefined();
  });

  it("finds none where the outline is not a dome", () => {
    // Bangs widening in a straight line from a flat top, and a cone: their
    // quadratics open upward.
    expect(crownOf({ fullBack: true })).toBeUndefined();
    expect(crownOf({ narrowCap: true })).toBeUndefined();
  });

  it("finds none with fewer than three rows", () => {
    // One width on every row: the widest row is the first.
    expect(crownOf({ shortFringeRuns: true })).toBeUndefined();
  });
});
