import { afterEach, describe, expect, it, vi } from "vitest";
import type { IkiModel } from "@ikijs/format";
import { IkiPlayer } from "@ikijs/engine";

// --- Test harness -------------------------------------------------------------

interface GlCall {
  name: string;
  args: unknown[];
}

/**
 * A WebGL2 context that accepts every call: no error is ever latched, every
 * compile and link succeeds, every create hands back a fresh object. Enough
 * for load() to adopt a model; nothing is drawn. With `calls`, every method
 * call is recorded there by name and arguments. `answers` replaces what a
 * method returns (the framebuffer is complete unless a test says otherwise),
 * and may be changed between calls; a `readPixels` answer fills its last
 * argument.
 */
type GlAnswers = Record<string, (...args: unknown[]) => unknown>;

function fakeGl(
  calls?: GlCall[],
  overrides: GlAnswers = {},
): WebGL2RenderingContext {
  const answers: GlAnswers = {
    getContextAttributes: () => ({ stencil: true }),
    getError: () => 0,
    getParameter: () => 4096,
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    getAttribLocation: () => 0,
    checkFramebufferStatus: () => 1,
    isContextLost: () => false,
  };
  return new Proxy({} as WebGL2RenderingContext, {
    get: (_, prop) => {
      if (typeof prop !== "string") return undefined;
      // An enum: NO_ERROR has to match getError's 0, the rest only exist.
      if (/^[A-Z0-9_]+$/.test(prop)) return prop === "NO_ERROR" ? 0 : 1;
      return (...args: unknown[]) => {
        calls?.push({ name: prop, args });
        const answer = overrides[prop] ?? answers[prop];
        return answer ? answer(...args) : {};
      };
    },
  });
}

function newPlayer(): IkiPlayer {
  return new IkiPlayer(
    Object.assign(new EventTarget(), {
      getContext: () => fakeGl(),
    }) as unknown as HTMLCanvasElement,
  );
}

/** The canvas stub a host-sized player draws on: CSS size in, buffer size out. */
interface CanvasStub extends EventTarget {
  clientWidth: number;
  clientHeight: number;
  width: number;
  height: number;
  getContext: () => WebGL2RenderingContext;
}

function newSizedPlayer(
  clientWidth: number,
  clientHeight: number,
  calls: GlCall[],
  answers: GlAnswers = {},
): { player: IkiPlayer; canvas: CanvasStub } {
  const canvas: CanvasStub = Object.assign(new EventTarget(), {
    clientWidth,
    clientHeight,
    width: 300,
    height: 150,
    getContext: () => fakeGl(calls, answers),
  });
  return {
    player: new IkiPlayer(canvas as unknown as HTMLCanvasElement),
    canvas,
  };
}

const count = (calls: GlCall[], name: string): number =>
  calls.filter((c) => c.name === name).length;

/** A model with one solid quad, so a frame has something to draw. */
function quadModel(): IkiModel {
  return {
    ...model("A"),
    parts: [
      {
        id: "quad",
        color: [1, 0, 0, 1],
        width: 50,
        height: 50,
        transform: { x: 0, y: 0 },
        order: 0,
      },
    ],
  };
}

/** A model whose only parameter is `id`, with one texture when `textured`. */
function model(id: string, textured = false): IkiModel {
  return {
    version: 1,
    name: id,
    canvas: { width: 100, height: 100 },
    parameters: [{ id, min: 0, max: 1, default: 0.5 }],
    parts: [],
    ...(textured
      ? { textures: [{ source: "data:image/png;base64,AAAA" }] }
      : {}),
  };
}

/**
 * Hold every texture decode until `release()`, so a textured load stays in
 * flight. Node has no createImageBitmap; the stub stands in for it.
 */
function holdDecodes(): { release: () => void; bitmap: { close: () => void } } {
  const bitmap = { width: 1, height: 1, close: vi.fn() };
  let release = (): void => {};
  const decoded = new Promise<typeof bitmap>((resolve) => {
    release = () => resolve(bitmap);
  });
  vi.stubGlobal("createImageBitmap", () => decoded);
  return { release, bitmap };
}

