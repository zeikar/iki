import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const scriptPath = fileURLToPath(
  new URL(
    "../../../plugin/skills/iki-create-image/decompose-layers.mjs",
    import.meta.url,
  ),
);

interface Outcome {
  outcome: string;
  status: number | null;
  files: string[];
  lines: string[];
}
type Decompose = (o: Record<string, unknown>) => Promise<Outcome>;
const { decompose } = (await import(pathToFileURL(scriptPath).href)) as {
  decompose: Decompose;
};

const KEY = "test-key-9f3a1c7e-not-real";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);
const b64 = (b: Buffer) => b.toString("base64");

let root: string;
let picture: string;
let promptFile: string;
let outDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "decompose-"));
  picture = join(root, "picture.png");
  writeFileSync(picture, PNG);
  promptFile = join(root, "prompt.txt");
  writeFileSync(promptFile, "Decompose this picture.");
  outDir = join(root, "a1");
  mkdirSync(outDir);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const image = (data: Buffer = PNG) => ({
  type: "image",
  mime_type: "image/png",
  data: b64(data),
});
const okBody = (n: number) => ({
  steps: [
    { type: "user_input", content: [image(Buffer.from("echo"))] },
    { type: "thought" },
    ...Array.from({ length: n }, (_, i) => ({
      type: "model_output",
      content: [image(Buffer.concat([PNG, Buffer.from([i])]))],
    })),
  ],
  usage: { total_tokens: 12 },
});
const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status });

const run = (fetch: unknown, extra: Record<string, unknown> = {}) =>
  decompose({ picture, outDir, promptFile, key: KEY, fetch, ...extra });
const record = () =>
  JSON.parse(readFileSync(join(outDir, "decomposition.json"), "utf8"));
const everything = (r: Outcome) => r.lines.join("\n");

describe("decompose() request", () => {
  it("posts the spike's request and writes the layers in order", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const r = await run(async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify(okBody(3)), { status: 200 });
    });
    expect(seen!.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    expect(seen!.init.method).toBe("POST");
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe(KEY);
    expect(headers["Api-Revision"]).toBe("2026-05-20");
    const body = JSON.parse(seen!.init.body as string);
    expect(body).toEqual({
      model: "gemini-nano-banana-3",
      input: [
        { type: "text", text: "Decompose this picture." },
        { type: "image", mime_type: "image/png", data: b64(PNG) },
      ],
      generation_config: { thinking_level: "high" },
      response_format: {
        type: "image",
        mime_type: "image/png",
        image_size: "2K",
      },
    });
    expect(r.outcome).toBe("returned");
    expect(r.files).toEqual(["layer_0.png", "layer_1.png", "layer_2.png"]);
    for (const [i, f] of r.files.entries()) {
      expect(readFileSync(join(outDir, f))).toEqual(
        Buffer.concat([PNG, Buffer.from([i])]),
      );
    }
  });

  it("sends aspect_ratio only when asked", async () => {
    let body: any;
    await run(
      async (_u: string, init: RequestInit) => {
        body = JSON.parse(init.body as string);
        return new Response(JSON.stringify(okBody(2)), { status: 200 });
      },
      { aspect: "3:4" },
    );
    expect(body.response_format.aspect_ratio).toBe("3:4");
  });

  it("refuses an aspect that is not a ratio before the request", async () => {
    let called = false;
    await expect(
      run(
        async () => {
          called = true;
          return new Response("{}");
        },
        { aspect: "wide" },
      ),
    ).rejects.toThrow(/aspect/);
    expect(called).toBe(false);
  });

  it("skips image blocks that are not PNG data", async () => {
    const body = okBody(2);
    body.steps.push({
      type: "model_output",
      content: [image(Buffer.from("<script>"))],
    });
    const r = await run(reply(200, body));
    expect(r.files).toEqual(["layer_0.png", "layer_1.png"]);
  });
});

