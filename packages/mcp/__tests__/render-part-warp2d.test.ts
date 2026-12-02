import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { IkiModel, IkiPart } from "@ikijs/format";
import { findBrowser } from "../src/render-browser";
import { renderPoses } from "../src/render-poses";

// The page bundle inlines the engine: run `pnpm build` after an engine edit,
// or these render the old engine and prove nothing.

type Rgb = [number, number, number];
const RED: Rgb = [255, 0, 0];
const BLUE: Rgb = [0, 0, 255];

const SIZE = 560;

const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-render-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

const solid = ([r, g, b]: Rgb): IkiPart["color"] => [
  r / 255,
  g / 255,
  b / 255,
  1,
];

const backdrop = (): IkiPart => ({
  id: "backdrop",
  color: solid(BLUE),
  width: SIZE,
  height: SIZE,
  transform: { x: 0, y: 0 },
  order: 0,
});

// A 100 px red mesh quad at the origin. Its vertex 2 is the top right, and the
// corner key (a = 1, b = 1) moves it a whole part width right: 100 px.
const MOVE = 1;
const ZERO = new Array<number>(8).fill(0);
const warp2d: NonNullable<IkiPart["warp2d"]> = {
  parameter: "a",
  parameterY: "b",
  valuesX: [0, 1],
  valuesY: [0, 1],
  keyforms2d: [
    { offsets: ZERO },
    { offsets: ZERO },
    { offsets: ZERO },
    { offsets: [0, 0, 0, 0, MOVE, 0, 0, 0] },
  ],
};

const redQuad = (extra: Partial<IkiPart>): IkiPart => ({
  id: "red",
  color: solid(RED),
  width: 100,
  height: 100,
  transform: { x: 0, y: 0 },
  order: 1,
  mesh: {
    vertices: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5],
    uvs: [0, 1, 1, 1, 1, 0, 0, 0],
    indices: [0, 1, 2, 0, 2, 3],
  },
  warp2d,
  ...extra,
});

async function render(
  part: IkiPart,
  values: Record<string, number>,
  extra: Partial<IkiModel> = {},
): Promise<Buffer> {
  const dir = tmpDir();
  const modelPath = path.join(dir, "m.iki");
  const model: IkiModel = {
    version: 1,
    name: "part-warp2d",
    canvas: { width: SIZE, height: SIZE },
    parameters: ["a", "b"].map((id) => ({ id, min: 0, max: 1, default: 0 })),
    parts: [backdrop(), part],
    ...extra,
  };
  fs.writeFileSync(modelPath, JSON.stringify(model));
  const r = await renderPoses({
    modelPath,
    outDir: dir,
    poses: [{ name: "p", values }],
  });
  if (!r.ok) throw new Error(r.error);
  const { data, info } = await sharp(path.join(dir, "p.png"))
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info.channels).toBe(4);
  return data;
}

// The model's centre is the canvas centre and a model unit is a pixel.
const at = (data: Buffer, x: number, y: number): Rgb => {
  const i = ((SIZE / 2 - y) * SIZE + (SIZE / 2 + x)) * 4;
  return [data[i], data[i + 1], data[i + 2]];
};
const expectRgb = (got: Rgb, want: Rgb, tolerance = 2) => {
  got.forEach((v, i) =>
    expect(Math.abs(v - want[i])).toBeLessThanOrEqual(tolerance),
  );
};

// At the keyed corner the top right vertex is 100 px right: the quad's top
// edge runs to x = 150, so (120, 45) is inside only there; (-40, -40) is
// inside the quad at rest and stays so.
const MOVED = [120, 45] as const;
const HOME = [-40, -40] as const;

const deformer: IkiModel["deformers"] = [
  {
    kind: "warp",
    id: "w",
    grid: {
      cols: 1,
      rows: 1,
      points: [-250, 250, 250, 250, -250, -250, 250, -250],
    },
  },
];

describe.skipIf(findBrowser() === undefined)(
  "a part's warp2d in a browser",
  () => {
    it("a free part with only a warp2d moves at the keyed corner and rests at the other three", async () => {
      const part = redQuad({});
      const corner = await render(part, { a: 1, b: 1 });
      expectRgb(at(corner, ...MOVED), RED);
      expectRgb(at(corner, ...HOME), RED);
      for (const values of [
        { a: 0, b: 0 },
        { a: 1, b: 0 },
        { a: 0, b: 1 },
      ]) {
        const rest = await render(part, values);
        expectRgb(at(rest, ...MOVED), BLUE);
        expectRgb(at(rest, ...HOME), RED);
      }
    });

    it("a warp deformer's child moves the same way", async () => {
      const part = redQuad({ deformer: "w" });
      const corner = await render(
        part,
        { a: 1, b: 1 },
        { deformers: deformer },
      );
      expectRgb(at(corner, ...MOVED), RED);
      expectRgb(at(corner, ...HOME), RED);
      for (const values of [
        { a: 0, b: 0 },
        { a: 1, b: 0 },
        { a: 0, b: 1 },
      ]) {
        const rest = await render(part, values, { deformers: deformer });
        expectRgb(at(rest, ...MOVED), BLUE);
        expectRgb(at(rest, ...HOME), RED);
      }
    });
  },
);
