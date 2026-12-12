#!/usr/bin/env node
// decompose-layers.mjs — ask Google's Gemini API to split ONE picture into
// full-canvas layers (the import skill's `decomposition` for
// `cut_layers_from_illustration`).
//
// Usage:
//   decompose-layers.mjs --check
//   decompose-layers.mjs <picture> <out_dir> <prompt_file> [--aspect <w:h>]
//
// --check only reports that GEMINI_API_KEY is set and prints the model.
//
// <out_dir> must exist and hold no earlier attempt: the attempt record
// `decomposition.json` is created there BEFORE the request is sent and is never
// reused, so every attempt, a failed one included, stays counted. The layers
// are written as layer_0.png, layer_1.png, ... in the order the service
// returned them. The last line printed says how it ended; `unknown` means the
// request may have been billed.
//
// Why a Node script: the response is one JSON document of base64 images
// (about 90 MB for five layers), not shell work. Node built-ins only, no retry
// (a retry is a second bill; the skill decides), the key is read from the
// environment and sent as a header, never printed or written, and the raw
// response is not kept. The response is data: images are decoded and written,
// nothing from it is run, and only a short cleaned message is echoed.

import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MODEL = "gemini-nano-banana-3";
const ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
// The service takes 2 to 3 minutes per request.
const TIMEOUT_MS = 600_000;
const RECORD = "decomposition.json";
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const mimeOf = (b) =>
  b.subarray(0, 8).equals(PNG_SIGNATURE)
    ? "image/png"
    : b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
      ? "image/jpeg"
      : b.subarray(0, 4).toString("latin1") === "RIFF" &&
          b.subarray(8, 12).toString("latin1") === "WEBP"
        ? "image/webp"
        : null;

// The service's own words, kept short and printable, with the key removed in
// case it is echoed back.
const clean = (text, key) =>
  String(text ?? "")
    .split(key)
    .join("<key>")
    .replace(/[^\x20-\x7e]+/g, " ")
    .trim()
    .slice(0, 300);