describe("decompose() attempt record", () => {
  it("exists as `sent` when fetch is called, and ends as `returned`", async () => {
    let atFetch: any;
    const r = await run(async () => {
      atFetch = record();
      return new Response(JSON.stringify(okBody(2)), { status: 200 });
    });
    expect(atFetch.outcome).toBe("sent");
    const rec = record();
    expect(rec.outcome).toBe("returned");
    expect(rec.status).toBe(200);
    expect(typeof rec.seconds).toBe("number");
    expect(rec.usage).toEqual({ total_tokens: 12 });
    expect(rec.files).toEqual(["layer_0.png", "layer_1.png"]);
    expect(r.outcome).toBe("returned");
    expect(r.lines.at(-1)).toMatch(/returned/);
  });

  it("ends as `refused` on a 503, with the message and no layer", async () => {
    const r = await run(
      reply(503, { error: { message: "The model is overloaded." } }),
    );
    const rec = record();
    expect(rec.outcome).toBe("refused");
    expect(rec.status).toBe(503);
    expect(rec.message).toContain("overloaded");
    expect(readdirSync(outDir).sort()).toEqual(["decomposition.json"]);
    expect(r.lines.at(-1)).toMatch(/refused/);
  });

  it("ends as `unknown` on a timeout, saying billing is not known", async () => {
    const r = await run(async () => {
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    });
    expect(record().outcome).toBe("unknown");
    expect(r.lines.at(-1)).toMatch(/may have been billed/);
  });

  it("ends as `unknown` on a network error", async () => {
    const r = await run(async () => {
      throw new TypeError("fetch failed");
    });
    expect(record().outcome).toBe("unknown");
    expect(r.lines.at(-1)).toMatch(/may have been billed/);
  });

  it("keeps what came when a 200 holds fewer than two images", async () => {
    const r = await run(reply(200, okBody(1)));
    expect(r.outcome).toBe("incomplete");
    expect(record().outcome).toBe("incomplete");
    expect(record().files).toEqual(["layer_0.png"]);
    expect(existsSync(join(outDir, "layer_0.png"))).toBe(true);
    expect(r.lines.at(-1)).toMatch(/fewer than two/);
  });

  it("records the response's status and usage and ends `incomplete` when a layer cannot be written", async () => {
    const r = await run(async () => {
      // A directory in the way makes the second layer's write fail.
      mkdirSync(join(outDir, "layer_1.png"));
      return new Response(JSON.stringify(okBody(2)), { status: 200 });
    });
    expect(r.outcome).toBe("incomplete");
    expect(record()).toMatchObject({
      outcome: "incomplete",
      status: 200,
      usage: { total_tokens: 12 },
      files: ["layer_0.png"],
    });
    expect(r.lines.at(-1)).toMatch(/billed.*another charge/);
    expect(everything(r)).not.toContain(KEY);
  });

  it("still reports the bill when the record cannot be written either", async () => {
    const r = await run(async () => {
      // A directory where the record was makes every update of it fail.
      rmSync(join(outDir, "decomposition.json"));
      mkdirSync(join(outDir, "decomposition.json"));
      return new Response(JSON.stringify(okBody(2)), { status: 200 });
    });
    expect(r.outcome).toBe("incomplete");
    expect(r.lines.join("\n")).toMatch(/completed and is billed/);
    expect(r.lines.at(-1)).toMatch(/record could not be updated/);
    expect(everything(r)).not.toContain(KEY);
  });

  it("treats a 200 that is not JSON as `unknown` with nothing written", async () => {
    const r = await run(async () => new Response("<html>", { status: 200 }));
    expect(r.outcome).toBe("unknown");
    expect(readdirSync(outDir)).toEqual(["decomposition.json"]);
  });
});

describe("decompose() reuse", () => {
  it("refuses a directory holding a record, without a request", async () => {
    writeFileSync(join(outDir, "decomposition.json"), "{}");
    let called = false;
    await expect(
      run(async () => {
        called = true;
        return new Response("{}");
      }),
    ).rejects.toThrow(/decomposition\.json/);
    expect(called).toBe(false);
  });

  it("refuses a directory holding a layer, without a request", async () => {
    writeFileSync(join(outDir, "layer_3.png"), PNG);
    let called = false;
    await expect(
      run(async () => {
        called = true;
        return new Response("{}");
      }),
    ).rejects.toThrow(/layer_3\.png/);
    expect(called).toBe(false);
  });

  it("refuses a second run into the directory of a finished one", async () => {
    await run(reply(503, {}));
    await expect(run(reply(200, okBody(2)))).rejects.toThrow(
      /decomposition\.json/,
    );
  });
});

describe("decompose() secrecy", () => {
  it("leaves the key in no output line and no written file", async () => {
    const results = [
      await run(reply(200, okBody(2))),
      await run(reply(503, { error: { message: `bad key ${KEY}` } }), {
        outDir: (mkdirSync(join(root, "a2")), join(root, "a2")),
      }),
    ];
    for (const r of results) expect(everything(r)).not.toContain(KEY);
    for (const d of [outDir, join(root, "a2")]) {
      for (const f of readdirSync(d)) {
        expect(readFileSync(join(d, f)).toString("latin1")).not.toContain(KEY);
      }
    }
  });
});

describe("decompose-layers.mjs command line", () => {
  const cli = (args: string[], env: Record<string, string | undefined>) =>
    spawnSync("node", [scriptPath, ...args], {
      env: { PATH: process.env.PATH, ...env },
      encoding: "utf8",
    });

  it("--check names the model when the key is set, never the key", () => {
    const r = cli(["--check"], { GEMINI_API_KEY: KEY });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("gemini-nano-banana-3");
    expect(r.stdout + r.stderr).not.toContain(KEY);
  });

  it("--check names the variable when it is not set", () => {
    const r = cli(["--check"], {});
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("GEMINI_API_KEY");
  });

  const refuses = (why: RegExp, args: string[], key = KEY) => {
    const r = cli(args, { GEMINI_API_KEY: key });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(why);
    expect(r.stderr + r.stdout).not.toContain(KEY);
    expect(existsSync(join(outDir, "decomposition.json"))).toBe(false);
  };

  it("refuses before any request", () => {
    refuses(/GEMINI_API_KEY/, [picture, outDir, promptFile], "");
    refuses(/picture/, [join(root, "none.png"), outDir, promptFile]);
    const text = join(root, "notes.png");
    writeFileSync(text, "just text");
    refuses(/PNG, JPEG or WebP/, [text, outDir, promptFile]);
    refuses(/prompt/, [picture, outDir, join(root, "none.txt")]);
    const empty = join(root, "empty.txt");
    writeFileSync(empty, "  \n");
    refuses(/prompt/, [picture, outDir, empty]);
    refuses(/output directory/, [picture, join(root, "nope"), promptFile]);
    refuses(/usage/, [picture, outDir]);
    refuses(/aspect/, [picture, outDir, promptFile, "--aspect", "wide"]);
  });
});
