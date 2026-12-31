import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { IKI_FORMAT_VERSION, type IkiModel } from "@ikijs/format";
import { detectAlphaBbox, EDITOR_VERSION } from "@ikijs/editor";
import { PLUGIN_ENV, toolGenerator } from "../src/generator";
import { createIkiMcpServer } from "../src/server";
import { findBrowser } from "../src/render-browser";
import { autoRigFromLayers } from "../src/tools";
import { decodePng } from "../src/node-images";
import {
  writeInterior,
  writeKeyedMouth,
  writeLipParts,
  writePartsSet,
} from "./helpers/parts";
import {
  characterLandmarks,
  PINK_ON_PEACH,
  writeCharacter,
} from "./helpers/illustration-character";
import { FAR_IRIS_W, IRIS_W, writeTurnPair } from "./helpers/turn-pair";
import {
  BACKDROP,
  CROP,
  makeFixture,
  writeRedraw,
} from "./helpers/eye-set-face";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

// Write a 100x100 transparent PNG with one opaque rect (so the layer has a bbox).
async function writeLayer(
  dir: string,
  name: string,
  rect: { x: number; y: number; w: number; h: number },
): Promise<string> {
  const filePath = path.join(dir, name);
  const overlay = await sharp({
    create: {
      width: rect.w,
      height: rect.h,
      channels: 4,
      background: { r: 200, g: 120, b: 60, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: overlay, left: rect.x, top: rect.y }])
    .png()
    .toFile(filePath);
  return filePath;
}

async function writeRequiredLayers(dir: string): Promise<string[]> {
  return [
    await writeLayer(dir, "face.png", { x: 20, y: 20, w: 60, h: 60 }),
    await writeLayer(dir, "eye_L.png", { x: 30, y: 35, w: 12, h: 8 }),
    await writeLayer(dir, "eye_R.png", { x: 58, y: 35, w: 12, h: 8 }),
    await writeLayer(dir, "mouth.png", { x: 42, y: 60, w: 16, h: 8 }),
  ];
}

// The same set plus the `nose` that gates the turn solve and bangs wider than
// the face plate — the head the turn's shift targets are fractions of.
async function writeTurnLayers(dir: string): Promise<string[]> {
  return [
    ...(await writeRequiredLayers(dir)),
    await writeLayer(dir, "nose.png", { x: 46, y: 44, w: 8, h: 8 }),
    await writeLayer(dir, "hair_front.png", { x: 10, y: 25, w: 80, h: 31 }),
  ];
}

// Minimal valid model matching the shape used in tools.test.ts.
function validModel() {
  return {
    version: IKI_FORMAT_VERSION,
    name: "test-model",
    canvas: { width: 800, height: 600 },
    parameters: [{ id: "ParamA", min: -1, max: 1, default: 0 }],
    parts: [
      {
        id: "part1",
        color: [1, 1, 1, 1] as [number, number, number, number],
        width: 100,
        height: 100,
        transform: { x: 0, y: 0 },
        order: 0,
      },
    ],
  };
}

type Pair = {
  server: McpServer;
  client: Client;
  cleanup: () => Promise<void>;
};

async function createPair(): Promise<Pair> {
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const server = createIkiMcpServer();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(serverT), client.connect(clientT)]);

  const cleanup = async () => {
    await client.close();
    await server.close();
  };

  return { server, client, cleanup };
}

/** The MCP request's budget for the full cut under v8 coverage on a CI runner,
 *  inside that test's own 180 s. */
const CUT_REQUEST_TIMEOUT = 170_000;