const ids = (player: IkiPlayer): string[] =>
  player.getParameters().map((p) => p.id);

// --- Tests ---------------------------------------------------------------------

describe("IkiPlayer.cancelLoad", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("supersedes a pending load: it adopts nothing and the installed model stays", async () => {
    const player = newPlayer();
    await player.load(model("A"));
    const { release, bitmap } = holdDecodes();

    const pending = player.load(model("B", true));
    player.cancelLoad();
    release();

    expect(await pending).toEqual({ failedTextures: [], superseded: true });
    expect(ids(player)).toEqual(["A"]);
    expect(player.getParameter("A")).toBe(0.5);
    // The decoded bitmap is released, as for a load a newer one superseded.
    expect(bitmap.close).toHaveBeenCalled();
  });

  it("is a no-op with nothing pending", async () => {
    const player = newPlayer();
    await player.load(model("A"));
    player.setParameter("A", 0.9);

    player.cancelLoad();

    expect(ids(player)).toEqual(["A"]);
    expect(player.getParameter("A")).toBe(0.9);
  });

  it("a load started after it adopts as usual", async () => {
    const player = newPlayer();
    await player.load(model("A"));
    const { release } = holdDecodes();
    const cancelled = player.load(model("B", true));
    player.cancelLoad();

    const next = player.load(model("C", true));
    release();

    expect((await cancelled).superseded).toBe(true);
    expect(await next).toEqual({ failedTextures: [], superseded: false });
    expect(ids(player)).toEqual(["C"]);
  });

  it("with no model installed yet, the cancelled load leaves the player empty and the next one adopts", async () => {
    const player = newPlayer();
    const { release } = holdDecodes();
    const pending = player.load(model("B", true));
    player.cancelLoad();
    release();

    expect(await pending).toEqual({ failedTextures: [], superseded: true });
    expect(ids(player)).toEqual([]);
    expect((await player.load(model("A"))).superseded).toBe(false);
    expect(ids(player)).toEqual(["A"]);
  });

  it("destroy() after it still tears down, and the cancelled load stays superseded", async () => {
    const player = newPlayer();
    await player.load(model("A"));
    const { release, bitmap } = holdDecodes();
    const pending = player.load(model("B", true));
    player.cancelLoad();
    player.destroy();
    release();

    expect(await pending).toEqual({ failedTextures: [], superseded: true });
    expect(bitmap.close).toHaveBeenCalled();
    // A destroyed player adopts nothing more.
    expect((await player.load(model("C"))).superseded).toBe(true);
  });
});

