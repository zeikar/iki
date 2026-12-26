/**
 * Resource guards + fail-fast path resolution and atomic writes for the Node
 * auto-rig tool.
 *
 * These constants bound an agent-supplied layer set so a malformed or oversized
 * request fails fast with a path-qualified message rather than exhausting memory
 * or producing a multi-MB MCP response. All guards REJECT (never downscale).
 *
 * `sharp` must stay confined to @ikijs/mcp — none of @ikijs/engine, @ikijs/editor,
 * or @ikijs/format may take a heavy Node image dependency.
 */

import fs from "node:fs";
import path from "node:path";

/** Max number of input layers in one request. */
export const MAX_LAYERS = 64;
/** Max per-side dimension (px) of any single input PNG. */
export const MAX_LAYER_DIM = 4096;
/** Max per-side dimension (px) of the derived canvas. */
export const MAX_CANVAS_DIM = 4096;
/** Max per-side length (px) of each packed atlas page. WebGL2 guarantees only
 *  2048, but 4096 or more is near-universal; the engine refuses a texture over
 *  the device's own limit on either side and leaves its parts untextured. Both
 *  sides within it also bound a page's area at 4096². */
export const MAX_ATLAS_SIDE = 4096;
/** Decoded-pixel ceiling per input PNG, passed to sharp `limitInputPixels`. */
export const MAX_INPUT_PIXELS = 4096 * 4096;
/** Aggregate decoded-pixel budget across ALL layers in one request. Layers
 *  decode one at a time, so it bounds the request's total work, not its peak
 *  memory. A full body cut from a picture, 26 layers and two custom parts at
 *  1400 × 3420, decodes 134.1 M px before a raised forearm or drawn eyes. */
export const MAX_TOTAL_PIXELS = 256 * 1024 * 1024;
/** Max length (bytes) of the base64 atlas data URI embedded in the model,
 *  summed over its pages. Sized for the loop's lossless re-rig of a full body:
 *  measured on bob's layers, a lossless atlas costs 1.56 data-URI bytes per
 *  crop px (1,677,898 B over 1,075,888 px), and a full body on a canvas up to
 *  4096 tall crops to at most ~5 M px, about 8 MB. */
export const MAX_OUTPUT_BYTES = 12 * 1024 * 1024;
/** Max queries in one `probe_rig` call. */
export const MAX_PROBE_QUERIES = 64;
/** Max points in one `probe_rig` land/displacement query. */
export const MAX_PROBE_POINTS = 5000;
/** Max points in one illustration landmark list (a polygon, a line, seeds,
 *  samples): the cutter rasterises each, so an outsized one would stall it. */
export const MAX_LANDMARK_POINTS = 2000;
/** Max custom parts one illustration's landmarks cut out. */
export const MAX_LANDMARK_CUSTOM_PARTS = 16;
/** Max colour sample points per set (hair, skin) in one illustration's
 *  landmarks: each is a segment every distinct colour is measured against,
 *  and a few per tone describe a set. */
export const MAX_LANDMARK_SAMPLES = 32;
/** Max `bodyOnly` polygons in one illustration's landmarks. */
export const MAX_LANDMARK_BODY_ONLY = 16;
/** Max `colourRadius` of `merge_generated_layer` (canvas px): a blur's
 *  window grows with it, and wider a local mean spans a whole bust, which
 *  `colour: global` fits in one map. */
export const MAX_COLOUR_RADIUS = 256;

/**
 * Expected, caller-input-caused failure. The tool catches ONLY this class and
 * returns `{ ok: false, error }`; any other thrown Error (TypeError, invariant
 * break, programmer bug) propagates so the SDK handler surfaces `isError: true`.
 */
export class AutoRigInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AutoRigInputError";
  }
}

/**
 * Reject an empty/whitespace or URL-looking caller-supplied path, shared by
 * {@link resolveInputPath} and {@link resolveInputDir}. `noun` and `kind`
 * shape the thrown message so each caller reports in its own vocabulary
 * (e.g. a directory input was never supposed to look like "a file path").
 */
function rejectEmptyOrUrl(inputPath: string, noun: string, kind: string): void {
  if (typeof inputPath !== "string" || inputPath.trim() === "") {
    throw new AutoRigInputError(`${noun} is empty`);
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(inputPath)) {
    throw new AutoRigInputError(
      `${noun} must be a ${kind}, not a URL: ${inputPath}`,
    );
  }
}

/**
 * Resolve a caller-supplied input file path against the MCP process cwd and
 * confirm it points at a readable file. Throws AutoRigInputError (path-qualified)
 * for empty/URL-looking strings, a missing file, or a directory.
 * `what` names the input in those messages ("layer" -> "layer file not found").
 *
 * READS ARE DELIBERATELY NOT CONFINED to the working directory, unlike
 * {@link resolveOutputPath}. The asymmetry is intentional, not an oversight: a
 * stray write destroys data, while a read only surfaces a PNG the agent already
 * named and the user's own account can already open. Confining reads would also
 * break the documented generate-a-character flow, which reads its part PNGs
 * from wherever the image generator dropped them (a downloads folder, a scratch
 * dir) while everything it writes — the composed layers, the model — stays
 * under the working directory. Revisit only if this server ever runs with wider
 * privileges than the person driving it. The same reasoning covers
 * {@link resolveInputDir}, its directory counterpart.
 *
 * Param is named `inputPath` (not `path`) to avoid shadowing the node:path import.
 */