describe("MCP server integration", () => {
  let pair: Pair | undefined;

  // Temp dirs under cwd (node_modules is gitignored) so auto-rig output paths
  // satisfy the tool's working-directory confinement; cleaned up after.
  const createdDirs: string[] = [];
  function tmpDir(): string {
    const d = fs.mkdtempSync(
      path.join(process.cwd(), "node_modules", ".iki-mcp-server-"),
    );
    createdDirs.push(d);
    return d;
  }

  afterEach(async () => {
    if (pair) {
      await pair.cleanup();
      pair = undefined;
    }
  });

  afterAll(() => {
    for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
  });

  it("validate_iki returns ok:true and text 'OK' for a valid model", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "validate_iki",
      arguments: { model: validModel() },
    });

    expect(result.structuredContent).toEqual({ ok: true });
    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toBe("OK");
  });

  it("validate_iki returns ok:false and text starting with INVALID: for invalid model", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "validate_iki",
      arguments: { model: { version: IKI_FORMAT_VERSION } },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(false);
    // Validation failure is a normal result — isError must be falsy
    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toMatch(/^INVALID:/);
  });

  it("describe_iki returns ok:true with summary for a valid model", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "describe_iki",
      arguments: { model: validModel() },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(true);
    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: true;
      summary: { name: string };
    };
    expect(sc.summary).toBeDefined();
    expect(sc.summary.name).toBe("test-model");
    // A model that records no generator has none in its summary.
    expect(sc.summary).not.toHaveProperty("generator");
  });

  it("describe_iki { modelPath } returns the patch writer's view of a written rig", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "model.iki");
    await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
      },
    });

    const result = await pair.client.callTool({
      name: "describe_iki",
      arguments: { modelPath: outPath },
    });
    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: true;
      summary: {
        faceWidth: number;
        bustScale: number;
        parts: { id: string; box: { w: number }; bustBox: { w: number } }[];
      };
    };
    expect(sc.ok).toBe(true);
    const face = sc.summary.parts.find((p) => p.id === "face")!;
    expect(sc.summary.faceWidth).toBe(face.box.w);
    expect(face.bustBox.w).toBeCloseTo(face.box.w * sc.summary.bustScale, 0);
  });

  it("describe_iki with neither or both of model and modelPath is INVALID text, not isError", async () => {
    pair = await createPair();
    for (const args of [{}, { model: validModel(), modelPath: "model.iki" }]) {
      const result = await pair.client.callTool({
        name: "describe_iki",
        arguments: args,
      });
      expect(result.isError).toBeFalsy();
      const texts = (result.content as { type: string; text: string }[]).filter(
        (c) => c.type === "text",
      );
      expect(texts[0].text).toBe("INVALID: pass model or modelPath");
    }
  });

  it("list_standard_parameters returns 43 entries under structuredContent.parameters", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "list_standard_parameters",
      arguments: {},
    });

    const sc = result.structuredContent as {
      parameters: { id: string; description: string }[];
    };
    expect(sc.parameters).toHaveLength(43);
    expect(result.isError).toBeFalsy();
  });

  it("registers auto_rig_from_layers among the server's tools", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("auto_rig_from_layers");
  });

  it("auto_rig_from_layers writes a renderable .iki and returns its path", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
      },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(true);
    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    // The path, the rig plan, then the fold report, then the physics report.
    const [first, plan, ...tail] = texts[0].text.split("\n");
    expect(first).toBe(outPath);
    expect(plan).toMatch(/^RIGPLAN: turn\.amount=/);
    const folds = tail.filter((line) => /^FOLDS?[ :]/.test(line));
    const physics = tail.filter((line) => /^PHYSICS[ :]/.test(line));
    expect(tail).toEqual([...folds, ...physics]);
    expect(folds.length).toBeGreaterThan(0);
    // The required layers have no hair_front, so the rig has no physics.
    expect(physics).toEqual(["PHYSICS: no rigs"]);
    expect(fs.existsSync(outPath)).toBe(true);
  });

  it("auto_rig_from_layers records itself, the rigger and the plugin of IKI_PLUGIN as the model's generator, which describe_iki shows; the function alone records none", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const layers = (await writeRequiredLayers(dir)).map((p) => ({ path: p }));
    const mcp = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"),
    ) as { version: string };
    const generator = {
      tool: `@ikijs/mcp@${mcp.version}`,
      rigger: `@ikijs/editor@${EDITOR_VERSION}`,
    };
    const rig = async (name: string, plugin: string | undefined) => {
      if (plugin === undefined) vi.stubEnv(PLUGIN_ENV, "");
      else vi.stubEnv(PLUGIN_ENV, plugin);
      const outputPath = path.join(dir, name);
      const result = await pair!.client.callTool({
        name: "auto_rig_from_layers",
        arguments: { layers, outputPath, generator: { tool: "forged" } },
      });
      return { outputPath, result };
    };
    try {
      const bare = await rig("bare.iki", undefined);
      const read = (file: string) =>
        JSON.parse(fs.readFileSync(file, "utf8")) as IkiModel;
      expect(read(bare.outputPath).generator).toEqual(generator);

      const named = await rig("named.iki", "iki@0.59.4");
      const stamped = { ...generator, plugin: "iki@0.59.4" };
      expect(read(named.outputPath).generator).toEqual(stamped);
      const described = await pair.client.callTool({
        name: "describe_iki",
        arguments: { modelPath: named.outputPath },
      });
      expect(
        (described.structuredContent as { summary: { generator: unknown } })
          .summary.generator,
      ).toEqual(stamped);

      // A value that is no label refuses the rig and writes nothing.
      const bad = await rig("bad.iki", "iki\n0.59.4");
      expect(bad.result.isError).toBeFalsy();
      expect((bad.result.content as { text: string }[])[0].text).toMatch(
        /^INVALID: the IKI_PLUGIN environment variable is no label/,
      );
      expect(fs.existsSync(bad.outputPath)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }

    // The library call stamps nothing of its own: same layers, same bytes
    // whatever the release.
    const plain = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "plain.iki"),
    });
    if (!plain.ok) throw new Error(plain.error);
    expect(JSON.parse(fs.readFileSync(plain.path, "utf8"))).not.toHaveProperty(
      "generator",
    );
    const refused = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "refused.iki"),
      generator: { tool: "" },
    });
    expect(refused).toEqual({
      ok: false,
      error: "generator.tool must be a non-empty string",
    });
  }, 120_000);

  it("auto_rig_from_layers writes the name, the AI models and the owner's notes it is given, and refuses a bad one", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const layers = (await writeRequiredLayers(dir)).map((p) => ({ path: p }));
    const outputPath = path.join(dir, "said.iki");
    const call = (inputs: Record<string, unknown>) =>
      pair!.client.callTool({
        name: "auto_rig_from_layers",
        arguments: { layers, outputPath, ...inputs },
      });
    const textOf = (r: Awaited<ReturnType<typeof call>>) =>
      (r.content as { text: string }[])[0].text;

    for (const [inputs, message] of [
      [{ name: " " }, "INVALID: name must be a non-blank string"],
      [
        { models: { agent: "" } },
        "INVALID: generator.models.agent must be a non-empty string",
      ],
      [
        { meta: { source: "example.com" } },
        "INVALID: meta.source must be an http or https address, with no user name or password",
      ],
    ] as const) {
      expect(textOf(await call(inputs))).toBe(message);
    }
    // A misspelt key is refused, not dropped.
    for (const inputs of [{ models: { image: "x" } }, { meta: { by: "x" } }]) {
      expect((await call(inputs)).isError).toBe(true);
    }
    expect(fs.existsSync(outputPath)).toBe(false);

    const models = { layers: "gemini-nano-banana-3", agent: "claude-opus-5-6" };
    const meta = { author: "Someone", created: "2026-12-31" };
    expect((await call({ name: "Ash", models, meta })).isError).toBeFalsy();
    const model = JSON.parse(fs.readFileSync(outputPath, "utf8")) as IkiModel;
    expect(Object.keys(model).slice(0, 4)).toEqual([
      "version",
      "name",
      "generator",
      "meta",
    ]);
    expect(model.name).toBe("Ash");
    expect(model.generator).toEqual({ ...toolGenerator(), models });
    const described = await pair.client.callTool({
      name: "describe_iki",
      arguments: { modelPath: outputPath },
    });
    expect(described.structuredContent).toMatchObject({
      summary: { name: "Ash", generator: { models }, meta },
    });
  }, 120_000);

  it("auto_rig_from_layers prints the HAIRSIDE lines of a set with side locks after the fold and physics lines", async () => {
    pair = await createPair();
    const partsDir = tmpDir();
    await writePartsSet(partsDir);
    const outDir = tmpDir();
    const composed = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir },
    });
    const { layers } = composed.structuredContent as {
      layers: { path: string }[];
    };
    const outPath = path.join(outDir, "model.iki");
    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: layers.map((l) => ({ path: l.path })),
        outputPath: outPath,
      },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(true);
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    const [first, plan, ...tail] = texts[0].text.split("\n");
    expect(first).toBe(outPath);
    expect(plan).toMatch(/^RIGPLAN: turn\.amount=/);
    const folds = tail.filter((line) => /^FOLDS?[ :]/.test(line));
    const physics = tail.filter((line) => /^PHYSICS[ :]/.test(line));
    const hairSide = tail.filter((line) => /^HAIRSIDE[ :]/.test(line));
    expect(tail).toEqual([...folds, ...physics, ...hairSide]);
    expect(folds.length).toBeGreaterThan(0);
    expect(hairSide.length).toBeGreaterThan(0);
    expect(hairSide[0]).toMatch(/^HAIRSIDE cover hair_side_R: /);
    expect(hairSide.some((line) => / hair_side_L: /.test(line))).toBe(true);
  }, 120_000);

  it("auto_rig_from_layers lists customParts in its schema and prints the CUSTOM lines after the HAIRSIDE lines, the CUSTOM GATE line last", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const rigTool = tools.find((t) => t.name === "auto_rig_from_layers")!;
    expect(Object.keys(rigTool.inputSchema.properties!)).toContain(
      "customParts",
    );
    const entry = (
      rigTool.inputSchema.properties!.customParts as {
        items: { properties: Record<string, unknown> };
      }
    ).items;
    expect(Object.keys(entry.properties)).toContain("occlusion");

    const partsDir = tmpDir();
    await writePartsSet(partsDir);
    const outDir = tmpDir();
    const composed = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir },
    });
    const { layers } = composed.structuredContent as {
      layers: { path: string }[];
    };
    const face = await decodePng(
      layers.find((l) => l.path.endsWith("face.png"))!.path,
    );
    const faceBox = detectAlphaBbox(face.rgba, face.width, face.height)!;
    // A tail hanging from the face's centre, so the tie is inside both boxes.
    const tie = [
      Math.round(faceBox.x + faceBox.w / 2),
      Math.round(faceBox.y + faceBox.h / 2),
    ];
    const tailPath = path.join(outDir, "tail.png");
    await sharp({
      create: {
        width: face.width,
        height: face.height,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: {
              width: 80,
              height: 160,
              channels: 4,
              background: { r: 40, g: 90, b: 200, alpha: 1 },
            },
          })
            .png()
            .toBuffer(),
          left: tie[0] - 40,
          top: tie[1] - 20,
        },
      ])
      .png()
      .toFile(tailPath);
    const outPath = path.join(outDir, "model.iki");
    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: layers.map((l) => ({ path: l.path })),
        outputPath: outPath,
        customParts: [
          {
            id: "tail",
            path: tailPath,
            anchor: "face",
            tie,
            after: "hair_front",
            occlusion: {
              by: ["hair_front", "face"],
              parameter: "ParamAngleX",
              stops: [
                { value: 5, amount: 0 },
                { value: 15, amount: 1 },
              ],
            },
          },
        ],
      },
    });
    const sc = result.structuredContent as {
      ok: boolean;
      error?: string;
      customParts?: { parts: { id: string }[] };
    };
    expect(sc.error).toBeUndefined();
    expect(sc.ok).toBe(true);
    expect(sc.customParts!.parts.map((p) => p.id)).toEqual(["tail"]);
    const lines = (
      result.content as { type: string; text: string }[]
    )[0].text.split("\n");
    expect(lines.at(-1)).toMatch(/^CUSTOM GATE (pass|FAIL: )/);
    const partLine = lines.findIndex((l) => /^CUSTOM tail: /.test(l));
    expect(lines[partLine]).toMatch(
      /, hidden by hair_front,face on ParamAngleX at 5:0 15:1$/,
    );
    expect(lines.findLastIndex((l) => /^HAIRSIDE[ :]/.test(l))).toBe(
      partLine - 1,
    );
    // Then the gate's lines, nothing else, to the end.
    expect(
      lines
        .slice(partLine + 1, -1)
        .every((l) =>
          /^CUSTOM tail (FOLDS|TIE|SLIDE|EXPOSED|HIDDEN|TIP)/.test(l),
        ),
    ).toBe(true);
    // HIDDEN follows EXPOSED and reports the declared occlusion.
    const exposedAt = lines.findIndex((l) => /^CUSTOM tail EXPOSED/.test(l));
    expect(lines[exposedAt + 1]).toMatch(
      /^CUSTOM tail HIDDEN: hidden by hair_front,face on ParamAngleX, cover from .*\(reported, no limit\)$/,
    );
    const gate = (sc as unknown as { customParts: { gate: { ok: boolean } } })
      .customParts.gate;
    expect(lines.at(-1) === "CUSTOM GATE pass").toBe(gate.ok);
  }, 120_000);

  it("auto_rig_from_layers lists bakes in its schema and prints the BAKE lines after the CUSTOM lines, before the gate's", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const rigTool = tools.find((t) => t.name === "auto_rig_from_layers")!;
    expect(Object.keys(rigTool.inputSchema.properties!)).toContain("bakes");

    const partsDir = tmpDir();
    await writePartsSet(partsDir);
    const outDir = tmpDir();
    const composed = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir },
    });
    const { layers } = composed.structuredContent as {
      layers: { path: string }[];
    };
    const face = await decodePng(
      layers.find((l) => l.path.endsWith("face.png"))!.path,
    );
    const faceBox = detectAlphaBbox(face.rgba, face.width, face.height)!;
    const tie = [
      Math.round(faceBox.x + faceBox.w / 2),
      Math.round(faceBox.y + faceBox.h / 2),
    ];
    const tailPath = path.join(outDir, "tail.png");
    await sharp({
      create: {
        width: face.width,
        height: face.height,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: {
              width: 80,
              height: 160,
              channels: 4,
              background: { r: 40, g: 90, b: 200, alpha: 1 },
            },
          })
            .png()
            .toBuffer(),
          left: tie[0] - 40,
          top: tie[1] - 20,
        },
      ])
      .png()
      .toFile(tailPath);
    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: layers.map((l) => ({ path: l.path })),
        outputPath: path.join(outDir, "model.iki"),
        customParts: [
          {
            id: "tail",
            path: tailPath,
            anchor: "face",
            tie,
            after: "hair_front",
          },
        ],
        bakes: {
          targets: [
            {
              param: "ParamAngleX",
              parts: ["tail"],
              grid: { cols: 1, rows: 1 },
              stops: {
                "30": [
                  [4, 0],
                  [4, 0],
                  [4, 0],
                  [4, 0],
                ],
              },
            },
          ],
        },
      },
    });
    const sc = result.structuredContent as {
      ok: boolean;
      error?: string;
      bakes?: { part: string; errorPx: number }[];
    };
    expect(sc.error).toBeUndefined();
    expect(sc.bakes!.map((b) => b.part)).toEqual(["tail"]);
    const lines = (
      result.content as { type: string; text: string }[]
    )[0].text.split("\n");
    const bake = lines.findIndex((l) => /^BAKE /.test(l));
    expect(lines[bake]).toMatch(
      /^BAKE tail ParamAngleX: \d+ vertices, stops 30, error 0(\.\d+)? px$/,
    );
    expect(lines[bake - 1]).toMatch(/^CUSTOM tail: /);
    expect(lines[bake + 1]).toMatch(/^CUSTOM tail FOLDS: /);
    expect(lines.at(-1)).toMatch(/^CUSTOM GATE (pass|FAIL: )/);
    expect(lines.some((l) => /^CUSTOM tail TIP ParamAngleX: /.test(l))).toBe(
      true,
    );
  }, 120_000);

  it("lists extraParameters in both generator tools' schemas, refuses a bad entry as INVALID and prints a role part's BAKE line", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    for (const name of ["auto_rig_from_layers", "render_rig_plan_ladder"]) {
      const tool = tools.find((t) => t.name === name)!;
      expect(Object.keys(tool.inputSchema.properties!)).toContain(
        "extraParameters",
      );
    }
    const dir = tmpDir();
    const paths = await writeTurnLayers(dir);
    const layers = paths.map((p) => ({ path: p }));
    const bad = path.join(dir, "bad.iki");
    const refused = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: bad,
        extraParameters: [
          { id: "ParamAngleX", name: "X", min: 0, max: 1, default: 0 },
        ],
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(
      (refused.content as { type: string; text: string }[])[0].text,
    ).toMatch(/^INVALID: extraParameters\[0\]/);
    expect(fs.existsSync(bad)).toBe(false);

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: path.join(dir, "model.iki"),
        extraParameters: [
          { id: "ParamLift", name: "Lift", min: -1, max: 1, default: 0 },
        ],
        bakes: {
          targets: [
            {
              param: "ParamLift",
              parts: ["hair_front"],
              grid: { cols: 1, rows: 1 },
              stops: {
                "1": [
                  [2, 0],
                  [2, 0],
                  [2, 0],
                  [2, 0],
                ],
              },
            },
          ],
        },
      },
    });
    expect(result.isError).toBeFalsy();
    const lines = (
      result.content as { type: string; text: string }[]
    )[0].text.split("\n");
    expect(
      lines.some((l) =>
        /^BAKE hair_front ParamLift: \d+ vertices, stops 1, error 0(\.\d+)? px$/.test(
          l,
        ),
      ),
    ).toBe(true);
  }, 120_000);

  it("lists extraPhysics in both generator tools' schemas, refuses a bad entry as INVALID, hands an unknown nested key to the rig and prints an accepted spring's PHYSICS line", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    for (const name of ["auto_rig_from_layers", "render_rig_plan_ladder"]) {
      const tool = tools.find((t) => t.name === name)!;
      expect(Object.keys(tool.inputSchema.properties!)).toContain(
        "extraPhysics",
      );
    }
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const spring = (extra: Record<string, unknown> = {}) => ({
      id: "liftLag",
      inputs: [{ parameter: "ParamAngleX", weight: 1, mode: "lag" }],
      output: { parameter: "ParamLift", scale: 1 },
      mass: 1,
      stiffness: 34,
      damping: 3.6,
      ...extra,
    });
    const extraParameters = [
      { id: "ParamLift", name: "Lift", min: -1, max: 1, default: 0 },
    ];
    const call = async (name: string, extraPhysics: unknown[]) => {
      const out = path.join(dir, name);
      const r = await pair!.client.callTool({
        name: "auto_rig_from_layers",
        arguments: { layers, outputPath: out, extraParameters, extraPhysics },
      });
      expect(r.isError).toBeFalsy();
      return {
        out,
        text: (r.content as { type: string; text: string }[])[0].text,
      };
    };

    const bad = await call("bad.iki", [
      spring({ output: { parameter: "ParamAngleX", scale: 1 } }),
    ]);
    expect(bad.text).toMatch(/^INVALID: extraPhysics\[0\]/);
    expect(fs.existsSync(bad.out)).toBe(false);

    const nested = await call("nested.iki", [
      spring({ output: { parameter: "ParamLift", scale: 1, extra: 1 } }),
    ]);
    expect(nested.text).toMatch(/^INVALID: extraPhysics\[0\]\.output\.extra/);
    expect(fs.existsSync(nested.out)).toBe(false);

    const ok = await call("spring.iki", [spring()]);
    expect(ok.text).not.toMatch(/^INVALID/);
    const lines = ok.text.split("\n").filter((l) => l.startsWith("PHYSICS"));
    expect(lines[lines.length - 1]).toMatch(
      /^PHYSICS (ok|frozen) liftLag ParamAngleX -> ParamLift:/,
    );
    expect(lines.length).toBeGreaterThan(1);
  }, 120_000);

  it("lists extraExpressions, extraMotions and extraLoops in both generator tools' schemas, refuses a bad entry as INVALID, hands an unknown clip key to the rig and writes what describe_iki lists", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    for (const name of ["auto_rig_from_layers", "render_rig_plan_ladder"]) {
      const tool = tools.find((t) => t.name === name)!;
      expect(Object.keys(tool.inputSchema.properties!)).toEqual(
        expect.arrayContaining([
          "extraExpressions",
          "extraMotions",
          "extraLoops",
        ]),
      );
    }
    const dir = tmpDir();
    const layers = (await writeRequiredLayers(dir)).map((p) => ({ path: p }));
    const call = async (name: string, extra: Record<string, unknown>) => {
      const out = path.join(dir, name);
      const r = await pair!.client.callTool({
        name: "auto_rig_from_layers",
        arguments: { layers, outputPath: out, ...extra },
      });
      expect(r.isError).toBeFalsy();
      return {
        out,
        text: (r.content as { type: string; text: string }[])[0].text,
      };
    };
    const clip = (extra: Record<string, unknown> = {}) => ({
      description: "Glances aside and back.",
      duration: 1,
      curves: [
        {
          parameter: "ParamAngleX",
          keys: [
            [0, 0],
            [0.5, 10],
            [1, 0],
          ],
        },
      ],
      ...extra,
    });

    const bad = await call("bad.iki", {
      extraExpressions: [
        { id: "smile", parameters: [{ parameter: "ParamNope", value: 1 }] },
      ],
    });
    expect(bad.text).toMatch(
      /^INVALID: extraExpressions\[0\]\.parameters\[0\]\.parameter/,
    );
    expect(fs.existsSync(bad.out)).toBe(false);

    const nested = await call("nested.iki", {
      extraMotions: { Glance: [clip({ speed: 2 })] },
    });
    expect(nested.text).toMatch(/^INVALID: extraMotions\["Glance"\]\[0\]/);
    expect(nested.text).toContain("speed");
    expect(fs.existsSync(nested.out)).toBe(false);

    const ok = await call("model.iki", {
      extraExpressions: [
        {
          id: "smile",
          parameters: [{ parameter: "ParamMouthForm", value: 0.5 }],
        },
        {
          id: "wink",
          description: "A playful wink: teasing, a shared secret.",
          parameters: [
            { parameter: "ParamEyeLOpen", value: 0, blend: "multiply" },
          ],
        },
      ],
      extraMotions: { Glance: [clip()] },
      extraLoops: { Sway: [clip()] },
    });
    expect(ok.text).not.toMatch(/^INVALID/);
    const model = JSON.parse(fs.readFileSync(ok.out, "utf8")) as IkiModel;
    expect(
      model.expressions!.find((e) => e.id === "smile")!.parameters,
    ).toContainEqual({ parameter: "ParamMouthForm", value: 0.5 });

    const described = await pair.client.callTool({
      name: "describe_iki",
      arguments: { modelPath: ok.out },
    });
    const summary = (
      described.structuredContent as {
        summary: {
          expressions: { id: string }[];
          motions: Record<string, string[]>;
          loops: Record<string, { parameters: string[] }>;
        };
      }
    ).summary;
    expect(summary.expressions.map((e) => e.id)).toContain("wink");
    expect(summary.motions.Glance).toEqual(["Glances aside and back."]);
    expect(summary.loops.Sway.parameters).toEqual(["ParamAngleX"]);
  }, 120_000);

  it("auto_rig_from_layers keeps an extraMotions group named __proto__ as an own key of the written model's motions", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const out = path.join(dir, "model.iki");
    const args = JSON.parse(
      JSON.stringify({
        layers: (await writeRequiredLayers(dir)).map((p) => ({ path: p })),
        outputPath: out,
      }).replace(
        /}$/,
        ',"extraMotions":{"__proto__":[{"description":"Glances aside and back.","duration":1,"curves":[{"parameter":"ParamAngleX","keys":[[0,0],[0.5,10],[1,0]]}]}]}}',
      ),
    ) as Record<string, unknown>;
    expect(Object.hasOwn(args.extraMotions as object, "__proto__")).toBe(true);
    const r = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: args,
    });
    expect((r.content as { type: string; text: string }[])[0].text).not.toMatch(
      /^INVALID/,
    );
    const model = JSON.parse(fs.readFileSync(out, "utf8")) as IkiModel;
    expect(Object.hasOwn(model.motions!, "__proto__")).toBe(true);
  }, 120_000);

  it("auto_rig_from_layers hands an unknown customParts key to the rig, which refuses it as INVALID: customParts[0]… naming the keys", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "model.iki");
    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
        customParts: [
          {
            id: "tail",
            path: await writeLayer(dir, "tail.png", {
              x: 60,
              y: 30,
              w: 30,
              h: 40,
            }),
            anchor: "face",
            tie: [70, 40],
            after: "face",
            deformr: "headDeformer",
          },
        ],
      },
    });
    expect(result.isError).toBeFalsy();
    const text = (result.content as { type: string; text: string }[])[0].text;
    expect(text).toMatch(/^INVALID: customParts\[0\]/);
    expect(text).toContain("deformr");
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("auto_rig_from_layers lists closedMouth in its schema and prints the CLOSEDMOUTH and MOUTHINK lines right after the RIGPLAN line", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const rigTool = tools.find((t) => t.name === "auto_rig_from_layers")!;
    expect(Object.keys(rigTool.inputSchema.properties!)).toContain(
      "closedMouth",
    );

    const dir = tmpDir();
    const layers = [
      ...(await writeRequiredLayers(dir)).slice(0, 3),
      await writeLayer(dir, "lip_upper.png", { x: 40, y: 56, w: 20, h: 3 }),
      await writeLayer(dir, "mouth_inner.png", { x: 40, y: 59, w: 20, h: 8 }),
      await writeLayer(dir, "lip_lower.png", { x: 40, y: 67, w: 20, h: 3 }),
    ].map((p) => ({ path: p }));
    // An opaque dark block on each corner, where lip_upper lands at rest.
    const ink = Buffer.alloc(100 * 100 * 4);
    for (let y = 59; y <= 62; y++) {
      for (const x of [40, 41, 42, 57, 58, 59])
        Buffer.from([20, 10, 30, 255]).copy(ink, (y * 100 + x) * 4);
    }
    const inkPath = path.join(dir, "mouth_ink.png");
    await sharp(ink, { raw: { width: 100, height: 100, channels: 4 } })
      .png()
      .toFile(inkPath);
    const line = [
      [40, 61],
      [50, 63],
      [60, 61],
    ];
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: outPath,
        closedMouth: { line, inkPath },
      },
    });
    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: boolean;
      closedMouth: { span: number[] };
      mouthInk: { painted: number; covered: number; inkPixels: number };
    };
    expect(sc.ok).toBe(true);
    const [first, plan, closed, inked, ...tail] = (
      result.content as { type: string; text: string }[]
    )[0].text.split("\n");
    expect(first).toBe(outPath);
    expect(plan).toMatch(/^RIGPLAN: /);
    expect(closed).toMatch(
      /^CLOSEDMOUTH: span x 40\.5\.\.59\.5, ends moved \+3\.15 \+3\.15 px down \(held at every MouthOpen stop\), curvature 0\.55 px \(eased out by MouthOpen 0\.3\)$/,
    );
    expect(inked).toBe(
      `MOUTHINK: painted ${sc.mouthInk.painted} texels, ${sc.mouthInk.covered} of 24 ink px covered`,
    );
    expect(sc.mouthInk.painted).toBeGreaterThan(0);
    expect(tail[0]).toMatch(/^FOLDS?[ :]/);

    // An unknown key crosses the schema and the tool refuses it.
    fs.rmSync(outPath);
    const refused = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: outPath,
        closedMouth: { line, inkpath: inkPath },
      },
    });
    expect(refused.isError).toBeFalsy();
    expect((refused.content as { type: string; text: string }[])[0].text).toBe(
      "INVALID: closedMouth.inkpath is not one of line, inkPath",
    );
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("auto_rig_from_layers lists drawnArms in its schema and refuses a side without its arm layer as INVALID: drawnArms…, writing nothing", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const rigTool = tools.find((t) => t.name === "auto_rig_from_layers")!;
    expect(Object.keys(rigTool.inputSchema.properties!)).toContain("drawnArms");
    expect(rigTool.description).toContain("DRAWNARMS");

    const dir = tmpDir();
    const layers = (await writeRequiredLayers(dir)).map((p) => ({ path: p }));
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: outPath,
        drawnArms: { R: { shoulder: [50, 80] } },
      },
    });
    expect(result.isError).toBeFalsy();
    expect(
      (result.content as { type: string; text: string }[])[0].text,
    ).toMatch(/^INVALID: drawnArms\.R/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("auto_rig_from_layers lists eyeSets in its schema and prints one EYESET line per set after the RIGPLAN line", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const rigTool = tools.find((t) => t.name === "auto_rig_from_layers")!;
    expect(Object.keys(rigTool.inputSchema.properties!)).toContain("eyeSets");
    expect(rigTool.description).toContain("EYESET");

    const dir = tmpDir();
    const layers = (await writeRequiredLayers(dir)).map((p) => ({ path: p }));
    const draw = (name: string, x: number) =>
      writeLayer(dir, name, { x, y: 33, w: 16, h: 12 });
    const eyeSets = [
      {
        expression: "squeeze",
        eyes: {
          L: await draw("sq_L.png", 28),
          R: await draw("sq_R.png", 56),
        },
      },
    ];
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: { layers, outputPath: outPath, eyeSets },
    });
    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: boolean;
      eyeSets: { expression: string; parts: string[] }[];
    };
    expect(sc.ok).toBe(true);
    expect(sc.eyeSets.map((e) => e.expression)).toEqual(["squeeze"]);
    const [first, plan, eyeset, ...tail] = (
      result.content as { type: string; text: string }[]
    )[0].text.split("\n");
    expect(first).toBe(outPath);
    expect(plan).toMatch(/^RIGPLAN: /);
    expect(eyeset).toMatch(
      /^EYESET squeeze: parameter ParamEyeSetSqueeze, parts eyes_squeeze_L,eyes_squeeze_R, eyes L 27,32 18x14 R 55,32 18x14, eye lattice grew L left \S+ right \S+ up \S+ down \S+ R left /,
    );
    expect(tail[0]).toMatch(/^FOLDS?[ :]/);

    // An entry the rig refuses comes back as INVALID with its path.
    fs.rmSync(outPath);
    const refused = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: outPath,
        eyeSets: [{ ...eyeSets[0], expression: "shy" }],
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(
      (refused.content as { type: string; text: string }[])[0].text,
    ).toMatch(
      /^INVALID: eyeSets\[0\]\.expression "shy" is not an expression of this model/,
    );
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("auto_rig_from_layers accepts quantizeColors through the tool schema", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
        quantizeColors: 16,
      },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(true);
    expect(result.isError).toBeFalsy();
    expect(fs.existsSync(outPath)).toBe(true);
  });

  it("auto_rig_from_layers accepts turnTargets through the tool schema", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeTurnLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
        turnTargets: { eyeShift: 0.1 },
      },
    });

    const sc = result.structuredContent as {
      ok: boolean;
      turn?: { achieved: { eyeShift: number } };
    };
    expect(sc.ok).toBe(true);
    expect(result.isError).toBeFalsy();
    // The target reached the solver, not just the schema.
    expect(sc.turn!.achieved.eyeShift).toBeCloseTo(0.1, 2);
  });

  it("auto_rig_from_layers accepts patches through the tool schema and prints a PATCH line per op between the path and the folds", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeTurnLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
        patches: [
          {
            target: "eyeWarp_R",
            at: { ParamAngleY: 0, ParamAngleX: -30 },
            region: { role: "eye_R", x: [0, 1], y: [0, 1] },
            by: { dx: 0.05, dy: 0 },
            why: "far eye a little out",
          },
          {
            target: "face",
            at: { ParamAngleX: -30 },
            region: { role: "face", x: [0, 0.5], y: [0, 1] },
            by: { dx: 0, dy: 0.01 },
          },
        ],
      },
    });

    const sc = result.structuredContent as {
      ok: boolean;
      patches?: { moved: number }[];
    };
    expect(sc.ok).toBe(true);
    expect(result.isError).toBeFalsy();
    expect(sc.patches).toHaveLength(2);
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    const [first, plan, grid, part, ...tail] = texts[0].text.split("\n");
    expect(first).toBe(outPath);
    expect(plan).toMatch(/^RIGPLAN: /);
    // `at` sorted by parameter id, whatever order it was passed in; the
    // moves are face widths of the 62 px face crop (the 60 px rect and the
    // alpha bbox's 1 px margin each side).
    expect(grid).toMatch(
      /^PATCH 0 eyeWarp_R at ParamAngleX=-30 ParamAngleY=0: [1-9]\d* of \d+ points \(cols \d+-\d+, rows \d+-\d+\), largest move 3\.1 model px$/,
    );
    expect(part).toMatch(
      /^PATCH 1 face at ParamAngleX=-30: [1-9]\d* of \d+ points \(vertices\), largest move 0\.6 model px$/,
    );
    const folds = tail.filter((line) => /^FOLDS?[ :]/.test(line));
    const physics = tail.filter((line) => /^PHYSICS[ :]/.test(line));
    expect(tail).toEqual([...folds, ...physics]);
    expect(folds.length).toBeGreaterThan(0);
    expect(physics.length).toBeGreaterThan(0);
  });

  it("auto_rig_from_layers lets an unknown patch key through the tool schema to the rig, which refuses it as INVALID: patches[0].<key> (not isError)", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeTurnLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
        patches: [
          {
            target: "eyeWarp_R",
            at: { ParamAngleX: -30, ParamAngleY: 0 },
            region: { role: "eye_R", x: [0, 1], y: [0, 1] },
            by: { dx: 0.05, dy: 0 },
            foo: 1,
          },
        ],
      },
    });

    const sc = result.structuredContent as { ok: boolean; error?: string };
    expect(sc.ok).toBe(false);
    expect(result.isError).toBeFalsy();
    expect(sc.error).toMatch(/^patches\[0\]\.foo /);
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    // The refusal lists the keys an op takes.
    expect(texts[0].text).toMatch(
      /^INVALID: patches\[0\]\.foo is not one of target, at, region, by, falloff, why$/,
    );
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("auto_rig_from_layers returns ok:false + INVALID: (not isError) for a bad path", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    paths[0] = path.join(dir, "missing.png");

    const result = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers: paths.map((p) => ({ path: p })),
        outputPath: path.join(dir, "model.iki"),
      },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(false);
    // Expected caller-input failure is a normal result, NOT a protocol error.
    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toMatch(/^INVALID:/);
  });

  it("auto_rig_from_layers leaves a malformed turnTargets, rigPlan or patches op to the tool schema, which the SDK answers with isError", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));

    const cases = [
      ["turnTargets", null],
      ["turnTargets", []],
      ["turnTargets", { eyeShift: "0.1" }],
      ["rigPlan", null],
      ["rigPlan", []],
      ["rigPlan", { turn: { amount: "1" } }],
      [
        "patches",
        [
          {
            target: "eyeWarp_R",
            at: { ParamAngleX: -30, ParamAngleY: 0 },
            region: { role: "eye_R", x: [0, 1], y: [0, 1] },
            by: { dx: "1", dy: 0 },
          },
        ],
      ],
      [
        "patches",
        [
          {
            target: "eyeWarp_R",
            at: { ParamAngleX: -30, ParamAngleY: 0 },
            region: { role: "eye_R", x: [0, 0.5, 1], y: [0, 1] },
            by: { dx: 0.05, dy: 0 },
          },
        ],
      ],
    ] as const;
    for (const [i, [field, value]] of cases.entries()) {
      const outPath = path.join(dir, `malformed-${i}.iki`);
      const result = await pair.client.callTool({
        name: "auto_rig_from_layers",
        arguments: { layers, outputPath: outPath, [field]: value },
      });

      // The README documents this split: the schema refuses a non-object or a
      // named field that is not a number before the handler runs, so there is
      // no `INVALID:` result to return.
      expect(result.isError, `${field}: ${JSON.stringify(value)}`).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      const texts = (result.content as { type: string; text: string }[]).filter(
        (c) => c.type === "text",
      );
      expect(texts[0].text).toMatch(/Input validation error/);
      expect(texts[0].text).toContain(field);
      expect(fs.existsSync(outPath)).toBe(false);
    }
  });

  it("registers compose_layers_from_parts, measure_layers, measure_turn_reference and render_poses among the server's tools", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("compose_layers_from_parts");
    expect(names).toContain("measure_layers");
    expect(names).toContain("measure_turn_reference");
    expect(names).toContain("render_poses");
    expect(names).toContain("describe_rig_plan");
  });

  it("no tool's input schema uses the array-form `items` draft 2020-12 forbids", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const tuples: string[] = [];
    const walk = (node: unknown, at: string): void => {
      if (Array.isArray(node)) {
        node.forEach((n, i) => walk(n, `${at}[${i}]`));
      } else if (node !== null && typeof node === "object") {
        for (const [k, v] of Object.entries(node)) {
          if (k === "items" && Array.isArray(v)) tuples.push(`${at}.items`);
          walk(v, `${at}.${k}`);
        }
      }
    };
    for (const t of tools) walk(t.inputSchema, t.name);
    expect(tuples).toEqual([]);
  });

  it("describe_rig_plan lists the rig plan's fields", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "describe_rig_plan",
      arguments: {},
    });
    const sc = result.structuredContent as { fields: { path: string }[] };
    expect(sc.fields.map((f) => f.path)).toEqual([
      "turn.amount",
      "turn.angle",
      "turn.featureLead",
      "turn.eyeForeshorten",
      "turn.noseLead",
      "turn.farEar",
      "nod.angle",
      "hair.follow",
      "hair.outlineFollow",
      "hair.crown",
      "hair.surface",
      "hair.sway",
      "eyes.blink",
      "body.angle",
      "legs.sway",
    ]);
  });

  it("auto_rig_from_layers refuses the removed style as INVALID, not drops it, and prints a RIGPLAN line for a rig", async () => {
    pair = await createPair();
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const text = (r: { content: unknown }) =>
      (r.content as { type: string; text: string }[])[0].text;

    const refused = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: path.join(dir, "style.iki"),
        style: { turn: 1 },
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(text(refused)).toMatch(
      /^INVALID: style was removed: pass rigPlan — style\.turn is rigPlan\.turn\.amount/,
    );
    expect(fs.existsSync(path.join(dir, "style.iki"))).toBe(false);

    const rigged = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: { layers, outputPath: path.join(dir, "plan.iki") },
    });
    expect(text(rigged).split("\n")[1]).toMatch(/^RIGPLAN: turn\.amount=/);
    const sc = rigged.structuredContent as {
      rigPlan: { effective: Record<string, number> };
    };
    expect(sc.rigPlan.effective["turn.amount"]).toBeGreaterThan(0);

    const { tools } = await pair.client.listTools();
    const schema = tools.find((t) => t.name === "auto_rig_from_layers")
      ?.inputSchema as {
      properties: {
        rigPlan: {
          properties: Record<
            "hair" | "body",
            { properties: Record<string, unknown> }
          >;
        };
      };
    };
    expect(
      Object.keys(schema.properties.rigPlan.properties.hair.properties),
    ).toContain("surface");
    expect(
      Object.keys(schema.properties.rigPlan.properties.body.properties),
    ).toEqual(["angle"]);

    const surfaced = await pair.client.callTool({
      name: "auto_rig_from_layers",
      arguments: {
        layers,
        outputPath: path.join(dir, "surface.iki"),
        rigPlan: { hair: { surface: 0.5 } },
      },
    });
    const requested = (
      surfaced.structuredContent as {
        rigPlan: { requested: { hair: { surface: number } } };
      }
    ).rigPlan.requested;
    expect(requested.hair.surface).toBe(0.5);
  });

  it("probe_rig is registered and answers one batched call", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    expect(tools.map((t) => t.name)).toContain("probe_rig");
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(
      modelPath,
      JSON.stringify({
        version: 1,
        name: "t",
        canvas: { width: 400, height: 400 },
        parameters: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }],
        parts: [
          {
            id: "tail",
            color: [1, 1, 1, 1],
            width: 200,
            height: 200,
            transform: { x: 0, y: 0 },
            order: 0,
          },
        ],
      }),
    );
    const result = await pair.client.callTool({
      name: "probe_rig",
      arguments: {
        modelPath,
        queries: [
          { op: "land", part: "tail", points: [[200, 200]] },
          {
            op: "displacement",
            part: "tail",
            points: [
              [200, 200],
              [5, 5],
            ],
          },
        ],
      },
    });
    expect(result.isError).toBeFalsy();
    const [text] = result.content as { type: string; text: string }[];
    expect(JSON.parse(text.text)).toEqual([
      { op: "land", part: "tail", points: [[200, 200]] },
      { op: "displacement", part: "tail", points: [[0, 0], null] },
    ]);
    const refused = await pair.client.callTool({
      name: "probe_rig",
      arguments: {
        modelPath,
        queries: [{ op: "land", part: "ghost", points: [[1, 1]] }],
      },
    });
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(/^INVALID: queries\[0\]\.part names no part/);
  });

  it("view_illustration_grid is registered, writes the view and refuses a bad zoom as INVALID", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    expect(tools.map((t) => t.name)).toContain("view_illustration_grid");
    const gridTool = tools.find((t) => t.name === "view_illustration_grid")!;
    expect(Object.keys(gridTool.inputSchema.properties ?? {})).toContain(
      "outputWidth",
    );
    const dir = tmpDir();
    const imagePath = path.join(dir, "pic.png");
    await sharp({
      create: {
        width: 220,
        height: 110,
        channels: 3,
        background: { r: 200, g: 200, b: 200 },
      },
    })
      .png()
      .toFile(imagePath);
    const outputPath = path.join(dir, "grid.png");
    const result = await pair.client.callTool({
      name: "view_illustration_grid",
      arguments: {
        imagePath,
        outputPath,
        crop: { x: 100, y: 100, w: 50, h: 40 },
        zoom: 2,
        landmarks: { nose: [110, 110, 130, 130] },
      },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      ok: true,
      crop: { x: 100, y: 100, w: 50, h: 40 },
      canvas: { width: 1100, height: 550 },
    });
    const [text] = result.content as { type: string; text: string }[];
    expect(text.text.split("\n")).toEqual([
      fs.realpathSync(outputPath),
      "crop 100,100 50x40 on the 1100x550 canvas, zoom 2, step 50",
    ]);
    const meta = await sharp(outputPath).metadata();
    expect([meta.width, meta.height]).toEqual([100, 80]);

    const enlarged = await pair.client.callTool({
      name: "view_illustration_grid",
      arguments: {
        imagePath,
        outputPath,
        crop: { x: 100, y: 100, w: 50, h: 40 },
        grid: false,
        outputWidth: 200,
      },
    });
    expect(enlarged.structuredContent).toMatchObject({
      ok: true,
      crop: { x: 100, y: 100, w: 50, h: 40 },
      outputWidth: 200,
    });
    const [enlargedText] = enlarged.content as { type: string; text: string }[];
    expect(enlargedText.text.split("\n")[1]).toBe(
      "crop 100,100 50x40 on the 1100x550 canvas, zoom 1, step 50, written 200x160",
    );
    const enlargedMeta = await sharp(outputPath).metadata();
    expect([enlargedMeta.width, enlargedMeta.height]).toEqual([200, 160]);

    const refused = await pair.client.callTool({
      name: "view_illustration_grid",
      arguments: { imagePath, outputPath, zoom: 12 },
    });
    expect(refused.isError).toBeFalsy();
    expect(refused.structuredContent).toMatchObject({ ok: false });
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(/^INVALID: zoom must be an integer in 1\.\.8/);

    const corrupt = path.join(dir, "corrupt.png");
    fs.writeFileSync(corrupt, "not a picture at all");
    const unreadable = await pair.client.callTool({
      name: "view_illustration_grid",
      arguments: { imagePath: corrupt, outputPath },
    });
    expect(unreadable.isError).toBeFalsy();
    const [bad] = unreadable.content as { type: string; text: string }[];
    expect(bad.text).toMatch(/^INVALID: failed to read picture .*corrupt\.png/);
  });

  it("cut_layers_from_illustration is registered, cuts with a lip set and keepDrawnLine and prints files, CHECK, MEASURE, MOUTHLINE, CLOSEDMOUTH and CUT lines, whose closedMouth auto_rig_from_layers takes as it is, and refuses bad landmarks as INVALID: landmarks.<path>", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    expect(tools.map((t) => t.name)).toContain("cut_layers_from_illustration");
    const dir = tmpDir();
    const imagePath = path.join(dir, "character.png");
    await writeCharacter(imagePath, PINK_ON_PEACH);
    await writeKeyedMouth(dir);
    await writeInterior(dir);
    const outputDir = path.join(dir, "layers");
    fs.mkdirSync(outputDir);
    const landmarks = characterLandmarks();
    landmarks.mouth = {
      box: [480, 540, 620, 580],
      cornerL: [490, 561],
      cornerR: [610, 561],
    };
    const result = await pair.client.callTool(
      {
        name: "cut_layers_from_illustration",
        arguments: {
          imagePath,
          outputDir,
          landmarks,
          mouthKeyed: path.join(dir, "mouth_keyed.png"),
          mouthInterior: path.join(dir, "mouth_interior.png"),
          keepDrawnLine: true,
        },
      },
      undefined,
      // The client gives a request 60 s by default, which the cut outlasts
      // under coverage on a slow runner.
      { timeout: CUT_REQUEST_TIMEOUT },
    );
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      ok: true,
      passed: true,
    });
    const [text] = result.content as { type: string; text: string }[];
    const lines = text.text.split("\n");
    const real = fs.realpathSync(outputDir);
    expect(lines).toContain(path.join(real, "lip_upper.png"));
    expect(lines).toContain(path.join(real, "custom", "tail_R.png"));
    expect(lines).toContain(path.join(real, "drawn", "mouth_ink.png"));
    expect(lines).toContain(path.join(real, "preview-labels.png"));
    expect(lines).not.toContain(path.join(real, "mouth.png"));
    expect(fs.existsSync(path.join(real, "lip_upper.png"))).toBe(true);
    expect(lines.find((l) => l.startsWith("CHECK stack:"))).toMatch(
      /^CHECK stack: pass [\d.e-]+ \(limit 0\.003\) .*the mouth's box, counted apart/,
    );
    expect(lines.find((l) => l.startsWith("CHECK mouth:"))).toMatch(
      /^CHECK mouth: pass \d+ \(limit 1\) /,
    );
    expect(
      lines.some((l) => /^CHECK fills\.\S+: pass \S+ \(limit none\)/.test(l)),
    ).toBe(true);
    expect(
      lines.some((l) => /^MEASURE: lips: opening \d+ px wide/.test(l)),
    ).toBe(true);
    // The files, then the checks, then the measure, then the drawn line,
    // then the verdict.
    const firstCheck = lines.findIndex((l) => l.startsWith("CHECK "));
    const firstMeasure = lines.findIndex((l) => l.startsWith("MEASURE: "));
    expect(lines.slice(0, firstCheck).every((l) => l.startsWith(real))).toBe(
      true,
    );
    expect(
      lines
        .slice(firstCheck, firstMeasure)
        .every((l) => l.startsWith("CHECK ")),
    ).toBe(true);
    expect(
      lines.slice(firstMeasure, -3).every((l) => l.startsWith("MEASURE: ")),
    ).toBe(true);
    expect(lines.at(-3)).toMatch(
      /^MOUTHLINE: \d+ dark columns x \d+\.\.\d+, fit residual mean [\d.]+ px$/,
    );
    expect(lines.at(-2)).toMatch(/^CLOSEDMOUTH \{"line":\[\[/);
    expect(lines.at(-1)).toBe("CUT pass");

    // The CLOSEDMOUTH line's JSON, as it is, rigs the cut's role layers.
    const closedMouth = JSON.parse(lines.at(-2)!.slice("CLOSEDMOUTH ".length));
    const cutLayers = (
      result.structuredContent as { layers: { path: string }[] }
    ).layers;
    const rigged = await pair.client.callTool(
      {
        name: "auto_rig_from_layers",
        arguments: {
          layers: cutLayers.map((l) => ({ path: l.path })),
          outputPath: path.join(dir, "model.iki"),
          closedMouth,
        },
      },
      undefined,
      { timeout: CUT_REQUEST_TIMEOUT },
    );
    expect(rigged.isError).toBeFalsy();
    const rigLines = (
      rigged.content as { type: string; text: string }[]
    )[0].text.split("\n");
    expect(rigLines[0]).toBe(path.join(dir, "model.iki"));
    expect(rigLines[2]).toMatch(/^CLOSEDMOUTH: span x /);
    expect(rigLines[3]).toMatch(/^MOUTHINK: painted [1-9]\d* texels, /);

    // Past the schema to the tool's own check, unknown keys and all.
    const bad = characterLandmarks();
    bad.eyes.L.iris.rx = -1;
    for (const [landmarksArg, message] of [
      [bad, /^INVALID: landmarks\.eyes\.L\.iris\.rx must be a positive number/],
      [
        { ...characterLandmarks(), extra: 1 },
        /^INVALID: landmarks\.extra is not one of/,
      ],
      [
        { ...characterLandmarks(), samples: undefined },
        /^INVALID: landmarks\.samples is missing/,
      ],
    ] as const) {
      const refused = await pair.client.callTool({
        name: "cut_layers_from_illustration",
        arguments: {
          imagePath,
          outputDir: tmpDir(),
          landmarks: landmarksArg,
        },
      });
      expect(refused.isError).toBeFalsy();
      expect(refused.structuredContent).toMatchObject({ ok: false });
      const [msg] = refused.content as { type: string; text: string }[];
      expect(msg.text).toMatch(message);
    }
    // The one full cut in the coverage run: v8's block coverage slows its
    // pixel loops to over a minute on a CI runner.
  }, 180_000);

  it("cut_layers_from_illustration lists a decomposition input, and refuses a bad entry as INVALID: decomposition.layers[0] before writing anything", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const tool = tools.find((t) => t.name === "cut_layers_from_illustration")!;
    expect(Object.keys(tool.inputSchema.properties!)).toContain(
      "decomposition",
    );
    expect(tool.description).toMatch(/decomposition/);
    const dir = tmpDir();
    const imagePath = path.join(dir, "character.png");
    await writeCharacter(imagePath, PINK_ON_PEACH);
    const outputDir = path.join(dir, "layers");
    fs.mkdirSync(outputDir);
    const refused = await pair.client.callTool({
      name: "cut_layers_from_illustration",
      arguments: {
        imagePath,
        outputDir,
        landmarks: characterLandmarks(),
        decomposition: { layers: [{ path: "a.png", role: "tail" }] },
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(refused.structuredContent).toMatchObject({ ok: false });
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(/^INVALID: decomposition\.layers\[0\]\.role /);
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it("cut_layers_from_illustration lists a faceFeatures input, and refuses a bad entry as INVALID: faceFeatures.layers[0] before writing anything", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const tool = tools.find((t) => t.name === "cut_layers_from_illustration")!;
    expect(Object.keys(tool.inputSchema.properties!)).toContain("faceFeatures");
    const described = (
      tool.inputSchema.properties!.faceFeatures as { description: string }
    ).description;
    expect(described).toMatch(/`lashCorner`/);
    expect(described).toMatch(/`accept`/);
    expect(tool.description).toMatch(/FACEFEATURES/);
    const dir = tmpDir();
    const imagePath = path.join(dir, "character.png");
    await writeCharacter(imagePath, PINK_ON_PEACH);
    const outputDir = path.join(dir, "layers");
    fs.mkdirSync(outputDir);
    const refused = await pair.client.callTool({
      name: "cut_layers_from_illustration",
      arguments: {
        imagePath,
        outputDir,
        landmarks: characterLandmarks(),
        faceFeatures: {
          crop: { x: 300, y: 200, w: 500, h: 500 },
          layers: [{ path: "a.png" }],
        },
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(refused.structuredContent).toMatchObject({ ok: false });
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(/^INVALID: faceFeatures\.layers\[0\]/);
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it("cut_layers_from_illustration lists keyedFrom and passes it on: an opaque picture is refused as INVALID: keyedFrom before writing anything", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const tool = tools.find((t) => t.name === "cut_layers_from_illustration")!;
    expect(Object.keys(tool.inputSchema.properties!)).toContain("keyedFrom");
    const dir = tmpDir();
    const imagePath = path.join(dir, "character.png");
    await writeCharacter(imagePath, PINK_ON_PEACH);
    const outputDir = path.join(dir, "layers");
    fs.mkdirSync(outputDir);
    const refused = await pair.client.callTool({
      name: "cut_layers_from_illustration",
      arguments: {
        imagePath,
        outputDir,
        landmarks: characterLandmarks(),
        keyedFrom: "green",
      },
    });
    expect(refused.isError).toBeFalsy();
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(/^INVALID: keyedFrom is for a picture that came/);
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it("cut_layers_from_illustration lists landmarks.arms, and refuses an arms entry without it as INVALID: decomposition.layers[1] before writing anything", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const tool = tools.find((t) => t.name === "cut_layers_from_illustration")!;
    const landmarksSchema = tool.inputSchema.properties!.landmarks as {
      properties: Record<string, { description?: string }>;
    };
    expect(Object.keys(landmarksSchema.properties)).toContain("arms");
    expect(landmarksSchema.properties.arms.description).toMatch(/shoulder/);
    expect(tool.description).toMatch(/DRAWNARMS/);
    const dir = tmpDir();
    const imagePath = path.join(dir, "character.png");
    await writeCharacter(imagePath, PINK_ON_PEACH);
    const outputDir = path.join(dir, "layers");
    fs.mkdirSync(outputDir);
    const refused = await pair.client.callTool({
      name: "cut_layers_from_illustration",
      arguments: {
        imagePath,
        outputDir,
        landmarks: characterLandmarks(),
        decomposition: {
          layers: [
            { path: "a.png", role: "hair_back" },
            { path: "b.png", role: "arms" },
          ],
        },
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(refused.structuredContent).toMatchObject({ ok: false });
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(
      /^INVALID: decomposition\.layers\[1\]\.role arms needs landmarks\.arms/,
    );
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it("lift_eye_set is registered, lifts a redraw into a new directory and prints the LIFT lines and the EYESET entry, and refuses an expression that is no set's as INVALID", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const tool = tools.find((t) => t.name === "lift_eye_set")!;
    expect(Object.keys(tool.inputSchema.properties!).sort()).toEqual([
      "crop",
      "expression",
      "imagePath",
      "layersDir",
      "outputDir",
      "redrawPath",
    ]);
    const gridTool = tools.find((t) => t.name === "view_illustration_grid")!;
    expect(Object.keys(gridTool.inputSchema.properties!)).toContain("grid");

    const dir = tmpDir();
    const fixture = await makeFixture(dir);
    const redrawPath = await writeRedraw(path.join(dir, "redraw.png"), {
      look: { eyes: { L: "line", R: "line" }, browDy: 0 },
      backdrop: BACKDROP,
    });
    const outputDir = path.join(dir, "out");
    fs.mkdirSync(outputDir);
    const args = {
      imagePath: fixture.opaque,
      layersDir: fixture.layers,
      redrawPath,
      crop: CROP,
      expression: "squeeze",
      outputDir,
    };
    const result = await pair.client.callTool({
      name: "lift_eye_set",
      arguments: args,
    });
    expect(result.isError).toBeFalsy();
    const [text] = result.content as { type: string; text: string }[];
    const lines = text.text.split("\n");
    const eyesDir = path.join(fs.realpathSync(outputDir), "eyes_squeeze");
    expect(lines[0]).toBe(eyesDir);
    expect(lines[1]).toMatch(
      /^LIFT squeeze: registration scale 1 shift \(0, 0\), correlation [01](\.\d+)?, colour offset \(.*\), changed outside the windows \d\.\d+%$/,
    );
    expect(lines.filter((l) => /^LIFT [LR]: window /.test(l))).toHaveLength(2);
    const entry = {
      expression: "squeeze",
      eyes: {
        L: path.join(eyesDir, "eyes_L.png"),
        R: path.join(eyesDir, "eyes_R.png"),
      },
      covers: {
        L: path.join(eyesDir, "cover_L.png"),
        R: path.join(eyesDir, "cover_R.png"),
      },
    };
    expect(lines[lines.length - 1]).toBe(`EYESET ${JSON.stringify(entry)}`);
    expect(result.structuredContent).toMatchObject({ ok: true, entry });

    // The same directory again, and an expression that is no set's.
    for (const [bad, what] of [
      [args, /^INVALID: outputDir already holds eyes_squeeze/],
      [
        { ...args, expression: "../x", outputDir: tmpDir() },
        /^INVALID: expression must be a plain identifier/,
      ],
    ] as const) {
      const refused = await pair.client.callTool({
        name: "lift_eye_set",
        arguments: bad,
      });
      expect(refused.isError).toBeFalsy();
      expect(refused.structuredContent).toMatchObject({ ok: false });
      const [msg] = refused.content as { type: string; text: string }[];
      expect(msg.text).toMatch(what);
    }
  }, 120_000);

  it("merge_generated_layer is registered, merges over synthetic layers and prints the path and both MERGE lines, and refuses a bad target as INVALID: target", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    expect(tools.map((t) => t.name)).toContain("merge_generated_layer");
    const dir = tmpDir();
    // The cut's 1100 px wide canvas, which the drawing is scaled to.
    const size = { width: 1100, height: 100 };
    const BODY = [120, 140, 200];
    const write = async (
      name: string,
      at: (x: number, y: number) => number[] | null,
    ) => {
      const rgba = Buffer.alloc(size.width * size.height * 4);
      for (let y = 0; y < size.height; y++) {
        for (let x = 0; x < size.width; x++) {
          const c = at(x, y);
          if (c) rgba.set(c, (y * size.width + x) * 4);
        }
      }
      const file = path.join(dir, name);
      await sharp(rgba, { raw: { ...size, channels: 4 } })
        .png()
        .toFile(file);
      return file;
    };
    const inBody = (x: number, y: number) => x >= 200 && x < 900 && y >= 50;
    const layers = [
      {
        path: await write("body.png", (x, y) =>
          inBody(x, y) ? [...BODY, 255] : null,
        ),
      },
      {
        path: await write("face.png", (x, y) =>
          x >= 400 && x < 700 && y >= 10 && y < 75
            ? [240, 200, 180, 255]
            : null,
        ),
      },
      {
        path: await write("eye_L.png", (x, y) =>
          x >= 450 && x < 480 && y >= 30 && y < 40
            ? [255, 255, 255, 255]
            : null,
        ),
      },
      {
        path: await write("eye_R.png", (x, y) =>
          x >= 620 && x < 650 && y >= 30 && y < 40
            ? [255, 255, 255, 255]
            : null,
        ),
      },
      {
        path: await write("mouth.png", (x, y) =>
          x >= 530 && x < 570 && y >= 60 && y < 66 ? [150, 60, 60, 255] : null,
        ),
      },
    ];
    // The body drawn whole, a little darker, on a green backdrop.
    const generatedPath = await write("gen.png", (x, y) =>
      inBody(x, y) ? [100, 120, 180, 255] : [0, 255, 0, 255],
    );
    const outputPath = path.join(dir, "body-merged.png");
    const result = await pair.client.callTool({
      name: "merge_generated_layer",
      arguments: {
        layers,
        target: "body",
        generatedPath,
        key: "green",
        outputPath,
      },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      ok: true,
      target: "body",
      mode: "fill",
      colour: "local",
      // Every pixel the face covers; fill paints the body's rows 50 to 74.
      // The face shrunk by a pixel all round: 298 x 63.
      covered: 298 * 63,
      painted: 298 * 24,
    });
    const [text] = result.content as { type: string; text: string }[];
    const lines = text.text.split("\n");
    // The drawing fits: no WARN line.
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(fs.realpathSync(outputPath));
    expect(lines[1]).toMatch(
      /^MERGE body: registration scale [\d.]+ shift \(-?\d+, -?\d+\), mismatch \d+ of \d+ px \(\d+\.\d%\), matched on outline$/,
    );
    expect(lines[2]).toBe(
      "MERGE body: mode fill, covered 18774 px, painted 7152 px, cleared 0 px, colour local radius 14",
    );

    const refused = await pair.client.callTool({
      name: "merge_generated_layer",
      arguments: {
        layers,
        target: "tail",
        generatedPath,
        key: "green",
        outputPath: path.join(dir, "refused.png"),
      },
    });
    expect(refused.isError).toBeFalsy();
    expect(refused.structuredContent).toMatchObject({ ok: false });
    const [msg] = refused.content as { type: string; text: string }[];
    expect(msg.text).toMatch(/^INVALID: target "tail" is no layer of the set/);
    expect(fs.existsSync(path.join(dir, "refused.png"))).toBe(false);

    // A custom part named for a role, which the rig would refuse.
    const badId = await pair.client.callTool({
      name: "merge_generated_layer",
      arguments: {
        layers,
        customParts: [{ id: "arm_L", path: layers[0].path, after: "body" }],
        target: "body",
        generatedPath,
        key: "green",
        outputPath: path.join(dir, "refused.png"),
      },
    });
    expect(badId.isError).toBeFalsy();
    expect(badId.structuredContent).toMatchObject({ ok: false });
    const [idMsg] = badId.content as { type: string; text: string }[];
    expect(idMsg.text).toMatch(
      /^INVALID: customParts\[0\]\.id "arm_L" is a role's name or a part id a role yields/,
    );
    expect(fs.existsSync(path.join(dir, "refused.png"))).toBe(false);
  });

  it("render_poses refuses an outDir outside the working directory", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "render_poses",
      arguments: { modelPath: "package.json", outDir: os.tmpdir() },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ ok: false });
    const [text] = result.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: output dir escapes the working/);
  });

  it("render_poses takes poses through the tool schema: a well-formed list reaches the handler, a malformed one is the SDK's input validation error", async () => {
    pair = await createPair();
    const { client } = pair;
    const call = (poses: unknown) =>
      client.callTool({
        name: "render_poses",
        arguments: { modelPath: "package.json", outDir: os.tmpdir(), poses },
      });

    const parsed = await call([
      {
        name: "eyeWarp_R-stop",
        values: { ParamAngleX: -30, ParamAngleY: 0 },
        crop: { x: 400, y: 300, w: 220, h: 160 },
      },
      { name: "rest", values: {} },
    ]);
    expect(parsed.isError).toBeFalsy();
    const [text] = parsed.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: output dir escapes the working/);

    // A schema without the field would strip it and answer as above.
    const malformed = await call([
      { name: "a", values: {}, crop: [400, 300, 220, 160] },
    ]);
    expect(malformed.isError).toBe(true);
    const [error] = malformed.content as { type: string; text: string }[];
    expect(error.text).toMatch(/Input validation error/);
    expect(error.text).toContain("poses");
  });

  it("render_poses takes a sweep through the tool schema: a well-formed one reaches the handler, a malformed one is the SDK's input validation error", async () => {
    pair = await createPair();
    const { client } = pair;
    const call = (sweep: unknown) =>
      client.callTool({
        name: "render_poses",
        arguments: { modelPath: "package.json", outDir: os.tmpdir(), sweep },
      });

    const parsed = await call({ name: "turn", preset: "turn" });
    expect(parsed.isError).toBeFalsy();
    const [text] = parsed.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: output dir escapes the working/);

    for (const bad of [
      { name: "turn", preset: "nod" },
      { name: "turn", preset: "turn", crop: [1, 2, 3, 4] },
    ]) {
      const malformed = await call(bad);
      expect(malformed.isError).toBe(true);
      const [error] = malformed.content as { type: string; text: string }[];
      expect(error.text).toMatch(/Input validation error/);
      expect(error.text).toContain("sweep");
    }
  });

  it("render_poses takes sweeps through the tool schema: a turn-nod entry reaches the handler, a bad preset or shape is the SDK's input validation error, and sweep keeps its own literal", async () => {
    pair = await createPair();
    const { client } = pair;
    const call = (extra: Record<string, unknown>) =>
      client.callTool({
        name: "render_poses",
        arguments: { modelPath: "package.json", outDir: os.tmpdir(), ...extra },
      });

    const parsed = await call({
      sweeps: [{ name: "turn-nod", preset: "turn-nod" }],
    });
    expect(parsed.isError).toBeFalsy();
    const [text] = parsed.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: output dir escapes the working/);

    for (const bad of [
      { sweeps: [{ name: "x", preset: "nod" }] },
      { sweeps: {} },
      { sweep: { name: "x", preset: "turn-nod" } },
    ]) {
      const malformed = await call(bad);
      expect(malformed.isError).toBe(true);
      const [error] = malformed.content as { type: string; text: string }[];
      expect(error.text).toMatch(/Input validation error/);
      expect(error.text).toContain("sweep");
    }
    const named = await call({ sweeps: [{ name: "x", preset: "nod" }] });
    const [namedError] = named.content as { type: string; text: string }[];
    expect(namedError.text).toContain("sweeps");

    // `roll` goes through `sweeps` only; `sweep` stays `turn`.
    const roll = await call({ sweeps: [{ name: "roll", preset: "roll" }] });
    expect(roll.isError).toBeFalsy();
    const [rolled] = roll.content as { type: string; text: string }[];
    expect(rolled.text).toMatch(/^INVALID: output dir escapes the working/);
    const single = await call({ sweep: { name: "roll", preset: "roll" } });
    expect(single.isError).toBe(true);
  });

  it("render_poses takes a background through the tool schema: a string reaches the handler, a non-string is the SDK's input validation error", async () => {
    pair = await createPair();
    const { client } = pair;
    const dir = tmpDir();
    const modelPath = path.join(dir, "model.iki");
    fs.writeFileSync(modelPath, JSON.stringify(validModel()));
    const call = (background: unknown) =>
      client.callTool({
        name: "render_poses",
        arguments: { modelPath, outDir: dir, background },
      });

    // A schema without the field would strip it and render instead.
    const refused = await call("red");
    expect(refused.isError).toBeFalsy();
    const [text] = refused.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: background must be a hex colour/);

    const malformed = await call(0x101014);
    expect(malformed.isError).toBe(true);
    const [error] = malformed.content as { type: string; text: string }[];
    expect(error.text).toMatch(/Input validation error/);
    expect(error.text).toContain("background");
  });

  it("render_poses takes hideParts through the tool schema: a list of ids reaches the handler, anything else is the SDK's input validation error", async () => {
    pair = await createPair();
    const { client } = pair;
    const call = (hideParts: unknown) =>
      client.callTool({
        name: "render_poses",
        arguments: {
          modelPath: "package.json",
          outDir: os.tmpdir(),
          hideParts,
        },
      });

    const parsed = await call(["tail_L"]);
    expect(parsed.isError).toBeFalsy();
    const [text] = parsed.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: output dir escapes the working/);

    const malformed = await call("tail_L");
    expect(malformed.isError).toBe(true);
    const [error] = malformed.content as { type: string; text: string }[];
    expect(error.text).toMatch(/Input validation error/);
    expect(error.text).toContain("hideParts");
  });

  it("compose_layers_from_parts composes the parts fixture and returns layers + measure", async () => {
    pair = await createPair();
    const partsDir = tmpDir();
    await writePartsSet(partsDir);
    const outDir = tmpDir();

    const result = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir },
    });

    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: boolean;
      layers?: { role: string; path: string }[];
      measure?: { warnings: string[] };
    };
    expect(sc.ok).toBe(true);
    expect(sc.layers).toBeDefined();
    expect(sc.measure).toBeDefined();
    for (const layer of sc.layers ?? []) {
      expect(fs.existsSync(layer.path)).toBe(true);
    }

    // Text must list every written path, in order, then the geometry report —
    // a regression in the join order/separator or a dropped report would
    // otherwise pass CI silently (structuredContent alone can't catch it).
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    const paths = (sc.layers ?? []).map((l) => l.path);
    const lines = texts[0].text.split("\n");
    expect(lines.slice(0, paths.length)).toEqual(paths);
    expect(lines[paths.length]).toBe(`# layers  (${outDir})`);
  });

  it("compose_layers_from_parts composes the lip set in place of mouth", async () => {
    pair = await createPair();
    const partsDir = tmpDir();
    await writeLipParts(partsDir);
    const outDir = tmpDir();

    const result = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir },
    });

    expect(result.isError).toBeFalsy();
    const roles = (
      result.structuredContent as { layers: { role: string }[] }
    ).layers.map((l) => l.role);
    expect(roles).toEqual(
      expect.arrayContaining([
        "mouth_inner",
        "mouth_tongue",
        "mouth_teeth",
        "lip_lower",
        "lip_upper",
      ]),
    );
    expect(roles).not.toContain("mouth");
  });

  it("compose_layers_from_parts passes canvasHeight through the tool schema", async () => {
    pair = await createPair();
    const partsDir = tmpDir();
    await writePartsSet(partsDir);
    const outDir = tmpDir();

    // Zod strips a key the schema does not declare, so an undeclared
    // canvasHeight would compose the square default without complaint.
    const result = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir, canvasHeight: 1200 },
    });

    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: boolean;
      layers?: { path: string }[];
    };
    expect(sc.ok).toBe(true);
    expect(sc.layers?.length).toBeGreaterThan(0);
    for (const layer of sc.layers ?? []) {
      const meta = await sharp(layer.path).metadata();
      expect([meta.width, meta.height]).toEqual([1100, 1200]);
    }
  });

  it("compose_layers_from_parts returns ok:false + INVALID: (not isError) for a missing partsDir", async () => {
    pair = await createPair();
    const missing = path.join(
      process.cwd(),
      "node_modules",
      ".does-not-exist-parts",
    );
    const outDir = tmpDir();

    const result = await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir: missing, outDir },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(false);
    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toMatch(/^INVALID:/);
  });

  it("measure_layers reports on a composed layers dir", async () => {
    pair = await createPair();
    const partsDir = tmpDir();
    await writePartsSet(partsDir);
    const outDir = tmpDir();
    await pair.client.callTool({
      name: "compose_layers_from_parts",
      arguments: { partsDir, outDir },
    });

    const result = await pair.client.callTool({
      name: "measure_layers",
      arguments: { layersDir: outDir },
    });

    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toMatch(/^# layers/);
  });

  it("measure_turn_reference reports the turn ratios of an image pair", async () => {
    pair = await createPair();
    const { front, turned } = await writeTurnPair(tmpDir());

    const result = await pair.client.callTool({
      name: "measure_turn_reference",
      arguments: { front, turned },
    });

    expect(result.isError).toBeFalsy();
    const sc = result.structuredContent as {
      ok: boolean;
      farEyeRatio: number;
      turnSign: number;
    };
    expect(sc.ok).toBe(true);
    // The fixture's turned far iris is FAR_IRIS_W wide against a near one of
    // IRIS_W, on a front pair that is symmetric.
    expect(sc.farEyeRatio).toBeCloseTo(FAR_IRIS_W / IRIS_W, 2);
    expect(sc.turnSign).toBe(-1);
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toMatch(/^farEyeRatio/);
  });

  it("measure_layers returns ok:false + INVALID: (not isError) for a missing dir", async () => {
    pair = await createPair();
    const missing = path.join(process.cwd(), "node_modules", ".does-not-exist");

    const result = await pair.client.callTool({
      name: "measure_layers",
      arguments: { layersDir: missing },
    });

    expect((result.structuredContent as { ok: boolean }).ok).toBe(false);
    expect(result.isError).toBeFalsy();
    const texts = (result.content as { type: string; text: string }[]).filter(
      (c) => c.type === "text",
    );
    expect(texts[0].text).toMatch(/^INVALID:/);
  });

  it("registers render_rig_plan_ladder with auto_rig_from_layers' inputs but the path and what a kept model says about itself, plus field, values, outDir and sweep", async () => {
    pair = await createPair();
    const { tools } = await pair.client.listTools();
    const keys = (name: string) =>
      Object.keys(
        (
          tools.find((t) => t.name === name)?.inputSchema as {
            properties: object;
          }
        ).properties,
      ).sort();
    expect(keys("render_rig_plan_ladder")).toEqual(
      [
        ...keys("auto_rig_from_layers").filter(
          (k) => !["outputPath", "name", "models", "meta"].includes(k),
        ),
        "field",
        "values",
        "outDir",
        "sweep",
      ].sort(),
    );
  });

  it("render_rig_plan_ladder refuses an unknown field as INVALID, not an error", async () => {
    pair = await createPair();
    const result = await pair.client.callTool({
      name: "render_rig_plan_ladder",
      arguments: {
        layers: [{ path: "package.json" }],
        field: "turn.bogus",
        outDir: os.tmpdir(),
      },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      ok: false,
      kind: "refusal",
    });
    const [text] = result.content as { type: string; text: string }[];
    expect(text.text).toMatch(/^INVALID: field "turn.bogus"/);
  });

  it.skipIf(findBrowser() === undefined)(
    "render_rig_plan_ladder returns its report and structured result through the SDK client",
    async () => {
      pair = await createPair();
      const partsDir = tmpDir();
      await writePartsSet(partsDir);
      const outDir = tmpDir();
      const composed = await pair.client.callTool({
        name: "compose_layers_from_parts",
        arguments: { partsDir, outDir },
      });
      const { layers } = composed.structuredContent as {
        layers: { path: string }[];
      };
      const ladderDir = tmpDir();
      const result = await pair.client.callTool(
        {
          name: "render_rig_plan_ladder",
          arguments: {
            layers: layers.map((l) => ({ path: l.path })),
            field: "turn.amount",
            values: [1.3],
            outDir: ladderDir,
          },
        },
        undefined,
        // 8 s in use, but over the client's default 60 s under coverage on a
        // slow runner.
        { timeout: 110_000 },
      );
      expect(result.isError).toBeFalsy();
      const sc = result.structuredContent as {
        ok: boolean;
        sheet: string;
        values: { value: number }[];
      };
      expect(sc.ok).toBe(true);
      expect(sc.values.map((v) => v.value)).toEqual([1, 1.3]);
      const [text] = result.content as { type: string; text: string }[];
      expect(text.text).toMatch(/^LADDER turn\.amount: current 1,/);
      expect(text.text).toContain(`SHEET ${sc.sheet}`);
      // Its models carry the server's generator, as auto_rig_from_layers' do.
      const written = JSON.parse(
        fs.readFileSync(
          (sc as unknown as { values: { model: string }[] }).values[0].model,
          "utf8",
        ),
      ) as IkiModel;
      expect(written.generator).toEqual(toolGenerator());
    },
    120_000,
  );
});