describe("IkiPlayer.renderFrame", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("before a load, sizes the canvas to client size x devicePixelRatio and clears without drawing", () => {
    vi.stubGlobal("window", { devicePixelRatio: 2 });
    const calls: GlCall[] = [];
    const { player, canvas } = newSizedPlayer(40.6, 20, calls);
    calls.length = 0;

    player.renderFrame();

    expect([canvas.width, canvas.height]).toEqual([81, 40]);
    expect(calls.find((c) => c.name === "viewport")?.args).toEqual([
      0, 0, 81, 40,
    ]);
    expect(count(calls, "clear")).toBe(1);
    expect(count(calls, "drawArrays") + count(calls, "drawElements")).toBe(0);
  });

  it("uploads a mask's pose once a frame, however many parts it clips", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls);
    const quad = (id: string, order: number) => ({
      ...quadModel().parts[0],
      id,
      order,
    });
    await player.load({
      ...model("A"),
      parts: [
        {
          ...quad("mask", 0),
          mesh: {
            vertices: [-0.5, -0.5, 0.5, -0.5, 0, 0.5],
            uvs: [0, 1, 1, 1, 0.5, 0],
            indices: [0, 1, 2],
          },
          warps: [
            {
              parameter: "A",
              keyforms: [
                { value: 0, offsets: [0, 0, 0, 0, 0, 0] },
                { value: 1, offsets: [1, 0, 1, 0, 1, 0] },
              ],
            },
          ],
        },
        { ...quad("left", 1), clip: { masks: ["mask"] } },
        { ...quad("right", 2), clip: { masks: ["mask"] } },
      ],
    });
    const posed = (value: number) => {
      calls.length = 0;
      player.setParameter("A", value);
      player.renderFrame();
      const uploads = calls.filter((c) => c.name === "bufferSubData");
      expect(uploads).toHaveLength(1);
      // Drawn itself, and into the stencil for each of the two it clips.
      expect(count(calls, "drawElements")).toBe(3);
      return (uploads[0].args[2] as Float32Array)[0];
    };

    expect(posed(0.25)).toBe(-0.25);
    expect(posed(0.75)).toBe(0.25);
  });

  it("with a model loaded, issues a draw", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls);
    await player.load(quadModel());
    calls.length = 0;

    player.renderFrame();

    expect(count(calls, "drawArrays")).toBe(1);
  });

  it("with a load pending, draws the installed model, and only clears when none is installed", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls);
    const firstHold = holdDecodes();

    const first = player.load(model("A", true));
    calls.length = 0;
    player.renderFrame();
    expect(count(calls, "clear")).toBe(1);
    expect(count(calls, "drawArrays")).toBe(0);
    firstHold.release();
    await first;

    // A fresh hold, so the reload is really pending while the frame draws.
    await player.load(quadModel());
    const secondHold = holdDecodes();
    const second = player.load(model("B", true));
    calls.length = 0;
    player.renderFrame();
    expect(count(calls, "drawArrays")).toBe(1);
    secondHold.release();
    await second;
  });

  it("after destroy(), makes no GL call and leaves the canvas size alone", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player, canvas } = newSizedPlayer(40, 20, calls);
    await player.load(quadModel());
    player.renderFrame();
    player.destroy();
    canvas.clientWidth = 80;
    const before = calls.length;

    player.renderFrame();

    expect(calls.length).toBe(before);
    expect([canvas.width, canvas.height]).toEqual([40, 20]);
  });

  it("while start() runs, still draws and the loop stays scheduled", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const raf = vi.fn(() => 7);
    const caf = vi.fn();
    vi.stubGlobal("requestAnimationFrame", raf);
    vi.stubGlobal("cancelAnimationFrame", caf);
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls);
    await player.load(quadModel());
    player.start();
    calls.length = 0;

    player.renderFrame();

    expect(count(calls, "drawArrays")).toBe(1);
    expect(raf).toHaveBeenCalledTimes(1);
    expect(caf).not.toHaveBeenCalled();
  });
});

