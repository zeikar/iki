import type { ClosedMouth, RigPlan } from "@ikijs/editor";

import pinUrl from "../../../corpus/stella/custom/star.png?url";
import violaMouth from "../../../corpus/viola/closed-mouth.json";
import violaPlan from "../../../corpus/viola/rig-plan.json";

// What the editor opens on: Viola's role layers from the regression corpus,
// rigged as the page loads. Opening her finished .iki would show the same, but
// the editor could not repack its atlas: an image given to one part would
// untexture all the others.
const DEFAULT_URLS = import.meta.glob<string>(
  "../../../corpus/viola/layers/*.png",
  { query: "?url", import: "default", eager: true },
);

/** Rig options a layer set may bring along. */
export interface LayerSetRig {
  rigPlan: RigPlan;
  closedMouth: ClosedMouth;
}

/** The ones the corpus rigs the default layers with. */
export const DEFAULT_RIG: LayerSetRig = {
  rigPlan: violaPlan,
  // JSON types a point as number[]; the auto-rig checks each one.
  closedMouth: violaMouth as ClosedMouth,
};

// The sample layer set: Stella's role layers from the regression corpus, so the
// auto-rig can be tried without art of one's own. Globbed as URLs, so the
// PNGs ship as build assets and are fetched only when asked for.
const SAMPLE_URLS = import.meta.glob<string>(
  "../../../corpus/stella/layers/*.png",
  { query: "?url", import: "default", eager: true },
);

// Her star pin is a custom part in the corpus. The editor imports role layers
// only, so here it goes back onto the bangs it is pinned to.
const PINNED_LAYER = "hair_front.png";

const fileName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

/** The two sets' layer file names (`face.png`, `eye_L.png`, …). */
export const DEFAULT_LAYER_NAMES: readonly string[] =
  Object.keys(DEFAULT_URLS).map(fileName);
export const SAMPLE_LAYER_NAMES: readonly string[] =
  Object.keys(SAMPLE_URLS).map(fileName);

type Load = (name: string, url: string) => Promise<Blob>;

/** Fetches layers by name. The editor opens only once a set settles, so a
 *  stalled fetch must fail. */
function layerLoader(timeoutMs: number): Load {
  const signal = AbortSignal.timeout(timeoutMs);
  return async (name, url) => {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`layers: ${name} answered ${response.status}`);
    }
    return response.blob();
  };
}

/** The default layers as the `File`s a file picker would hand over. */
export function fetchDefaultLayers(): Promise<File[]> {
  // Shorter than the sample's: it holds back a visitor who came with layers of
  // their own, and the set is a fifth of the size.
  const load = layerLoader(10_000);
  return Promise.all(
    Object.entries(DEFAULT_URLS).map(async ([path, url]) => {
      const name = fileName(path);
      return new File([await load(name, url)], name, { type: "image/png" });
    }),
  );
}

/** The sample layers as the `File`s a file picker would hand over. */
export function fetchSampleLayers(): Promise<File[]> {
  const load = layerLoader(30_000);
  return Promise.all(
    Object.entries(SAMPLE_URLS).map(async ([path, url]) => {
      const name = fileName(path);
      const layer = load(name, url);
      const png =
        name === PINNED_LAYER
          ? await drawOver(
              ...(await Promise.all([layer, load("star.png", pinUrl)])),
            )
          : await layer;
      return new File([png], name, { type: "image/png" });
    }),
  );
}

/** `top` drawn over `base`, both the size of the canvas, as one PNG. */
async function drawOver(base: Blob, top: Blob): Promise<Blob> {
  const [under, over] = await Promise.all([
    createImageBitmap(base),
    createImageBitmap(top),
  ]);
  const canvas = new OffscreenCanvas(under.width, under.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("sample layers: no 2D canvas");
  ctx.drawImage(under, 0, 0);
  ctx.drawImage(over, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

/** True when the page was opened as `?sample`, the link that shows the
 *  auto-rig at work: it opens on the sample instead of the default, and idles. */
export function sampleRequested(): boolean {
  return new URLSearchParams(window.location.search).has("sample");
}