export async function decompose({
  picture,
  outDir,
  promptFile,
  aspect,
  key,
  fetch: doFetch = globalThis.fetch,
  timeoutMs = TIMEOUT_MS,
  log = () => {},
}) {
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  if (aspect !== undefined && !/^\d+:\d+$/.test(aspect)) {
    throw new Error(`aspect must look like 3:4, got: ${clean(aspect, key)}`);
  }
  if (!existsSync(picture) || !statSync(picture).isFile()) {
    throw new Error(`picture not found: ${picture}`);
  }
  const image = readFileSync(picture);
  const mime = mimeOf(image);
  if (!mime) throw new Error(`picture is not PNG, JPEG or WebP: ${picture}`);
  if (!existsSync(promptFile) || !statSync(promptFile).isFile()) {
    throw new Error(`prompt file not found: ${promptFile}`);
  }
  const prompt = readFileSync(promptFile, "utf8");
  if (!prompt.trim()) throw new Error(`prompt file is empty: ${promptFile}`);
  if (!existsSync(outDir) || !statSync(outDir).isDirectory()) {
    throw new Error(`output directory not found (make it first): ${outDir}`);
  }
  const used = readdirSync(outDir).find(
    (f) => f === RECORD || /^layer_\d+\.png$/.test(f),
  );
  if (used) {
    throw new Error(
      `${join(outDir, used)} is an earlier attempt's: every attempt takes a new, empty directory`,
    );
  }

  const lines = [];
  const say = (s) => {
    lines.push(s);
    log(s);
  };
  const recordPath = join(outDir, RECORD);
  const record = {
    outcome: "sent",
    at: new Date().toISOString(),
    model: MODEL,
    apiRevision: API_REVISION,
    picture: basename(picture),
    prompt: basename(promptFile),
    aspect: aspect ?? null,
    status: null,
    seconds: null,
    usage: null,
    files: [],
    message: null,
  };
  // Exclusive: a second attempt into this directory fails here, before a request.
  writeFileSync(recordPath, JSON.stringify(record, null, 2), { flag: "wx" });
  const save = () => writeFileSync(recordPath, JSON.stringify(record, null, 2));
  const finish = (outcome, last) => {
    record.outcome = outcome;
    save();
    say(last);
    return { outcome, status: record.status, files: record.files, lines };
  };

  const body = {
    model: MODEL,
    input: [
      { type: "text", text: prompt },
      { type: "image", mime_type: mime, data: image.toString("base64") },
    ],
    generation_config: { thinking_level: "high" },
    response_format: {
      type: "image",
      ...(aspect ? { aspect_ratio: aspect } : {}),
      mime_type: "image/png",
      image_size: "2K",
    },
  };
  say(
    `[sent] ${MODEL}, ${basename(picture)}; this takes 2 to 3 minutes; record: ${recordPath}`,
  );
  const t0 = Date.now();
  let res;
  let text;
  try {
    res = await doFetch(ENDPOINT, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
        "Api-Revision": API_REVISION,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    record.status = res.status;
    text = await res.text();
  } catch (e) {
    record.seconds = (Date.now() - t0) / 1000;
    record.message = clean(`${e?.name ?? "Error"}: ${e?.message ?? ""}`, key);
    return finish(
      "unknown",
      `outcome: unknown (${record.message}); the request may have been billed`,
    );
  }
  record.seconds = (Date.now() - t0) / 1000;

  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // reported below by status
  }
  if (record.status !== 200) {
    record.message = clean(json?.error?.message ?? text, key);
    return finish(
      "refused",
      `outcome: refused (status ${record.status}): ${record.message}; not retried`,
    );
  }
  if (!json) {
    record.message = "status 200, but the body is not JSON";
    return finish(
      "unknown",
      `outcome: unknown (${record.message}); the request may have been billed`,
    );
  }

  record.usage = json.usage ?? null;
  // The response is billed from here: the record reads `incomplete` until every
  // layer is written, and a failure on this path reports the bill first, since
  // the storage that failed may be the record's too.
  record.outcome = "incomplete";
  record.message = "the response arrived; its layers are not all written";
  try {
    save();
    for (const step of Array.isArray(json.steps) ? json.steps : []) {
      if (step?.type !== "model_output") continue;
      for (const c of Array.isArray(step.content) ? step.content : []) {
        if (c?.type !== "image" || typeof c.data !== "string") continue;
        const bytes = Buffer.from(c.data, "base64");
        if (mimeOf(bytes) !== "image/png") continue;
        const file = `layer_${record.files.length}.png`;
        writeFileSync(join(outDir, file), bytes);
        record.files.push(file);
      }
    }
  } catch (e) {
    record.message = clean(`${e?.name ?? "Error"}: ${e?.message ?? ""}`, key);
    say(
      `outcome: incomplete (writing failed: ${record.message}); the request completed and is billed, ${record.files.length} layer(s) saved (${record.files.join(", ") || "none"}); another request is another charge, not retried`,
    );
    try {
      save();
    } catch {
      say(
        `[warn] the attempt record could not be updated and may read ${record.status === null ? "sent" : "incomplete"} in ${recordPath}`,
      );
    }
    return {
      outcome: "incomplete",
      status: record.status,
      files: record.files,
      lines,
    };
  }
  record.message = null;
  if (record.files.length < 2) {
    record.message = `${record.files.length} image(s) returned, fewer than two`;
    return finish(
      "incomplete",
      `outcome: incomplete (${record.message}); billed, kept what came, not retried`,
    );
  }
  say(
    `[done] ${record.files.length} layers in ${Math.round(record.seconds)} s`,
  );
  return finish(
    "returned",
    `outcome: returned (${record.files.length} layers: ${record.files.join(", ")})`,
  );
}

async function main(argv) {
  const usage =
    "usage: decompose-layers.mjs --check | <picture> <out_dir> <prompt_file> [--aspect <w:h>]";
  const fail = (msg) => {
    console.error(`[error] ${msg}`);
    process.exit(1);
  };
  const key = process.env.GEMINI_API_KEY;
  if (argv[0] === "--check") {
    if (argv.length !== 1) fail(usage);
    if (!key) fail("GEMINI_API_KEY is not set in the environment");
    console.log(`[ok] GEMINI_API_KEY is set - model: ${MODEL}`);
    return;
  }
  const args = [...argv];
  let aspect;
  const at = args.indexOf("--aspect");
  if (at >= 0) {
    aspect = args[at + 1];
    if (aspect === undefined) fail(usage);
    args.splice(at, 2);
  }
  if (args.length !== 3) fail(usage);
  try {
    const r = await decompose({
      picture: resolve(args[0]),
      outDir: resolve(args[1]),
      promptFile: resolve(args[2]),
      aspect,
      key,
      log: (s) => console.log(s),
    });
    process.exit(r.outcome === "returned" ? 0 : 1);
  } catch (e) {
    fail(e.message);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main(process.argv.slice(2));
}