describe("IkiPlayer.getContentBounds", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A 100 x 50 quad centred on (10, 20). */
  const boxModel = (): IkiModel => ({
    ...model("A"),
    parts: [
      {
        id: "box",
        color: [1, 0, 0, 1],
        width: 100,
        height: 50,
        transform: { x: 10, y: 20 },
        order: 0,
      },
    ],
  });
  const opaque: GlAnswers = {
    readPixels: (...args) => (args[6] as Uint8Array).fill(255),
  };
  const lastBind = (calls: GlCall[]): unknown[] | undefined =>
    calls.filter((c) => c.name === "bindFramebuffer").at(-1)?.args;
  const glWork = (calls: GlCall[]): number =>
    calls.filter((c) =>
      ["drawArrays", "drawElements", "readPixels"].includes(c.name),
    ).length;

  it("is undefined before a load, after destroy() and for a model with no parts, with no GL call before the model check", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls, opaque);
    calls.length = 0;
    expect(player.getContentBounds()).toBeUndefined();
    expect(calls).toEqual([]);

    await player.load(model("A"));
    expect(player.getContentBounds()).toBeUndefined();
    expect(glWork(calls)).toBe(0);

    await player.load(boxModel());
    player.destroy();
    calls.length = 0;
    expect(player.getContentBounds()).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("returns the box of the drawn pixels as a view, and undefined when none is drawn", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const answers: GlAnswers = { ...opaque };
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(boxModel());
    calls.length = 0;
    expect(player.getContentBounds()).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 50,
    });
    // The frame is 100 x 50: a 1024 x 512 target, drawn and read at that size.
    const read = calls.findIndex((c) => c.name === "readPixels");
    expect(calls[read].args.slice(0, 4)).toEqual([0, 0, 1024, 512]);
    expect(
      calls
        .slice(0, read)
        .filter((c) => c.name === "viewport")
        .at(-1)?.args,
    ).toEqual([0, 0, 1024, 512]);

    answers.readPixels = () => undefined;
    expect(player.getContentBounds()).toBeUndefined();
  });

  it("is the same after setView and on another client size, and leaves the canvas and its framebuffer alone", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player, canvas } = newSizedPlayer(40, 20, calls, opaque);
    await player.load(boxModel());
    const first = player.getContentBounds();
    expect(lastBind(calls)).toEqual([1, null]);
    expect([canvas.width, canvas.height]).toEqual([300, 150]);

    player.setView({ x: 500, y: 500, width: 10, height: 10 });
    canvas.clientWidth = 90;
    canvas.clientHeight = 300;
    expect(player.getContentBounds()).toEqual(first);
    expect([canvas.width, canvas.height]).toEqual([300, 150]);
  });

  it("on a lost context, returns undefined silently before creating or binding anything", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: GlCall[] = [];
    const answers: GlAnswers = { ...opaque };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(boxModel());
    answers.isContextLost = () => true;
    calls.length = 0;

    expect(player.getContentBounds()).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
    expect(calls.map((c) => c.name)).toEqual(["isContextLost"]);
  });

  it("rebinds the default framebuffer when a draw throws", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const answers: GlAnswers = { ...opaque };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(boxModel());
    answers.drawArrays = () => {
      throw new Error("draw failed");
    };

    expect(() => player.getContentBounds()).toThrow("draw failed");
    expect(lastBind(calls)).toEqual([1, null]);
  });

  it("on an incomplete framebuffer, reports and returns undefined without drawing, and the next frame still draws on the canvas", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: GlCall[] = [];
    const answers: GlAnswers = { ...opaque, checkFramebufferStatus: () => 0 };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(boxModel());
    calls.length = 0;

    expect(player.getContentBounds()).toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
    expect(glWork(calls)).toBe(0);
    expect(lastBind(calls)).toEqual([1, null]);

    // The frame the host paces itself binds no framebuffer: it draws on the canvas.
    calls.length = 0;
    player.renderFrame();
    expect(count(calls, "drawArrays")).toBe(1);
    expect(count(calls, "bindFramebuffer")).toBe(0);
  });
});

