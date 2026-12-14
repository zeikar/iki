import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { SHEET_LABEL_BAND, SHEET_MARGIN, SHEET_MAX_SIDE } from "../src/sweep";
import { composeSheet, sheetGrid } from "../src/sheet";

// Temp dirs live UNDER cwd (node_modules is gitignored), as the other tests do.
const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-sheet-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

const M = SHEET_MARGIN;
const B = SHEET_LABEL_BAND;

describe("sheetGrid", () => {
  it("picks the columns that make the cells largest", () => {
    // Four 720 px squares: 2 by 2 fits at full size; one row or one column does not.
    const g = sheetGrid(4, { w: 720, h: 720 });
    expect(g.cols).toBe(2);
    expect(g.rows).toBe(2);
    expect(g.cell).toEqual({ w: 720, h: 720 });
  });

  it("never draws a cell larger than its source", () => {
    const g = sheetGrid(2, { w: 100, h: 100 });
    expect(g.cell).toEqual({ w: 100, h: 100 });
  });

  it("honours a fixed column count and scales it to the cap", () => {
    // Eight 560 px cells, four a row: 4 * 560 + 2 * M is over 2000.
    const g = sheetGrid(8, { w: 560, h: 560 }, { cols: 4 });
    expect(g.cols).toBe(4);
    expect(g.rows).toBe(2);
    expect(g.cell.w).toBe(Math.floor((SHEET_MAX_SIDE - 2 * M) / 4));
    expect(g.width).toBeLessThanOrEqual(SHEET_MAX_SIDE);
    expect(g.height).toBeLessThanOrEqual(SHEET_MAX_SIDE);
  });

  it("keeps two crops one row at their rendered width", () => {
    const g = sheetGrid(2, { w: 720, h: 720 }, { cols: 2 });
    expect(g.cols).toBe(2);
    expect(g.rows).toBe(1);
    expect(g.cell.w).toBe(720);
    expect(g.width).toBe(2 * 720 + 2 * M);
  });

  it("scales three crops down to the 2000 px width", () => {
    const g = sheetGrid(3, { w: 720, h: 720 }, { cols: 3 });
    expect(g.rows).toBe(1);
    expect(g.cell.w).toBe(Math.floor((SHEET_MAX_SIDE - 2 * M) / 3));
    expect(g.cell.h).toBe(g.cell.w);
    expect(g.width).toBeLessThanOrEqual(SHEET_MAX_SIDE);
  });

  it("scales two tall crops until the row and its label band fit the height", () => {
    const g = sheetGrid(2, { w: 720, h: 2160 }, { cols: 2 });
    expect(g.rows).toBe(1);
    expect(g.height).toBeLessThanOrEqual(SHEET_MAX_SIDE);
    expect(g.height).toBeGreaterThan(SHEET_MAX_SIDE - 4);
    expect(g.cell.h).toBe(SHEET_MAX_SIDE - 2 * M - B);
    expect(g.cell.w).toBeLessThan(720);
    // The shape is kept.
    expect(g.cell.h / g.cell.w).toBeCloseTo(3, 1);
  });
});

describe("composeSheet", () => {
  async function solid(
    dir: string,
    name: string,
    rgb: [number, number, number],
    w = 60,
    h = 40,
  ): Promise<string> {
    const file = path.join(dir, name);
    await sharp({
      create: {
        width: w,
        height: h,
        channels: 3,
        background: { r: rgb[0], g: rgb[1], b: rgb[2] },
      },
    })
      .png()
      .toFile(file);
    return file;
  }

  it("lays the cells out with their colours, labels and the sweep sheet's ground", async () => {
    const dir = tmpDir();
    const colours: [number, number, number][] = [
      [200, 30, 30],
      [30, 200, 30],
      [30, 30, 200],
    ];
    const cells = await Promise.all(
      colours.map(async (c, i) => ({
        path: await solid(dir, `c${i}.png`, c),
        label: `v${i}`,
      })),
    );
    const png = await composeSheet(cells, { cols: 2 });

    const grid = sheetGrid(3, { w: 60, h: 40 }, { cols: 2 });
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(grid.width);
    expect(meta.height).toBe(grid.height);

    const raw = await sharp(png).removeAlpha().raw().toBuffer();
    const at = (x: number, y: number) => {
      const i = (y * grid.width + x) * 3;
      return [raw[i], raw[i + 1], raw[i + 2]];
    };
    expect(at(1, 1)).toEqual([127, 127, 127]);

    cells.forEach((_, i) => {
      const x0 = M + (i % 2) * grid.cell.w;
      const y0 = M + Math.floor(i / 2) * (grid.cell.h + B);
      expect(
        at(x0 + Math.floor(grid.cell.w / 2), y0 + Math.floor(grid.cell.h / 2)),
      ).toEqual(colours[i]);
      let painted = 0;
      for (let y = y0 + grid.cell.h; y < y0 + grid.cell.h + B; y++) {
        for (let x = x0; x < x0 + grid.cell.w; x++) {
          if (at(x, y)[0] !== 127) painted++;
        }
      }
      expect(painted).toBeGreaterThan(10);
    });
  });
});
