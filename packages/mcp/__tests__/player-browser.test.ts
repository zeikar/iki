import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "tsup";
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

const STARTUP_MS = 60_000;
const EVAL_MS = 30_000;

// Mounts a canvas of a given CSS size with a player on it, never started.
// `read` copies the canvas through a 2D canvas, so it has to run in the same
// task as the draw it checks: the drawing buffer is cleared after compositing.
// `points` are canvas pixels whose alpha comes back.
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
        if (data[(y * copy.width + x) * 4 + 3] === 0) continue;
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
  window.__harness = {
    async mount(model, cssWidth, cssHeight) {
      canvas = document.createElement("canvas");
      canvas.style.width = cssWidth + "px";
      canvas.style.height = cssHeight + "px";
      document.body.appendChild(canvas);
      player = new IkiEngine.IkiPlayer(canvas);
      // The player's own context: a getContext before it would fix the attributes.
      gl = canvas.getContext("webgl2");
      const loaded = await player.load(model);
      // In this task as the load: nothing has drawn yet, whatever a later read sees.
      return {
        loaded,
        stencil: gl.getContextAttributes().stencil,
        blank: read(),
      };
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
});
