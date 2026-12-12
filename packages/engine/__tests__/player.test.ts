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
  return new IkiPlayer({
    getContext: () => fakeGl(),
  } as unknown as HTMLCanvasElement);
}

/** The canvas stub a host-sized player draws on: CSS size in, buffer size out. */
interface CanvasStub {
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
  const canvas: CanvasStub = {
    clientWidth,
    clientHeight,
    width: 300,
    height: 150,
    getContext: () => fakeGl(calls, answers),
  };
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

  it("a size that failed after a good one does not stand for the old size", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: GlCall[] = [];
    const answers: GlAnswers = { ...opaque };
    const { player } = newSizedPlayer(40, 20, calls, answers);
    await player.load(boxModel());
    expect(player.getContentBounds()).toBeDefined();

    // A square model asks for another size, and that one fails.
    const square = boxModel();
    square.parts[0].height = 100;
    await player.load(square);
    answers.checkFramebufferStatus = () => 0;
    expect(player.getContentBounds()).toBeUndefined();

    // Back at the first size: the storage holds the failed one, so it is specified again.
    await player.load(boxModel());
    answers.checkFramebufferStatus = () => 1;
    calls.length = 0;
    expect(player.getContentBounds()).toBeDefined();
    expect(count(calls, "renderbufferStorage")).toBe(2);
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

  it("on an incomplete framebuffer, reports and returns undefined without drawing, then retries the storage", async () => {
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

    // The failed size was not recorded, so a working target specifies it again.
    answers.checkFramebufferStatus = () => 1;
    calls.length = 0;
    expect(player.getContentBounds()).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 50,
    });
    expect(count(calls, "renderbufferStorage")).toBe(2);
    expect(count(calls, "readPixels")).toBe(1);
  });
});
