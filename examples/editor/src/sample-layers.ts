import pinUrl from "../../../corpus/stella/custom/star.png?url";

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

/** The sample's layer file names (`face.png`, `eye_L.png`, …). */
export const SAMPLE_LAYER_NAMES: readonly string[] =
  Object.keys(SAMPLE_URLS).map(fileName);

/** The sample layers as the `File`s a file picker would hand over. */
export async function fetchSampleLayers(): Promise<File[]> {
  // The editor opens only once these settle, so a stalled one must fail.
  const signal = AbortSignal.timeout(30_000);
  const load = async (name: string, url: string): Promise<Blob> => {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`sample layers: ${name} answered ${response.status}`);
    }
    return response.blob();
  };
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
 *  auto-rig at work: the sample is imported before the editor opens, and idles. */
export function sampleRequested(): boolean {
  return new URLSearchParams(window.location.search).has("sample");
}