describe("IkiPlayer.hitTest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Solid quads with these ids, in draw order. */
  const stripModel = (...partIds: string[]): IkiModel => ({
    ...model("A"),
    parts: partIds.map((id, order) => ({
      id,
      color: [1, 0, 0, 1],
      width: 50,
      height: 50,
      transform: { x: 0, y: 0 },
      order,
    })),
  });
  /** A readback whose pixel `i` has alpha `alphas[i]`. */
  const alphas =
    (...values: number[]) =>
    (...args: unknown[]): void => {
      const pixels = args[6] as Uint8Array;
      values.forEach((alpha, i) => (pixels[i * 4 + 3] = alpha));
    };
  const lastBind = (calls: GlCall[]): unknown[] | undefined =>
    calls.filter((c) => c.name === "bindFramebuffer").at(-1)?.args;
  const glWork = (calls: GlCall[]): number =>
    calls.filter((c) =>
      ["drawArrays", "drawElements", "readPixels"].includes(c.name),
    ).length;

  it("is undefined with no GL call before a load, after destroy(), and for a point outside the canvas or not finite", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const answers: GlAnswers = { readPixels: alphas(255, 255, 255) };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    calls.length = 0;
    expect(player.hitTest(5, 5)).toBeUndefined();
    expect(calls).toEqual([]);

    await player.load(stripModel("a", "b", "c"));
    calls.length = 0;
    for (const [x, y] of [
      [-1, 5],
      [40, 5],
      [5, 20],
      [5, -0.5],
      [Number.NaN, 5],
      [5, Number.NaN],
      [Number.POSITIVE_INFINITY, 5],
    ]) {
      expect(player.hitTest(x, y)).toBeUndefined();
    }
    expect(calls).toEqual([]);
    expect(player.hitTest(39.9, 19.9)).toBe("c");

    player.destroy();
    calls.length = 0;
    expect(player.hitTest(5, 5)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("is undefined for a model with no parts, with no GL call", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls);
    await player.load(model("A"));
    calls.length = 0;
    expect(player.hitTest(5, 5)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("returns the highest part above the threshold, and undefined when none is", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const answers: GlAnswers = { readPixels: alphas(255, 17, 16) };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(stripModel("a", "b", "c"));
    expect(player.hitTest(5, 5)).toBe("b");

    answers.readPixels = alphas(0, 0, 0);
    expect(player.hitTest(5, 5)).toBeUndefined();
  });

  it("draws each part through the viewport of its own pixel in a 3 x 1 target, then rebinds the canvas", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player, canvas } = newSizedPlayer(40, 20, calls);
    await player.load(stripModel("a", "b", "c"));
    calls.length = 0;
    player.hitTest(5, 5);

    const read = calls.findIndex((c) => c.name === "readPixels");
    expect(calls[read].args.slice(0, 4)).toEqual([0, 0, 3, 1]);
    const views = calls
      .slice(0, read)
      .filter((c) => c.name === "viewport")
      .map((c) => c.args);
    expect(views).toEqual([
      [0, 0, 3, 1],
      [0, 0, 1, 1],
      [1, 0, 1, 1],
      [2, 0, 1, 1],
    ]);
    // The drawing of each part follows its own viewport.
    const draws = calls
      .slice(0, read)
      .filter((c) => c.name === "viewport" || c.name === "drawArrays")
      .map((c) => c.name);
    expect(draws.slice(1)).toEqual([
      "viewport",
      "drawArrays",
      "viewport",
      "drawArrays",
      "viewport",
      "drawArrays",
    ]);
    expect(lastBind(calls)).toEqual([1, null]);
    expect([canvas.width, canvas.height]).toEqual([300, 150]);
  });

  it("returns the topmost part's id for a model that repeats one", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const answers: GlAnswers = { readPixels: alphas(255, 255, 0) };
    const { player } = newSizedPlayer(40, 20, [], answers);
    await player.load(stripModel("same", "same", "other"));
    expect(player.hitTest(5, 5)).toBe("same");
  });

  it("targets the device pixel under the point: floor(x * dpr), floor(y * dpr), y down", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 2 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls);
    await player.load(stripModel("a"));
    calls.length = 0;
    player.hitTest(0, 0);
    const first = calls.filter((c) => c.name === "uniformMatrix3fv").at(-1)!;
    calls.length = 0;
    player.hitTest(39.9, 19.9);
    const last = calls.filter((c) => c.name === "uniformMatrix3fv").at(-1)!;
    // Pixel (0, 0) and pixel (79, 39) of an 80 x 40 buffer are 79 pixels
    // apart: 158 clip units, so the same point of the part sits that far apart
    // in x, and in y the top-left pixel has the higher clip y (down is lower).
    const m = (c: GlCall): Float32Array => c.args[2] as Float32Array;
    expect(m(first)[6] - m(last)[6]).toBeCloseTo(158, 3);
    expect(m(last)[7] - m(first)[7]).toBeCloseTo(78, 3);
  });

  it("on an incomplete framebuffer, reports and returns undefined without drawing", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls, {
      checkFramebufferStatus: () => 0,
      readPixels: alphas(255, 255, 255),
    });
    await player.load(stripModel("a", "b", "c"));
    calls.length = 0;

    expect(player.hitTest(5, 5)).toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
    expect(glWork(calls)).toBe(0);
    expect(lastBind(calls)).toEqual([1, null]);
  });

  it("on a lost context, returns undefined silently", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: GlCall[] = [];
    const answers: GlAnswers = { readPixels: alphas(255, 255, 255) };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(stripModel("a", "b", "c"));
    answers.isContextLost = () => true;
    answers.getParameter = () => null;
    calls.length = 0;

    expect(player.hitTest(5, 5)).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
    expect(glWork(calls)).toBe(0);
  });

  it("rebinds the default framebuffer when a draw throws", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const answers: GlAnswers = {};
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(stripModel("a", "b", "c"));
    answers.drawArrays = () => {
      throw new Error("draw failed");
    };

    expect(() => player.hitTest(5, 5)).toThrow("draw failed");
    expect(lastBind(calls)).toEqual([1, null]);
  });

  it("specifies the storage again at parts x 1 after getContentBounds() sized the target", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const calls: GlCall[] = [];
    const { player } = newSizedPlayer(40, 20, calls, {
      readPixels: alphas(255, 255, 255),
    });
    await player.load(stripModel("a", "b", "c"));
    player.getContentBounds();
    calls.length = 0;

    expect(player.hitTest(5, 5)).toBe("c");
    const storage = calls.filter((c) => c.name === "renderbufferStorage");
    expect(storage.map((c) => c.args.slice(2))).toEqual([
      [3, 1],
      [3, 1],
    ]);
  });
});

