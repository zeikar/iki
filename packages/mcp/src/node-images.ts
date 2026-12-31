/**
 * Node (sharp-backed) re-host of the browser-only pixel functions used by the
 * auto-rig import flow. Only the DECODE/ENCODE halves are re-hosted here — the
 * alpha-bbox scan itself is shared with the browser path via
 * @ikijs/editor, so the two cannot drift. Still a controlled duplicate of:
 *   - crop                         ← examples/editor/src/auto-rig-image.ts
 *   - atlas render + edge-extrude  ← examples/editor/src/atlas-image.ts
 * The pure parts (packAtlas / uvRectFor / generateIkiFromLayerSet / role parsing
 * / bbox→model math) are reused from @ikijs/editor, not reimplemented here.
 *
 * `sharp` is a heavy native dependency and MUST stay confined to @ikijs/mcp — it
 * may never reach @ikijs/editor, @ikijs/engine, or @ikijs/format.
 */

import sharp from "sharp";
import type { AtlasLayout } from "@ikijs/editor";
import { detectAlphaBbox as scanAlphaBbox } from "@ikijs/editor";
import {
  AutoRigInputError,
  MAX_CANVAS_DIM,
  MAX_INPUT_PIXELS,
  MAX_LAYER_DIM,
  MAX_TOTAL_PIXELS,
} from "./limits";

export interface DecodedPng {
  width: number;
  height: number;
  /** Straight-alpha RGBA bytes, stride-4 (parity with canvas getImageData). */
  rgba: Buffer;
  /** Whether the FILE carried an alpha channel, before `.ensureAlpha()` added
   *  one. A generated part without it is opaque on a white background and needs
   *  that white keyed out before it can layer (see ./compose). */
  hasAlpha: boolean;
}

/**
 * Decode a PNG file to straight-alpha RGBA bytes + dimensions.
 *
 * Decode is an input boundary: a missing/corrupt/unsupported file or a
 * limitInputPixels overflow surfaces as a path-qualified AutoRigInputError so
 * the tool returns { ok:false } rather than { isError:true }.
 *
 * `.ensureAlpha()` promotes RGB PNGs to RGBA so the alpha scan matches the
 * browser canvas getImageData path (which is always RGBA).
 */
export async function decodePng(filePath: string): Promise<DecodedPng> {
  try {
    const pipeline = sharp(filePath, { limitInputPixels: MAX_INPUT_PIXELS });
    const metadata = await pipeline.metadata();
    if (metadata.format !== "png") {
      throw new AutoRigInputError(
        `non-PNG image (${metadata.format ?? "unknown"}): ${filePath}`,
      );
    }
    const { data, info } = await pipeline
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      width: info.width,
      height: info.height,
      rgba: data,
      hasAlpha: metadata.hasAlpha ?? false,
    };
  } catch (e) {
    if (e instanceof AutoRigInputError) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    throw new AutoRigInputError(`failed to decode PNG ${filePath}: ${msg}`);
  }
}

/**
 * Decodes the PNG layers of one set in turn, refusing a layer over the
 * limits, a set over MAX_TOTAL_PIXELS, and a layer not on the set's canvas
 * (the first layer's size). A refusal names the layer by the caller's
 * `dim` and `size` labels, and the set's own limits after `prefix`. Holds
 * no decoded layer, so a caller may keep one at a time.
 */
export class LayerSetDecoder {
  canvas: { width: number; height: number } | undefined;
  private totalPixels = 0;

  constructor(private readonly prefix = "") {}

  async decode(
    file: string,
    label: { dim: string; size: string },
  ): Promise<DecodedPng> {
    const png = await decodePng(file);
    const { width, height } = png;
    if (width > MAX_LAYER_DIM || height > MAX_LAYER_DIM) {
      throw new AutoRigInputError(
        `${label.dim} dimension ${width}x${height} exceeds ${MAX_LAYER_DIM}`,
      );
    }
    this.totalPixels += width * height;
    if (this.totalPixels > MAX_TOTAL_PIXELS) {
      throw new AutoRigInputError(
        `${this.prefix}total decoded pixels exceed ${MAX_TOTAL_PIXELS}`,
      );
    }
    if (this.canvas === undefined) {
      if (width > MAX_CANVAS_DIM || height > MAX_CANVAS_DIM) {
        throw new AutoRigInputError(
          `${this.prefix}canvas ${width}x${height} exceeds ${MAX_CANVAS_DIM}`,
        );
      }
      this.canvas = { width, height };
    } else if (width !== this.canvas.width || height !== this.canvas.height) {
      throw new AutoRigInputError(
        `${label.size} size ${width}x${height} differs from canvas ${this.canvas.width}x${this.canvas.height}`,
      );
    }
    return png;
  }
}