export function resolveInputPath(inputPath: string, what = "layer"): string {
  rejectEmptyOrUrl(inputPath, `${what} path`, "file path");
  const resolved = path.resolve(process.cwd(), inputPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new AutoRigInputError(`${what} file not found: ${resolved}`);
  }
  if (stat.isDirectory()) {
    throw new AutoRigInputError(
      `${what} path is a directory, not a file: ${resolved}`,
    );
  }
  return resolved;
}

/** Directory counterpart to {@link resolveInputPath} — see its doc comment. */
export function resolveInputDir(dirPath: string): string {
  rejectEmptyOrUrl(dirPath, "layers dir", "directory path");
  const resolved = path.resolve(process.cwd(), dirPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new AutoRigInputError(`layers dir not found: ${resolved}`);
  }
  if (!stat.isDirectory()) {
    throw new AutoRigInputError(`layers path is not a directory: ${resolved}`);
  }
  return resolved;
}

/**
 * Confine an already-verified-to-exist directory to the MCP process working
 * directory, comparing REAL paths (statSync/writeFileSync follow symlinks, so
 * a lexical startsWith check can be bypassed by a symlinked dir under cwd).
 * Shared by {@link resolveOutputPath} and {@link resolveOutputDir} — both are
 * write-side boundaries where an unrestricted target is an
 * arbitrary-file-overwrite surface — and by `render_poses` for its model file,
 * whose first bytes a parse error would otherwise echo back. `label` and `original` shape the thrown
 * message (path-qualified with the caller's original, unresolved string).
 */
export function confineToWorkingDirectory(
  root: string,
  dir: string,
  label: string,
  original: string,
): string {
  const realRoot = fs.realpathSync(root);
  const realDir = fs.realpathSync(dir);
  if (realDir !== realRoot && !realDir.startsWith(realRoot + path.sep)) {
    throw new AutoRigInputError(
      `${label} escapes the working directory: ${original}`,
    );
  }
  return realDir;
}

/**
 * Resolve a caller-supplied output path against the MCP process cwd. Throws
 * AutoRigInputError (path-qualified) if the parent directory does not exist —
 * the tool never creates directories (fail-fast).
 *
 * Writes are confined to the MCP process working directory: the path must end
 * in `extension` (`.iki` unless a tool writes another kind; a tool whose output
 * is not a model names a suffix of its own, so it cannot replace a `package.json`)
 * AND resolve to a location under `process.cwd()`. The MCP server runs
 * with the user's own permissions on agent-supplied input, so an unrestricted
 * `outputPath` is an arbitrary-file-overwrite surface — absolute paths and `..`
 * traversal that escape the working directory are rejected. (Overwriting an
 * existing `.iki` UNDER the working directory is intentional: re-running the tool
 * regenerates the named model.)
 */
export function resolveOutputPath(
  outputPath: string,
  extension = ".iki",
): string {
  if (typeof outputPath !== "string" || outputPath.trim() === "") {
    throw new AutoRigInputError("output path is empty");
  }
  if (!outputPath.toLowerCase().endsWith(extension)) {
    throw new AutoRigInputError(
      `output path must end in ${extension}: ${outputPath}`,
    );
  }
  const root = process.cwd();
  const resolved = path.resolve(root, outputPath);
  const dir = path.dirname(resolved);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(dir);
  } catch {
    throw new AutoRigInputError(`output directory does not exist: ${dir}`);
  }
  if (!stat.isDirectory()) {
    throw new AutoRigInputError(`output parent is not a directory: ${dir}`);
  }
  const realDir = confineToWorkingDirectory(
    root,
    dir,
    "output path",
    outputPath,
  );
  return path.join(realDir, path.basename(resolved));
}

/**
 * Resolve a caller-supplied output DIRECTORY against the MCP process cwd.
 * Unlike {@link resolveOutputPath}, no filename is appended — the directory
 * itself must already exist (the tool never creates directories, fail-fast) —
 * and is confined via {@link confineToWorkingDirectory}. Returns the
 * realpath'd directory.
 */
export function resolveOutputDir(dirPath: string): string {
  if (typeof dirPath !== "string" || dirPath.trim() === "") {
    throw new AutoRigInputError("output dir is empty");
  }
  const root = process.cwd();
  const resolved = path.resolve(root, dirPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new AutoRigInputError(`output dir not found: ${resolved}`);
  }
  if (!stat.isDirectory()) {
    throw new AutoRigInputError(`output dir is not a directory: ${resolved}`);
  }
  return confineToWorkingDirectory(root, resolved, "output dir", dirPath);
}

/**
 * Write `data` to `outPath` atomically: write to a fresh temp file in the
 * same directory, then `renameSync` over the target. `rename` REPLACES the
 * destination directory entry rather than following it, so an existing
 * symlink at `outPath` cannot redirect the write outside the working tree.
 * Throws AutoRigInputError("write: …") on failure.
 */
export function writeFileAtomic(
  outPath: string,
  data: string | Uint8Array,
): void {
  const tmp = `${outPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    try {
      fs.renameSync(tmp, outPath);
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // best-effort temp cleanup; surface the original rename error
      }
      throw e;
    }
  } catch (e) {
    throw new AutoRigInputError(
      `write: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}