describe("a lost WebGL context", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A player on a context `lose` and `giveBack` take away and return, as a browser does. */
  function losable(calls: GlCall[] = []) {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const answers: GlAnswers = {};
    const made = newSizedPlayer(40, 20, calls, answers);
    return {
      ...made,
      calls,
      answers,
      lose: (): Event => {
        answers.isContextLost = () => true;
        const event = new Event("webglcontextlost", { cancelable: true });
        made.canvas.dispatchEvent(event);
        return event;
      },
      giveBack: async (): Promise<void> => {
        answers.isContextLost = () => false;
        made.canvas.dispatchEvent(new Event("webglcontextrestored"));
        await settled();
      },
    };
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

  /** The quad model with a mesh part on a texture. */
  function meshModel(id = "A"): IkiModel {
    const made = quadModel();
    return {
      ...made,
      ...model(id, true),
      parts: [
        ...made.parts,
        {
          id: "mesh",
          color: [1, 1, 1, 1],
          texture: { index: 0, uv: { x: 0, y: 0, width: 1, height: 1 } },
          width: 50,
          height: 50,
          transform: { x: 0, y: 0 },
          order: 1,
          mesh: {
            vertices: [0, 0, 10, 0, 0, 10],
            uvs: [0, 0, 1, 0, 0, 1],
            indices: [0, 1, 2],
          },
        },
      ],
    };
  }

  it("asks for the context back, and draws nothing until then", async () => {
    const { player, calls, lose } = losable();
    await player.load(quadModel());
    expect(lose().defaultPrevented).toBe(true);
    calls.length = 0;
    player.renderFrame();
    expect(player.getContentBounds()).toBeUndefined();
    expect(player.hitTest(20, 10)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("makes everything again on the restored context and draws a frame with the parameters as they are", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({
      width: 1,
      height: 1,
      close: () => {},
    }));
    const { player, calls, lose, giveBack } = losable();
    await player.load(meshModel());
    player.renderFrame();
    const created = (name: string): number => count(calls, name);
    const first = ["createProgram", "createBuffer", "createTexture"].map(
      created,
    );
    expect(first).toEqual([1, 4, 1]);
    player.setParameter("A", 0.25);
    lose();
    player.setParameter("A", 0.75);
    calls.length = 0;
    await giveBack();
    expect(
      ["createProgram", "createBuffer", "createTexture"].map(created),
    ).toEqual(first);
    expect(created("drawArrays")).toBe(1);
    expect(created("drawElements")).toBe(1);
    // The handles of the lost context are not touched again.
    expect(calls.filter((c) => c.name.startsWith("delete"))).toEqual([]);
    expect(player.getParameter("A")).toBe(0.75);
  });

  it("draws again after a second loss that overtakes the first restore", async () => {
    const held = holdDecodes();
    const { player, calls, lose, giveBack } = losable();
    const loading = player.load(meshModel());
    held.release();
    await loading;
    const again = holdDecodes();
    lose();
    await giveBack();
    lose();
    await giveBack();
    calls.length = 0;
    again.release();
    await settled();
    expect(count(calls, "createTexture")).toBe(1);
    expect(count(calls, "drawElements")).toBe(1);
  });

  it("keeps a load that ends while the context is lost, and draws it once it is back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const held = holdDecodes();
    const { player, calls, lose, giveBack } = losable();
    const loading = player.load(meshModel("B"));
    lose();
    held.release();
    expect(await loading).toEqual({ failedTextures: [], superseded: false });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("WebGL context is lost"),
    );
    expect(player.getParameters().map((p) => p.id)).toEqual(["B"]);
    expect(count(calls, "createTexture")).toBe(0);
    await giveBack();
    expect(count(calls, "createTexture")).toBe(1);
    expect(count(calls, "drawElements")).toBe(1);
  });

  it("draws nothing of a model whose load ends before the browser reports the loss", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { player, calls, answers, lose, giveBack } = losable();
    await player.load(quadModel());
    answers.isContextLost = () => true;
    await player.load({ ...quadModel(), ...model("B"), parts: [] });
    calls.length = 0;
    player.renderFrame();
    expect(calls).toEqual([]);
    lose();
    await giveBack();
    expect(count(calls, "clear")).toBe(1);
    expect(count(calls, "drawArrays")).toBe(0);
    expect(player.getParameters().map((p) => p.id)).toEqual(["B"]);
  });

  it("keeps a load whose upload the loss cuts short, and lists a texture that did not decode", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("createImageBitmap", () =>
      Promise.reject(new Error("bad image")),
    );
    const { player, calls, answers, lose, giveBack } = losable();
    answers.createBuffer = () => {
      answers.isContextLost = () => true;
      return null;
    };
    expect(await player.load(meshModel("B"))).toEqual({
      failedTextures: [0],
      superseded: false,
    });
    delete answers.createBuffer;
    lose();
    calls.length = 0;
    await giveBack();
    expect(count(calls, "createBuffer")).toBe(4);
    expect(count(calls, "drawArrays")).toBe(1);
  });

  it("does not call a texture failed when the context was lost in its upload", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("createImageBitmap", async () => ({
      width: 1,
      height: 1,
      close: () => {},
    }));
    const { player, answers } = losable();
    answers.texImage2D = () => {
      answers.isContextLost = () => true;
      answers.getError = () => 1;
    };
    expect(await player.load(model("A", true))).toEqual({
      failedTextures: [],
      superseded: false,
    });
  });

  it("does not put the old model back over one loaded during the restore", async () => {
    const first = holdDecodes();
    const { player, lose, giveBack } = losable();
    const loading = player.load(meshModel("old"));
    first.release();
    await loading;
    const restoring = holdDecodes();
    lose();
    await giveBack();
    await player.load(quadModel());
    restoring.release();
    await settled();
    expect(player.getParameters().map((p) => p.id)).toEqual(["A"]);
    expect(restoring.bitmap.close).toHaveBeenCalled();
  });

  it("is ready for a load when it held no model", async () => {
    const { player, calls, lose, giveBack } = losable();
    lose();
    await giveBack();
    calls.length = 0;
    await player.load(quadModel());
    player.renderFrame();
    expect(count(calls, "drawArrays")).toBe(1);
  });

  it("reports a restore that fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { player, calls, lose, giveBack } = losable();
    await player.load(quadModel());
    lose();
    const gl = fakeGl(calls, { getProgramParameter: () => false });
    Object.assign(player, { gl });
    await giveBack();
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("WebGL context was restored"),
      expect.any(Error),
    );
  });

  it("leaves the canvas alone after destroy()", async () => {
    const { player, calls, lose, giveBack } = losable();
    await player.load(quadModel());
    player.destroy();
    calls.length = 0;
    expect(lose().defaultPrevented).toBe(false);
    await giveBack();
    expect(calls).toEqual([]);
  });
});
