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
 * call is recorded there by name and arguments.
 */
function fakeGl(calls?: GlCall[]): WebGL2RenderingContext {
  const answers: Record<string, () => unknown> = {
    getContextAttributes: () => ({ stencil: true }),
    getError: () => 0,
    getParameter: () => 4096,
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    getAttribLocation: () => 0,
  };
  return new Proxy({} as WebGL2RenderingContext, {
    get: (_, prop) => {
      if (typeof prop !== "string") return undefined;
      // An enum: NO_ERROR has to match getError's 0, the rest only exist.
      if (/^[A-Z0-9_]+$/.test(prop)) return prop === "NO_ERROR" ? 0 : 1;
      return (...args: unknown[]) => {
        calls?.push({ name: prop, args });
        return prop in answers ? answers[prop]() : {};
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
): { player: IkiPlayer; canvas: CanvasStub } {
  const canvas: CanvasStub = {
    clientWidth,
    clientHeight,
    width: 300,
    height: 150,
    getContext: () => fakeGl(calls),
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