/**
 * Node-side wrapper over the shared scan in @ikijs/editor: same bbox rule
 * as the browser path by construction, with this package's error type for an
 * empty layer.
 */
export function detectAlphaBbox(
  rgba: Buffer,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } {
  const bbox = scanAlphaBbox(rgba, width, height);
  if (bbox === null) {
    throw new AutoRigInputError("layer is empty after alpha threshold");
  }
  return bbox;
}

/**
 * Crop the already-decoded RGBA to bbox, returning a PNG buffer. One decode per
 * file: the crop is taken from the raw RGBA, not a re-read of the file. Parity
 * with cropBitmap in examples/editor/src/auto-rig-image.ts.
 */
export function cropToBuffer(
  rgba: Buffer,
  width: number,
  height: number,
  bbox: { x: number; y: number; w: number; h: number },
): Promise<Buffer> {
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .extract({ left: bbox.x, top: bbox.y, width: bbox.w, height: bbox.h })
    .png()
    .toBuffer();
}

/**
 * Draw `svg` over the image at `filePath` and return the composited PNG bytes.
 * The debug half of ./measure-turn: the measurement is only believable once the
 * boxes are seen sitting on the irises. The caller has already decoded the file
 * through {@link decodePng}, so a failure here is an encode/environment fault,
 * not caller input, and propagates as itself.
 */
export function encodeOverlayPng(
  filePath: string,
  svg: string,
): Promise<Buffer> {
  return sharp(filePath, { limitInputPixels: MAX_INPUT_PIXELS })
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toBuffer();
}

export interface AtlasCrop {
  id: string;
  buffer: Buffer;
  width: number;
  height: number;
}

/**
 * Composite packed crops onto a transparent page and return a base64 lossless
 * WebP data URI, a fifth or more smaller than a PNG of the same visible
 * pixels. Each crop's right + bottom edge pixels are extruded across the
 * padding gutter (replicating renderAtlas's right/bottom/corner drawImage
 * extrudes in examples/editor/src/atlas-image.ts) so LINEAR sampling at the
 * inset UV never reads a transparent neighbor texel. packAtlas reserves padding
 * on the RIGHT and BOTTOM only, so a one-sided `extend` matches its layout
 * exactly.
 *
 * Crops are looked up BY placement.id (packAtlas sorts placements by id).
 * ASSUMES a non-empty layout (the empty case is handled by the caller).
 *
 * `quantizeColors` palette-quantizes the page first (libimagequant, through
 * sharp's PNG writer). Flat-shaded character art keeps its look at 256 colours
 * while the pages usually drop to between a third and a half of their lossless
 * size (bob 1.08 MB to 0.50, volt 3.13 to 0.99), which is what makes a
 * generated model shippable on a page. Omitted = lossless. Soft alpha is where
 * it fails: a shaded nose's feather rims in borrowed palette entries, so the
 * auto-rig renders such roles (`LOSSLESS_PAGE_ROLES` in tools.ts) on a page of
 * their own without it. Splitting it off also changes how page 0 re-quantizes,
 * so the size effect is content-dependent.
 */
export async function renderAtlasToDataUri(
  crops: AtlasCrop[],
  layout: AtlasLayout,
  quantizeColors?: number,
): Promise<string> {
  const byId = new Map<string, AtlasCrop>();
  for (const crop of crops) byId.set(crop.id, crop);

  const pad = layout.padding;

  const composites = await Promise.all(
    layout.placements.map(async (placement) => {
      const crop = byId.get(placement.id);
      if (crop === undefined) {
        throw new AutoRigInputError(
          `no crop for atlas placement "${placement.id}"`,
        );
      }
      // Replicate the right + bottom (+ corner) edge pixels into the gutter.
      const input =
        pad > 0
          ? await sharp(crop.buffer)
              .extend({ right: pad, bottom: pad, extendWith: "copy" })
              .png()
              .toBuffer()
          : crop.buffer;
      return { input, left: placement.x, top: placement.y };
    }),
  );

  const page = sharp({
    create: {
      width: layout.pageWidth,
      height: layout.pageHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).composite(composites);
  const finished =
    quantizeColors === undefined
      ? page
      : sharp(
          await page
            .png({
              palette: true,
              colours: quantizeColors,
              dither: 0.5,
              effort: 10,
            })
            .toBuffer(),
        );
  const webp = await finished.webp({ lossless: true }).toBuffer();

  return `data:image/webp;base64,${webp.toString("base64")}`;
}
