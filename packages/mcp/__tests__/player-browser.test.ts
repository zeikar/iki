import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "tsup";
import type { IkiModel, IkiPart } from "@ikijs/format";
import { landParts, type IkiView } from "@ikijs/engine";
import {
  findBrowser,
  launchBrowser,
  type Browser,
  type Evaluate,
} from "../src/render-browser";

// The engine and @ikijs/format are both bundled from source (esbuild follows
// the tsconfig `paths`), so no `pnpm build` is needed first.

const ENGINE_ENTRY = path.resolve(__dirname, "../../engine/src/index.ts");
const MINT = path.resolve(
  __dirname,
  "../../../examples/playground/public/mint.iki",
);

const STARTUP_MS = 120_000;
const EVAL_MS = 30_000;

type Scan = { minX: number; minY: number; maxX: number; maxY: number };
interface Edges {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

const edgesOf = (v: IkiView): Edges => ({
  left: v.x - v.width / 2,
  right: v.x + v.width / 2,
  bottom: v.y - v.height / 2,
  top: v.y + v.height / 2,
});

/**
 * The canvas scan's pixel box as model-space edges, by the test's own fit
 * arithmetic: the view fitted and centred, canvas rows counted from the top.
 */
function scanEdges(
  scan: Scan,
  canvas: { width: number; height: number },
  view: IkiView,
): Edges {
  const fit = Math.min(canvas.width / view.width, canvas.height / view.height);
  return {
    left: view.x + (scan.minX - canvas.width / 2) / fit,
    right: view.x + (scan.maxX + 1 - canvas.width / 2) / fit,
    top: view.y - (scan.minY - canvas.height / 2) / fit,
    bottom: view.y - (scan.maxY + 1 - canvas.height / 2) / fit,
  };
}

/** The longer side of the geometry box over 1024: one pixel of the engine's target, in model units. */
function targetPixel(model: IkiModel, values: Record<string, number>): number {
  const landed = landParts(
    model,
    values,
    model.parts.map((p) => p.id),
  );
  let min = [Infinity, Infinity];
  let max = [-Infinity, -Infinity];
  for (const points of landed.values()) {
    for (let i = 0; i < points.length; i += 2) {
      min = [Math.min(min[0], points[i]), Math.min(min[1], points[i + 1])];
      max = [Math.max(max[0], points[i]), Math.max(max[1], points[i + 1])];
    }
  }
  return Math.max(max[0] - min[0], max[1] - min[1]) / 1024;
}

const solid = (r: number, g: number, b: number, a = 1): IkiPart["color"] => [
  r,
  g,
  b,
  a,
];

// Mounts a canvas of a given CSS size with a player on it, never started.
// `read` copies the canvas through a 2D canvas, so it has to run in the same
// task as the draw it checks: the drawing buffer is cleared after compositing.
// `points` are canvas pixels whose alpha comes back; `box` is the canvas pixels
// whose alpha is above 16, the scan `getContentBounds` is checked against.
const PAGE_SCRIPT = `
(() => {
  let player, canvas, gl;
  window.__rafCalls = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => (window.__rafCalls++, raf(cb));
  const read = (points = []) => {
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d");
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
    for (let y = 0; y < copy.height; y++) {
      for (let x = 0; x < copy.width; x++) {
        if (data[(y * copy.width + x) * 4 + 3] <= 16) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return {
      width: canvas.width,
      height: canvas.height,
      box: maxX < 0 ? null : { minX, minY, maxX, maxY },
      alphas: points.map(([x, y]) => data[(y * copy.width + x) * 4 + 3]),
    };
  };
  const create = (cssWidth, cssHeight) => {
    canvas = document.createElement("canvas");
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    document.body.appendChild(canvas);
    player = new IkiEngine.IkiPlayer(canvas);
    // The player's own context: a getContext before it would fix the attributes.
    gl = canvas.getContext("webgl2");
  };
  window.__harness = {
    async mount(model, cssWidth, cssHeight) {
      create(cssWidth, cssHeight);
      const loaded = await player.load(model);
      // In this task as the load: nothing has drawn yet, whatever a later read sees.
      return {
        loaded,
        stencil: gl.getContextAttributes().stencil,
        blank: read(),
      };
    },
    unloadedBounds(cssWidth, cssHeight) {
      create(cssWidth, cssHeight);
      return { bounds: player.getContentBounds() ?? null, error: gl.getError() };
    },
    bounds() {
      return player.getContentBounds() ?? null;
    },
    set(id, value) {
      player.setParameter(id, value);
      return null;
    },
    setView(view) {
      player.setView(view);
      return null;
    },
    resize(cssWidth, cssHeight) {
      canvas.style.width = cssWidth + "px";
      canvas.style.height = cssHeight + "px";
      return null;
    },
    devicePixelRatio(ratio) {
      Object.defineProperty(window, "devicePixelRatio", {
        value: ratio,
        configurable: true,
      });
      return null;
    },
    // Both reads and both bounds in one task: the buffer is intact until it composites.
    untouched() {
      player.renderFrame();
      const before = { url: canvas.toDataURL(), box: read().box };
      const bounds = player.getContentBounds() ?? null;
      const after = { url: canvas.toDataURL(), box: read().box };
      return { same: before.url === after.url, boxes: [before.box, after.box], bounds };
    },
    destroyedBounds() {
      player.destroy();
      while (gl.getError() !== 0);
      const bounds = player.getContentBounds() ?? null;
      return { bounds, error: gl.getError() };
    },
    // CSS points to ids (null over nothing), straight from hitTest.
    hits(points) {
      return points.map(([x, y]) => player.hitTest(x, y) ?? null);
    },
    // The canvas's data URL around a hitTest, in the task of the draw it follows.
    untouchedHit(x, y) {
      player.renderFrame();
      const before = canvas.toDataURL();
      const id = player.hitTest(x, y) ?? null;
      return { same: before === canvas.toDataURL(), id };
    },
    unloadedHit(cssWidth, cssHeight) {
      create(cssWidth, cssHeight);
      return { id: player.hitTest(5, 5) ?? null, error: gl.getError() };
    },
    destroyedHit() {
      player.destroy();
      while (gl.getError() !== 0);
      const id = player.hitTest(5, 5) ?? null;
      return { id, error: gl.getError() };
    },
    read,
    frame(points) {
      player.renderFrame();
      return read(points);
    },
    destroyedFrame() {
      player.destroy();
      while (gl.getError() !== 0);
      player.renderFrame();
      return gl.getError();
    },
  };
  return null;
})()
`;

describe.skipIf(findBrowser() === undefined)("IkiPlayer in a browser", () => {
  let tmp: string;
  let browser: Browser;
  let evaluate: Evaluate;

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "iki-player-browser-"));
    // The render page's bundle options (packages/mcp/tsup.config.ts), plus a
    // global name to reach the classes from a script.
    await build({
      config: false,
      entry: { engine: ENGINE_ENTRY },
      format: ["iife"],
      globalName: "IkiEngine",
      platform: "browser",
      noExternal: [/^@ikijs\//],
      outDir: tmp,
      outExtension: () => ({ js: ".global.js" }),
      silent: true,
    });
    browser = await launchBrowser(findBrowser()!, STARTUP_MS);
    evaluate = await browser.openPage();
    const bundle = fs.readFileSync(path.join(tmp, "engine.global.js"), "utf8");
    fs.rmSync(tmp, { recursive: true, force: true });
    await evaluate(bundle, EVAL_MS);
    await evaluate(PAGE_SCRIPT, EVAL_MS);
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
  });

  it("draws nothing until renderFrame(), then the model at the canvas's CSS size; after destroy() it raises no GL error", async () => {
    const mint = fs.readFileSync(MINT, "utf8");
    const mounted = (await evaluate(
      `window.__harness.mount(${mint}, 400, 800)`,
      EVAL_MS,
    )) as {
      loaded: { failedTextures: number[]; superseded: boolean };
      stencil: boolean;
      blank: { width: number; height: number; box: unknown };
    };

    // The clip masks need the stencil the player asked for, and a model that
    // failed to load must not pass.
    expect(mounted.stencil).toBe(true);
    expect(mounted.loaded).toEqual({ failedTextures: [], superseded: false });
    // The player never draws or starts a loop on its own: any renderFrame()
    // would have resized the canvas from its default 300 x 150.
    expect(await evaluate("window.__rafCalls", EVAL_MS)).toBe(0);
    expect([mounted.blank.width, mounted.blank.height]).toEqual([300, 150]);
    expect(mounted.blank.box).toBeNull();

    const after = (await evaluate("window.__harness.frame()", EVAL_MS)) as {
      width: number;
      height: number;
      box: unknown;
    };
    expect([after.width, after.height]).toEqual([400, 800]);
    expect(after.box).not.toBeNull();

    expect(await evaluate("window.__harness.destroyedFrame()", EVAL_MS)).toBe(
      0,
    );
  });

  const evalJson = <T>(expression: string): Promise<T> =>
    evaluate(expression, EVAL_MS) as Promise<T>;
  const mint = (): IkiModel =>
    JSON.parse(fs.readFileSync(MINT, "utf8")) as IkiModel;

  interface Frame {
    width: number;
    height: number;
    box: Scan | null;
  }

  describe("getContentBounds on mint", () => {
    const mintJson = fs.readFileSync(MINT, "utf8");

    it("matches an independent scan of the canvas at rest and with the right arm raised, wider on the arm's side only", async () => {
      const model = mint();
      const box = { x: 0, y: 0, width: 1100, height: 3692 };

      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      const restFrame = await evalJson<Frame>("window.__harness.frame()");
      const rest = (await evalJson<IkiView | null>(
        "window.__harness.bounds()",
      ))!;
      const restTol =
        targetPixel(model, {}) + 1 / Math.min(400 / 1100, 800 / 3692);
      const restScan = scanEdges(restFrame.box!, restFrame, box);

      const armMax = model.parameters.find((p) => p.id === "ParamArmR")!.max;
      const wide = { x: 0, y: 0, width: 2750, height: 3692 };
      await evalJson(`window.__harness.mount(${mintJson}, 1100, 1480)`);
      await evalJson(`window.__harness.set("ParamArmR", ${armMax})`);
      await evalJson(`window.__harness.setView(${JSON.stringify(wide)})`);
      const armFrame = await evalJson<Frame>("window.__harness.frame()");
      const arm = (await evalJson<IkiView | null>(
        "window.__harness.bounds()",
      ))!;
      const armTol =
        targetPixel(model, { ParamArmR: armMax }) +
        1 / Math.min(1100 / wide.width, 1480 / wide.height);
      const armScan = scanEdges(armFrame.box!, armFrame, wide);

      for (const [pose, got, scan, tol] of [
        ["rest", edgesOf(rest), restScan, restTol],
        ["arm raised", edgesOf(arm), armScan, armTol],
      ] as const) {
        for (const edge of ["left", "right", "bottom", "top"] as const) {
          expect(
            Math.abs(got[edge] - scan[edge]),
            `${pose} ${edge}`,
          ).toBeLessThanOrEqual(tol);
        }
      }

      // The raised arm reaches out on its own side; the other three edges stay.
      const [r, a] = [edgesOf(rest), edgesOf(arm)];
      expect(r.left - a.left).toBeGreaterThan(armTol);
      expect(Math.abs(a.right - r.right)).toBeLessThanOrEqual(restTol + armTol);
      expect(Math.abs(a.top - r.top)).toBeLessThanOrEqual(restTol + armTol);
      expect(Math.abs(a.bottom - r.bottom)).toBeLessThanOrEqual(
        restTol + armTol,
      );
    });

    it("is the same after a head crop, a resized canvas and a doubled devicePixelRatio", async () => {
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      await evalJson("window.__harness.frame()");
      const rest = await evalJson<IkiView>("window.__harness.bounds()");
      expect(rest).not.toBeNull();

      await evalJson(
        "window.__harness.setView({ x: 0, y: 1400, width: 900, height: 1000 })",
      );
      await evalJson("window.__harness.frame()");
      expect(await evalJson("window.__harness.bounds()")).toEqual(rest);

      await evalJson("window.__harness.resize(150, 500)");
      await evalJson("window.__harness.frame()");
      expect(await evalJson("window.__harness.bounds()")).toEqual(rest);

      await evalJson("window.__harness.devicePixelRatio(2)");
      try {
        const doubled = await evalJson<Frame>("window.__harness.frame()");
        expect([doubled.width, doubled.height]).toEqual([300, 1000]);
        expect(await evalJson("window.__harness.bounds()")).toEqual(rest);
      } finally {
        await evalJson("window.__harness.devicePixelRatio(1)");
      }
    });

    it("leaves the canvas as it was", async () => {
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      const result = await evalJson<{
        same: boolean;
        boxes: [Scan | null, Scan | null];
        bounds: IkiView | null;
      }>("window.__harness.untouched()");
      expect(result.bounds).not.toBeNull();
      expect(result.boxes[0]).not.toBeNull();
      expect(result.boxes[1]).toEqual(result.boxes[0]);
      expect(result.same).toBe(true);
    });

    it("is undefined before load() and after destroy(), raising no GL error", async () => {
      expect(
        await evalJson("window.__harness.unloadedBounds(400, 800)"),
      ).toEqual({ bounds: null, error: 0 });
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      expect(await evalJson("window.__harness.destroyedBounds()")).toEqual({
        bounds: null,
        error: 0,
      });
    });
  });

  describe("getContentBounds on drawn pixels, not geometry", () => {
    // Solid mesh quads: a clipped-away corner and an invisible far part lie in
    // the geometry and not in the drawing.
    const quad = (
      id: string,
      x: number,
      y: number,
      width: number,
      height: number,
      order: number,
      extra: Partial<IkiPart> = {},
    ): IkiPart => ({
      id,
      color: solid(1, 0, 0),
      width,
      height,
      transform: { x, y },
      order,
      mesh: {
        vertices: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5],
        uvs: [0, 1, 1, 1, 1, 0, 0, 0],
        indices: [0, 1, 2, 0, 2, 3],
      },
      ...extra,
    });
    const synthetic: IkiModel = {
      version: 1,
      name: "bounds",
      canvas: { width: 800, height: 800 },
      parameters: [{ id: "k", min: 0, max: 1, default: 0 }],
      parts: [
        quad("low", 0, 0, 200, 200, 0),
        quad("mask", 200, 200, 80, 80, 1),
        quad("clipped", 200, 200, 200, 40, 2, { clip: { masks: ["mask"] } }),
        quad("occ", -150, -200, 100, 300, 3),
        quad("part", -200, -200, 200, 200, 4, {
          occlusion: {
            by: ["occ"],
            parameter: "k",
            stops: [
              { value: 0, amount: 0 },
              { value: 1, amount: 1 },
            ],
          },
        }),
        quad("hidden", 2000, 0, 50, 50, 5, { color: solid(1, 0, 0, 0) }),
        quad("top", 50, 50, 100, 100, 6),
        quad("faint", -50, 50, 60, 60, 7, { color: solid(1, 0, 0, 0.05) }),
        quad("ghost", -50, -50, 60, 60, 8, { color: solid(1, 0, 0, 0.1) }),
      ],
    };

    it("leaves out the clipped-away geometry and the invisible part", async () => {
      await evalJson(
        `window.__harness.mount(${JSON.stringify(synthetic)}, 800, 800)`,
      );
      await evalJson('window.__harness.set("k", 1)');
      await evalJson("window.__harness.frame()");
      const bounds = (await evalJson<IkiView | null>(
        "window.__harness.bounds()",
      ))!;
      const tol = (2000 + 25 + 300) / 1024;
      const e = edgesOf(bounds);
      expect(Math.abs(e.left + 300)).toBeLessThanOrEqual(tol);
      expect(Math.abs(e.right - 240)).toBeLessThanOrEqual(tol);
      expect(Math.abs(e.bottom + 350)).toBeLessThanOrEqual(tol);
      expect(Math.abs(e.top - 240)).toBeLessThanOrEqual(tol);
    });

    // Model points on the 800 x 800 canvas at its own size: CSS (400 + x, 400 - y).
    const css = ([x, y]: [number, number]): [number, number] => [
      400 + x,
      400 - y,
    ];
    const hitsAt = async (
      k: number,
      points: [number, number][],
    ): Promise<(string | null)[]> => {
      await evalJson(
        `window.__harness.mount(${JSON.stringify(synthetic)}, 800, 800)`,
      );
      await evalJson(`window.__harness.set("k", ${k})`);
      return evalJson(
        `window.__harness.hits(${JSON.stringify(points.map(css))})`,
      );
    };

    it("hits the topmost part above the alpha threshold, inside the clip mask only, and the occluder where it hides a part", async () => {
      const at0: [[number, number], string | null][] = [
        [[60, 60], "top"],
        [[-60, -90], "low"],
        [[-50, 50], "low"], // faint: alpha 0.05 is under the threshold
        [[-50, -50], "ghost"], // 0.1 is over it
        [[270, 200], null], // inside clipped's geometry, outside its mask
        [[220, 200], "clipped"],
        [[200, 230], "mask"],
        [[-150, -200], "part"],
        [[-250, -200], "part"],
        [[350, 350], null],
      ];
      expect(
        await hitsAt(
          0,
          at0.map(([point]) => point),
        ),
      ).toEqual(at0.map(([, id]) => id));

      expect(
        await hitsAt(1, [
          [-150, -200],
          [-250, -200],
        ]),
      ).toEqual(["occ", "part"]);
    });
  });

  describe("hitTest on mint", () => {
    const mintJson = fs.readFileSync(MINT, "utf8");
    // Model points (rest pose) and the part drawn on top there. Each was
    // checked at plan time against a CPU reading of mint's meshes and atlas.
    const table: [string, number, number, string | null][] = [
      ["the face, with body and hair_back beneath", 0, 1290, "face"],
      ["the bangs over the forehead", 0, 1600, "hair_front"],
      ["behind the head", -190, 1250, "hair_back"],
      ["the torso", 0, 600, "body"],
      ["the left hand", 470, 20, "forearm_L"],
      ["the upper arm over the torso", 250, 700, "arm_L"],
      ["an iris inside its eye mask", 83, 1377, "iris_L"],
      ["between the legs, inside the box", 0, -1000, null],
    ];
    const toCss = (
      view: IkiView,
      css: { width: number; height: number },
      mx: number,
      my: number,
    ): [number, number] => {
      const fit = Math.min(css.width / view.width, css.height / view.height);
      return [
        css.width / 2 + (mx - view.x) * fit,
        css.height / 2 - (my - view.y) * fit,
      ];
    };
    const css = { width: 400, height: 800 };
    const full: IkiView = { x: 0, y: 0, width: 1100, height: 3692 };
    const crop: IkiView = { x: 0, y: 1400, width: 900, height: 1000 };
    const pointsUnder = (view: IkiView): [number, number][] =>
      table.map(([, mx, my]) => toCss(view, css, mx, my));

    it("returns the part on top at each point, and nothing over the empty ones", async () => {
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      const points = [...pointsUnder(full), [2, 2]];
      const ids = await evalJson<(string | null)[]>(
        `window.__harness.hits(${JSON.stringify(points)})`,
      );
      expect(ids).toEqual([...table.map(([, , , id]) => id), null]);

      // The canvas copy is clear at the two empty points.
      const empties = [points[7], points[8]].map(([x, y]) => [
        Math.floor(x),
        Math.floor(y),
      ]);
      const frame = (await evalJson(
        `window.__harness.frame(${JSON.stringify(empties)})`,
      )) as { alphas: number[] };
      expect(frame.alphas).toEqual([0, 0]);
    });

    it("returns the same ids under a head crop, undefined where the point leaves the canvas", async () => {
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      await evalJson(`window.__harness.setView(${JSON.stringify(crop)})`);
      const ids = await evalJson<(string | null)[]>(
        `window.__harness.hits(${JSON.stringify(pointsUnder(crop))})`,
      );
      const offCanvas = new Set(["forearm_L", null]);
      expect(ids).toEqual(
        table.map(([, , , id]) => (offCanvas.has(id) ? null : id)),
      );
    });

    it("returns the same ids at the same CSS points with a doubled devicePixelRatio", async () => {
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      await evalJson("window.__harness.devicePixelRatio(2)");
      try {
        const points = [...pointsUnder(full), [2, 2]];
        const ids = await evalJson<(string | null)[]>(
          `window.__harness.hits(${JSON.stringify(points)})`,
        );
        expect(ids).toEqual([...table.map(([, , , id]) => id), null]);
      } finally {
        await evalJson("window.__harness.devicePixelRatio(1)");
      }
    });

    it("leaves the canvas as it was", async () => {
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      const [x, y] = toCss(full, css, 0, 600);
      expect(
        await evalJson(`window.__harness.untouchedHit(${x}, ${y})`),
      ).toEqual({ same: true, id: "body" });
    });

    it("is undefined before load() and after destroy(), raising no GL error", async () => {
      expect(await evalJson("window.__harness.unloadedHit(400, 800)")).toEqual({
        id: null,
        error: 0,
      });
      await evalJson(`window.__harness.mount(${mintJson}, 400, 800)`);
      expect(await evalJson("window.__harness.destroyedHit()")).toEqual({
        id: null,
        error: 0,
      });
    });
  });
});
