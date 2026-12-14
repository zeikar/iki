/**
 * A labelled contact sheet of rendered stills, on the sweep sheet's grey
 * ground and laid out as its cells are: a margin, then each cell with a label
 * band under it. Labels come from the bitmap font, so no host font is needed.
 */

import sharp from "sharp";
import { drawText, textSize } from "./illustration-grid";
import { SHEET_LABEL_BAND, SHEET_MARGIN, SHEET_MAX_SIDE } from "./sweep";

/** The sweep sheet's ground, `#7f7f7f`. */
const GROUND = 127;
const LABEL_COLOR: [number, number, number] = [255, 255, 255];

export interface SheetGrid {
  cols: number;
  rows: number;
  /** One cell's picture, px: never larger than its source. */
  cell: { w: number; h: number };
  /** The whole sheet, px. */
  width: number;
  height: number;
}

// Float noise would drop a whole px off a floored size.
const settle = (v: number) => Number(v.toFixed(6));

/**
 * The columns and cell size that make `count` cells of `source` px largest
 * inside `max` px a side, each cell with its label band; or, with `cols` given,
 * that column count scaled to fit. A cell is only scaled down, never up. Among
 * equal cells the fewer rows win.
 */
export function sheetGrid(
  count: number,
  source: { w: number; h: number },
  opts: { cols?: number; max?: number } = {},
): SheetGrid {
  const max = opts.max ?? SHEET_MAX_SIDE;
  const m = SHEET_MARGIN;
  const options = opts.cols
    ? [opts.cols]
    : Array.from({ length: count }, (_, i) => i + 1);
  let best: { cols: number; rows: number; scale: number } | null = null;
  for (const cols of options) {
    const rows = Math.ceil(count / cols);
    const scale = Math.min(
      1,
      (max - 2 * m) / (cols * source.w),
      (max - 2 * m - rows * SHEET_LABEL_BAND) / (rows * source.h),
    );
    if (!best || scale > best.scale + 1e-9) best = { cols, rows, scale };
  }
  const { cols, rows, scale } = best!;
  const cell = {
    w: Math.max(1, Math.floor(settle(source.w * scale))),
    h: Math.max(1, Math.floor(settle(source.h * scale))),
  };
  return {
    cols,
    rows,
    cell,
    width: 2 * m + cols * cell.w,
    height: 2 * m + rows * (cell.h + SHEET_LABEL_BAND),
  };
}

export interface SheetCell {
  path: string;
  label: string;
}

/**
 * One PNG of `cells` in reading order, laid out by `sheetGrid` from the first
 * cell's size (the cells of one sheet are rendered alike). A label too long
 * for its cell is cut so it never runs into the next.
 */
export async function composeSheet(
  cells: SheetCell[],
  opts: { cols?: number; max?: number } = {},
): Promise<Buffer> {
  const first = await sharp(cells[0].path).metadata();
  const grid = sheetGrid(
    cells.length,
    { w: first.width!, h: first.height! },
    opts,
  );
  const { width, height, cell } = grid;
  const origin = (i: number) => ({
    x: SHEET_MARGIN + (i % grid.cols) * cell.w,
    y: SHEET_MARGIN + Math.floor(i / grid.cols) * (cell.h + SHEET_LABEL_BAND),
  });

  const pictures = await Promise.all(
    cells.map(async (c, i) => ({
      input: await sharp(c.path)
        .flatten({ background: { r: GROUND, g: GROUND, b: GROUND } })
        .resize(cell.w, cell.h, { fit: "fill" })
        .png()
        .toBuffer(),
      left: origin(i).x,
      top: origin(i).y,
    })),
  );
  const rgb = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: GROUND, g: GROUND, b: GROUND },
    },
  })
    .composite(pictures)
    .removeAlpha()
    .raw()
    .toBuffer();

  const img = { width, height, rgb };
  // A label of n characters is `textSize("a").w + (n - 1) * advance` wide.
  const advance = textSize("ab").w - textSize("a").w;
  const fits = Math.floor((cell.w - textSize("a").w) / advance) + 1;
  cells.forEach((c, i) => {
    const label = c.label.slice(0, Math.max(0, fits));
    if (!label) return;
    const { x, y } = origin(i);
    const top =
      y + cell.h + Math.floor((SHEET_LABEL_BAND - textSize(label).h) / 2);
    drawText(img, x, top, label, LABEL_COLOR);
  });

  return sharp(rgb, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}
