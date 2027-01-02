/**
 * Re-rigs the character corpus, run by `pnpm corpus` (update) and
 * `pnpm corpus:check` (check).
 *
 * Each directory under `corpus/` with a `layers/` folder is one character,
 * rigged with the options the plugin rigs with:
 * `quantizeColors` 256, `rig-plan.json` verbatim, the whole `patches.json` list,
 * the `custom-parts.json` entries (their layers under the character's
 * `custom/`) and the `armsBehind` that file may hold, `bakes.json`, the drawn eyes its `eye-sets.json` lists (already
 * lifted, one directory per expression) and no `turnTargets`. Its
 * `extra-channels.json`, the plugin's working file of that name, adds the
 * character's own channels: `extraParameters`, `extraPhysics` and `targets`,
 * the last appended to the bakes' own. Its `detail/`, the lip layers' crops at
 * more pixels, is the rig's `detailLayers` (a picture entry's come from its
 * cut). Its `closed-mouth.json`,
 * `{ "line": [[x, y], ...], "ink"?: <a PNG beside it> }`, is the rig's
 * `closedMouth`, `ink` its `inkPath` (a picture entry's comes from its cut).
 * A directory with a `picture.png` instead is one finished picture: it is cut first, with
 * `cutLayersFromIllustration` and its `landmarks.json` (and the lip set's
 * `mouth_keyed.png` and `mouth_interior.png`, from the plugin for Wave),
 * into `.corpus-check/cut/<name>/`,
 * and the cut's layers are rigged with the custom parts its landmarks declare
 * and the bakes `pictureBakes` computes. With an `eye-sets.json` its redraws
 * of the face are lifted from the cut with `liftEyeSet` into the same scratch
 * directory and rigged as `eyeSets`. A directory with a `decomposition.json`
 * instead is the same picture cut with an image model's layer decomposition:
 * `{ "picture": "<entry>", "decomposition": { "layers": [{ "file", "role" } |
 * { "file", "parts" }] } }`. It holds only its layers (each `file` under the
 * entry), its rig plan, metrics and gate acceptance. Other inputs come from
 * `corpus/<picture>/`. It may also carry `"faceFeatures": { "crop": { "x",
 * "y", "w", "h" }, "layers": [{ "file", "part" }], "lashCorner"? }`, the cut's
 * `faceFeatures` input with each `file` under the entry. A `file` (of either
 * input) may climb to another entry's layers, as `../twin-decomposed/…`. An
 * entry may hold its own `picture.png` and name itself as the `picture` to
 * supply its own landmarks. An entry's
 * `animations.json` passes its `extraExpressions`, `extraMotions` and
 * `extraLoops` to the rig as those inputs.
 * An entry's `about.json`, `{ "name", "models"?: { "picture"?, "layers"?,
 * "agent"? } }`, is the model's name and its `generator.models`, the AI models
 * the entry's records name.
 * A custom-part gate line that fails fails the run unless
 * the character's `accept-gate.json` names it, with the reason. Update mode
 * writes the model to
 * `examples/playground/public/<name>.iki` (twin-tails' to `hero.iki`) and its
 * metrics to
 * `corpus/<name>/metrics.json`; check mode rigs into `.corpus-check/` and
 * compares against those committed files. The rig is deterministic (two
 * processes give the same bytes), so the comparison is exact: the model by
 * hash, the metrics by deep equality. A committed model also names the
 * versions and the AI models that made it (`generator`), which the hash leaves
 * out: a release alone changes no file, and a model keeps the versions its rig
 * or its AI models last changed in (of a change not yet released, the release
 * before it).
 * Bob's metrics also track a second rig on explicit parallax, written only in
 * the scratch directory.
 *
 * The rig comes from the built `@ikijs/mcp` bundle's auto_rig_from_layers
 * pipeline. Entries with a tuning step defer mesh compaction until their
 * final paint is in the atlas. Both package commands run
 * `pnpm build` first, because that bundle inlines the engine and reads the
 * editor and format packages from their own `dist`: a stale build would rig
 * with the previous code.
 */

import { createHash } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import sharp from "sharp";
import {
  autoRigFromLayers,
  checkCustomGate,
  checkModelFolds,
  cutLayersFromIllustration,
  formatCustomGate,
  liftEyeSet,
  probeRig,
  toolGenerator,
} from "../packages/mcp/dist/index.mjs";
import { isEyeSetExpressionId } from "../packages/editor/dist/index.mjs";
import { checkPhysics } from "../packages/engine/dist/index.mjs";
import {
  compactProjection,
  writeLayerRig,
} from "../packages/mcp/dist/tools.mjs";
import {
  parseIkiGenerator,
  parseIkiModel,
} from "../packages/format/dist/index.mjs";
import { tuneStella } from "../corpus/stella/tune.mjs";
import { tuneTwin } from "../corpus/twin-decomposed/tune.mjs";
import { tuneWave } from "../corpus/wave-arms/tune.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
// The rig tool refuses an output path outside the working directory, so the
// relative paths below (and check mode's scratch dir) are against the root.
process.chdir(rootDir);

const corpusDir = "corpus";
const demoDir = path.join("examples", "playground", "public");
// A character whose playground model goes by another name: twin-tails keeps
// hero.iki, the name from when it was the landing page's hero.
const demoFiles = { "twin-tails": "hero.iki" };
const tunings = {
  stella: tuneStella,
  "twin-decomposed": tuneTwin,
  "twin-features": tuneTwin,
  "wave-arms": tuneWave,
};
const checkDir = ".corpus-check";
// Where a picture entry's cut and bare rig go, in both modes: scratch, never
// committed.
const cutDir = path.join(checkDir, "cut");
// The gate's limited lines, the ones an entry's `accept-gate.json` may name.
const gateLines = ["FOLDS", "TIE", "SLIDE", "EXPOSED", "RIGID"];

/** A tail's swing on each of the back hair's four, as its tip's travel over
 *  its height at 6 and at 20 (the values the rig keys the back hair's at), and
 *  the root of J0 that shapes it. On a nod that is outward, to the tail's own
 *  side of the face, and toward the face it goes no further than `closes`. */
const TAIL_SWING = {
  ParamHairBackSway: { at: { 6: 0.1, 20: 0.3 }, root: 2.4048 },
  ParamHairBackWave: { at: { 6: -0.075, 20: -0.125 }, root: 5.5201 },
  ParamHairBackLift: { at: { 6: 0.09, 20: 0.16 }, root: 2.4048, closes: 0.05 },
  ParamHairBackLiftWave: {
    at: { 6: -0.085, 20: -0.1 },
    root: 5.5201,
    closes: 0.05,
  },
};

/** The share of it a tail cut straight from a picture takes: it has 16 px of
 *  paint under the body's edge, and a full swing pulls that end off the
 *  shoulder (the import skill's `custom-parts.md`, "The bake"). */
const CUT_TAIL_SHARE = 0.25;
/** The same on a nod, which pulls both cut ends straight off the shoulders. */
const CUT_TAIL_NOD_SHARE = 0.1;
const mode = process.argv[2];
if (mode !== "update" && mode !== "check") {
  console.error("usage: node scripts/corpus.mjs <update|check>");
  process.exit(2);
}

const names = await characterNames();
await mkdir(checkDir, { recursive: true });

let failed = false;

for (const name of names) {
  const demoName = demoFiles[name] ?? `${name}.iki`;
  const outputPath = path.join(
    mode === "update" ? demoDir : checkDir,
    demoName,
  );
  const demoFile = await readIfExists(path.join(demoDir, demoName));
  const { metrics, modelFile, gate, acceptGate, about } = await rig(
    name,
    outputPath,
  );
  const demo = committedModel(demoFile);
  const demoSaysWhatMadeIt =
    demo.generator !== undefined &&
    isDeepStrictEqual(demo.generator.models, about.models);
  if (name === "bob") {
    // Keep the demo on the default turn. The same art on parallax guards
    // the old motion independently of the atlas encoder.
    const legacy = await rig(name, path.join(checkDir, "bob-parallax.iki"), 0);
    metrics.parallax = {
      rigSha256: sha256(JSON.stringify(withoutTextures(legacy.modelFile))),
      turn: legacy.metrics.turn,
      folds: legacy.metrics.folds,
    };
  }
  const metricsPath = path.join(corpusDir, name, "metrics.json");
  // A custom part the gate refuses is a rig not to be kept; the
  // files are still written (update) or compared (check) so the numbers show.
  // A line the entry's `accept-gate.json` names is reported, not failed.
  if (gate !== undefined && !gate.ok) {
    console.log(`${name}: ${formatCustomGate(gate).slice(-1)[0]}`);
    // `failed` holds `<part> <LINE>` per failing line, or `gate error: …`,
    // which is never accepted.
    const lines = gate.failed.map((f) => /^\S+ (\S+)$/.exec(f)?.[1]);
    for (const [line, why] of Object.entries(acceptGate)) {
      if (lines.includes(line)) {
        console.log(`  ${line} accepted: ${why}`);
      }
    }
    failed ||= lines.some((line) => !Object.hasOwn(acceptGate, line ?? ""));
  }
  // An acceptance that nothing needs any more is noise that would hide the
  // next failure of that line: say so, so the file is trimmed.
  const failing = new Set(
    (gate?.failed ?? []).map((f) => /^\S+ (\S+)$/.exec(f)?.[1]),
  );
  for (const line of Object.keys(acceptGate)) {
    if (!failing.has(line)) {
      console.log(
        `${name}: accept-gate.json accepts ${line}, which no part fails now: remove it`,
      );
    }
  }

  if (mode === "update") {
    // The rig wrote over the committed model. The versions are the tree's, set
    // where the tool server sets them: right after the name.
    const { version, name: modelName, ...rest } = JSON.parse(modelFile);
    await writeFile(
      outputPath,
      demoSaysWhatMadeIt && demo.sha256 === metrics.modelSha256
        ? demoFile
        : JSON.stringify({
            version,
            name: modelName,
            generator: { ...toolGenerator({}), models: about.models },
            ...rest,
          }),
    );
    await writeFile(metricsPath, `${JSON.stringify(metrics, null, 2)}\n`);
    console.log(summary(name, metrics));
    continue;
  }

  const baselineFile = await readIfExists(metricsPath);
  if (baselineFile === null) {
    console.log(`${name}: CHANGED\n  no baseline, run pnpm corpus`);
    failed = true;
    continue;
  }
  const baseline = JSON.parse(baselineFile.toString());
  // Compared as update mode would write it, so an absent field and an
  // undefined one read the same.
  const now = JSON.parse(JSON.stringify(metrics));
  const demoCurrent =
    demoSaysWhatMadeIt && demo.sha256 === baseline.modelSha256;

  const notes = diffLeaves(baseline, now, "");
  // Re-encoding the atlas (a sharp or palette change) moves the model's bytes
  // without touching the rig; the committed demo is the baseline's model.
  if (baseline.modelSha256 !== now.modelSha256 && demoCurrent) {
    notes.push(
      isDeepStrictEqual(withoutTextures(demoFile), withoutTextures(modelFile))
        ? "models equal with textures removed: an atlas-encoding drift"
        : "models differ with textures removed: a rig change",
    );
  }
  if (!demoCurrent) {
    notes.push(
      `${demoDir}/${demoName} is ${demoFile === null ? "missing" : "stale"}, run pnpm corpus`,
    );
  }

  console.log(`${name}: ${notes.length > 0 ? "CHANGED" : "unchanged"}`);
  for (const note of notes) {
    console.log(`  ${note}`);
  }
  failed ||= notes.length > 0;
}

process.exit(failed ? 1 : 0);

async function characterNames() {
  const entries = await readdir(corpusDir, { withFileTypes: true });
  const names = [];
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      ((await isDirectory(path.join(corpusDir, entry.name, "layers"))) ||
        (await isFile(path.join(corpusDir, entry.name, "picture.png"))) ||
        (await isFile(path.join(corpusDir, entry.name, "decomposition.json"))))
    ) {
      names.push(entry.name);
    }
  }
  return names.sort();
}

async function rig(name, outputPath, turnAngle) {
  const entryDir = path.join(corpusDir, name);
  const decomposition = await readDecomposition(name, entryDir);
  // A decomposition shares the picture but can have a different fringe.
  const characterDir =
    decomposition === undefined
      ? entryDir
      : path.join(corpusDir, decomposition.picture);
  const rigPlan = JSON.parse(
    await readFile(path.join(entryDir, "rig-plan.json"), "utf8"),
  );
  if (turnAngle !== undefined)
    rigPlan.turn = { ...rigPlan.turn, angle: turnAngle };
  const patchesFile = await readIfExists(
    path.join(characterDir, "patches.json"),
  );
  const patches =
    patchesFile === null
      ? undefined
      : JSON.parse(patchesFile.toString()).patches;
  // A misshapen file would otherwise rig with no patches and quietly
  // re-baseline without them.
  if (patchesFile !== null && !Array.isArray(patches)) {
    throw new Error(
      `corpus/${name}/patches.json: expected { "patches": [...] }`,
    );
  }

  const acceptFile = await readIfExists(
    path.join(entryDir, "accept-gate.json"),
  );
  const acceptGate =
    acceptFile === null ? {} : JSON.parse(acceptFile.toString()).acceptGate;
  // A misspelt line would accept nothing and fail the run; an empty reason
  // would accept a failure no one explained.
  if (
    acceptFile !== null &&
    (acceptGate === null ||
      typeof acceptGate !== "object" ||
      Array.isArray(acceptGate) ||
      !Object.entries(acceptGate).every(
        ([line, why]) =>
          gateLines.includes(line) && typeof why === "string" && why !== "",
      ))
  ) {
    throw new Error(
      `corpus/${name}/accept-gate.json: expected { "acceptGate": { <${gateLines.join("|")}>: "<why>" } }`,
    );
  }

  const about = JSON.parse(
    await readFile(path.join(entryDir, "about.json"), "utf8"),
  );
  parseIkiGenerator({ tool: "corpus", models: about.models });
  if (
    typeof about.name !== "string" ||
    !Object.keys(about).every((key) => ["name", "models"].includes(key)) ||
    !Object.keys(about.models ?? {}).every((key) =>
      ["picture", "layers", "agent"].includes(key),
    )
  ) {
    throw new Error(
      `corpus/${name}/about.json: expected { "name", "models"?: { "picture"?, "layers"?, "agent"? } }`,
    );
  }

  const picture = path.join(characterDir, "picture.png");
  const {
    layers,
    customParts,
    bakes,
    extraParameters,
    extraPhysics,
    cut,
    rawNeckSha256,
    eyeSets,
    lifts,
    drawnArms,
    armsBehind,
    closedMouth,
    detailLayers,
  } = (await isFile(picture))
    ? await pictureInputs(name, characterDir, picture, rigPlan, decomposition)
    : await layeredInputs(name, characterDir);

  const animations = await readAnimations(name, characterDir);

  const tuned = Object.hasOwn(tunings, name);
  const input = {
    layers,
    ...(detailLayers === undefined ? {} : { detailLayers }),
    outputPath,
    name: about.name,
    quantizeColors: 256,
    rigPlan,
    ...(patches === undefined ? {} : { patches }),
    ...(customParts === undefined ? {} : { customParts }),
    ...(bakes === undefined ? {} : { bakes }),
    ...(extraParameters === undefined ? {} : { extraParameters }),
    ...(extraPhysics === undefined ? {} : { extraPhysics }),
    ...(eyeSets === undefined ? {} : { eyeSets }),
    ...(drawnArms === undefined ? {} : { drawnArms }),
    ...(armsBehind === undefined ? {} : { armsBehind }),
    // Wave keeps the curve but the drawn corner ink doubles the lip tips.
    ...(cut?.closedMouth && { closedMouth: { line: cut.closedMouth.line } }),
    ...(closedMouth === undefined ? {} : { closedMouth }),
    ...animations,
  };
  const result = tuned
    ? await writeLayerRig(input, "editable")
    : await autoRigFromLayers(input);
  if (!result.ok) {
    console.error(`${name}: ${result.error}`);
    process.exit(1);
  }

  let modelFile = await readFile(result.path);
  const model = JSON.parse(modelFile.toString());
  let folds = result.folds;
  let physics = result.physics;
  let gate = result.customParts?.gate;
  if (tuned) {
    tunings[name](model, customParts);
    if (result.rigPlan.effective["nod.angle"] > 0)
      await compactProjection(model, customParts ?? [], result.patches);
    const final = parseIkiModel(model);
    folds = checkModelFolds(final);
    modelFile = Buffer.from(JSON.stringify(model));
    await writeFile(result.path, modelFile);
    // Tuning changes the motion of the bangs and ties the pin to their
    // springs. Both reports need the finished mesh.
    if (name === "stella") {
      physics = checkPhysics(final);
      gate = await checkStellaPin(final, result.path, layers, customParts);
    }
  }
  const metrics = {
    canvas: result.canvas,
    partCount: model.parts.length,
    parameterCount: model.parameters.length,
    atlasBytes: model.textures.reduce(
      (sum, page) => sum + page.source.length,
      0,
    ),
    modelBytes: modelFile.length,
    modelSha256: sha256(modelFile),
    turn:
      result.turn === undefined
        ? null
        : {
            achieved: result.turn.achieved,
            clamped: result.turn.clamped,
            strandOverlap: result.turn.strandOverlap ?? null,
            // Absent, not null, without a side lock: the other characters'
            // metrics stay as committed. Report-only numbers, tracked so a
            // later slice can design bounds from them.
            ...(result.turn.hairSide === undefined
              ? {}
              : { hairSide: result.turn.hairSide }),
          },
    patches: result.patches ?? null,
    folds: {
      poses: folds.poses,
      offenders: folds.offenders.map((offender) => ({
        id: offender.target.id,
        kind: offender.kind,
        ratio: offender.worst.ratio,
        pose: offender.worst.pose.name,
      })),
    },
    // Rounded so a last-ulp drift in the simulated runs cannot fail a check.
    // The idle's `at` is left out: a symmetric sway peaks equally both ways,
    // so which extreme it names is float noise.
    physics: physics.targets.map((target) => ({
      id:
        target.rig.kind === "chain"
          ? `${target.rig.id}/${target.rig.segment}`
          : target.rig.id,
      input: target.input,
      output: target.output,
      kind: target.kind,
      why: target.why ?? null,
      drives: target.drives.map((drive) => drive.id),
      step: {
        values: target.step.values,
        peak: round3(target.step.peak),
        at: round3(target.step.at),
        final: round3(target.step.final),
        displacementPx: round3(target.step.displacementPx),
      },
      idle: {
        peak: round3(target.idle.peak),
        displacementPx: round3(target.idle.displacementPx),
      },
    })),
    motions: Object.keys(model.motions ?? {}),
    loops: Object.keys(model.loops ?? {}),
    expressions: (model.expressions ?? []).map((expression) => expression.id),
    // Only a character with custom parts has the key, so the others' metrics
    // stay as committed.
    ...(gate === undefined ? {} : { customParts: customPartMetrics(gate) }),
    // Only a picture entry has the key: what guards the cut on real art.
    ...(cut === undefined
      ? {}
      : { cut: { ...cutMetrics(cut), rawNeckSha256 } }),
    // Only an entry with `eye-sets.json` has the key: the lift's numbers and
    // what the rig made of the sets.
    ...(eyeSets === undefined
      ? {}
      : {
          eyeSets: {
            // Absent on a layered entry: its eyes are committed already lifted.
            ...(lifts === undefined ? {} : { lifts: lifts.map(liftMetrics) }),
            rig: result.eyeSets,
          },
        }),
  };
  return { metrics, modelFile, gate, acceptGate, about };
}

async function checkStellaPin(model, modelPath, layers, [pin]) {
  const hair = layers.find((l) => path.basename(l.path, ".png") === pin.anchor);
  const probe = await probeRig({
    modelPath,
    queries: [hair, pin].map(({ path }) => ({ op: "paint", path })),
  });
  if (!probe.ok) throw new Error(probe.error);
  const paints = new Map([
    [pin.anchor, probe.results[0]],
    [pin.id, probe.results[1]],
  ]);
  return checkCustomGate(model, [pin], paints);
}

/**
 * The entry's `animations.json`, or undefined without one: the rig's
 * `extraExpressions`, `extraMotions` and `extraLoops`, passed as they are (the
 * rig checks them).
 */
async function readAnimations(name, characterDir) {
  const file = await readIfExists(path.join(characterDir, "animations.json"));
  if (file === null) {
    return undefined;
  }
  const animations = JSON.parse(file.toString());
  const { extraExpressions, extraMotions, extraLoops, ...unknown } = animations;
  // A misspelt key would add nothing and quietly re-baseline on the default
  // animations.
  if (
    Object.keys(unknown).length > 0 ||
    (extraExpressions?.length ?? 0) +
      Object.keys(extraMotions ?? {}).length +
      Object.keys(extraLoops ?? {}).length ===
      0
  ) {
    throw new Error(
      `corpus/${name}/animations.json: expected { "extraExpressions"?: [...], "extraMotions"?: {...}, "extraLoops"?: {...} }, at least one given`,
    );
  }
  return animations;
}

/**
 * The entry's `decomposition.json`, or undefined without one: the picture it
 * names and the `decomposition` input for the cut, each layer's `file`
 * resolved under the entry as a `path`. A misshapen file, or a picture that is
 * no entry with a `picture.png`, would otherwise cut without the layers.
 */
async function readDecomposition(name, entryDir) {
  const file = await readIfExists(path.join(entryDir, "decomposition.json"));
  if (file === null) {
    return undefined;
  }
  const { picture, decomposition, faceFeatures } = JSON.parse(file.toString());
  const layers = decomposition?.layers;
  if (
    typeof picture !== "string" ||
    !Array.isArray(layers) ||
    layers.length === 0 ||
    !layers.every(
      (layer) =>
        layer !== null &&
        typeof layer === "object" &&
        typeof layer.file === "string" &&
        (typeof layer.role === "string" ||
          (Array.isArray(layer.parts) &&
            layer.parts.every((part) => typeof part === "string"))),
    )
  ) {
    throw new Error(
      `corpus/${name}/decomposition.json: expected { "picture": "<entry>", "decomposition": { "layers": [{ "file", "role" } | { "file", "parts" }] } }`,
    );
  }
  if (
    faceFeatures !== undefined &&
    !(
      faceFeatures !== null &&
      typeof faceFeatures === "object" &&
      faceFeatures.crop !== null &&
      typeof faceFeatures.crop === "object" &&
      ["x", "y", "w", "h"].every(
        (key) => typeof faceFeatures.crop[key] === "number",
      ) &&
      Array.isArray(faceFeatures.layers) &&
      faceFeatures.layers.every(
        (layer) =>
          layer !== null &&
          typeof layer === "object" &&
          typeof layer.file === "string" &&
          typeof layer.part === "string",
      ) &&
      (faceFeatures.lashCorner === undefined ||
        (faceFeatures.lashCorner !== null &&
          typeof faceFeatures.lashCorner === "object"))
    )
  ) {
    throw new Error(
      `corpus/${name}/decomposition.json: faceFeatures expected { "crop": { "x", "y", "w", "h" }, "layers": [{ "file", "part" }], "lashCorner"?: { "L"?, "R"? } }`,
    );
  }
  if (!(await isFile(path.join(corpusDir, picture, "picture.png")))) {
    throw new Error(
      `corpus/${name}/decomposition.json: picture ${JSON.stringify(picture)} is no corpus entry with a picture.png`,
    );
  }
  return {
    picture,
    layers: layers.map(({ file, ...layer }) => ({
      ...layer,
      path: path.join(entryDir, file),
    })),
    ...(faceFeatures !== undefined && {
      faceFeatures: {
        ...faceFeatures,
        layers: faceFeatures.layers.map(({ file, part }) => ({
          path: path.join(entryDir, file),
          part,
        })),
      },
    }),
  };
}

/**
 * A layered entry's rig inputs: its committed layers, custom parts, bakes,
 * drawn expression eyes and closed mouth.
 */
async function layeredInputs(name, characterDir) {
  const layersDir = path.join(characterDir, "layers");
  const layers = (await readdir(layersDir))
    .filter((file) => file.endsWith(".png"))
    .sort()
    .map((file) => ({ path: path.join(layersDir, file) }));
  const detailDir = path.join(characterDir, "detail");
  const detailLayers = (await isDirectory(detailDir))
    ? (await readdir(detailDir))
        .filter((file) => file.endsWith(".png"))
        .sort()
        .map((file) => ({ path: path.join(detailDir, file) }))
    : undefined;
  const customFile = await readIfExists(
    path.join(characterDir, "custom-parts.json"),
  );
  const customInputs =
    customFile === null ? {} : JSON.parse(customFile.toString());
  const { customParts: customEntries, armsBehind } = customInputs;
  if (
    customFile !== null &&
    (!Array.isArray(customEntries) ||
      !customEntries.every(
        (entry) =>
          entry !== null &&
          typeof entry === "object" &&
          typeof entry.file === "string",
      ))
  ) {
    throw new Error(
      `corpus/${name}/custom-parts.json: expected { "customParts": [{ "file": ..., ...}], "armsBehind"?: [...] }`,
    );
  }
  // A misspelt key would rig without its input and pass as the baseline.
  const unknownCustomKey = Object.keys(customInputs).find(
    (key) => !["customParts", "armsBehind"].includes(key),
  );
  if (unknownCustomKey !== undefined) {
    throw new Error(
      `corpus/${name}/custom-parts.json: unknown key ${JSON.stringify(unknownCustomKey)}`,
    );
  }
  const customParts = customEntries?.map(({ file, ...entry }) => ({
    ...entry,
    path: path.join(characterDir, "custom", file),
  }));
  const bakesFile = await readIfExists(path.join(characterDir, "bakes.json"));
  const bakes =
    bakesFile === null ? undefined : JSON.parse(bakesFile.toString()).bakes;
  if (
    bakesFile !== null &&
    (bakes === null || typeof bakes !== "object" || Array.isArray(bakes))
  ) {
    throw new Error(`corpus/${name}/bakes.json: expected { "bakes": {...} }`);
  }
  const channelsFile = await readIfExists(
    path.join(characterDir, "extra-channels.json"),
  );
  const channels =
    channelsFile === null ? undefined : JSON.parse(channelsFile.toString());
  if (
    channelsFile !== null &&
    (channels === null ||
      typeof channels !== "object" ||
      !Array.isArray(channels.extraParameters) ||
      (channels.targets !== undefined && !Array.isArray(channels.targets)))
  ) {
    throw new Error(
      `corpus/${name}/extra-channels.json: expected { "extraParameters": [...], "extraPhysics"?: [...], "targets"?: [...] }`,
    );
  }
  // A misspelt key would rig without its spring and pass as the baseline.
  const unknownKey = Object.keys(channels ?? {}).find(
    (key) => !["extraParameters", "extraPhysics", "targets"].includes(key),
  );
  if (unknownKey !== undefined) {
    throw new Error(
      `corpus/${name}/extra-channels.json: unknown key ${JSON.stringify(unknownKey)}`,
    );
  }
  // The generator checks the entries themselves; the targets follow the
  // bakes' own, as the plugin assembles them.
  const allBakes =
    channels?.targets === undefined || channels.targets.length === 0
      ? bakes
      : { ...bakes, targets: [...(bakes?.targets ?? []), ...channels.targets] };

  const eyesFile = await readIfExists(path.join(characterDir, "eye-sets.json"));
  const eyeEntries =
    eyesFile === null ? undefined : JSON.parse(eyesFile.toString()).eyeSets;
  if (
    eyesFile !== null &&
    (!Array.isArray(eyeEntries) ||
      eyeEntries.length === 0 ||
      !eyeEntries.every((entry) => typeof entry?.dir === "string"))
  ) {
    throw new Error(
      `corpus/${name}/eye-sets.json: expected { "eyeSets": [{ "expression", "dir" }] }`,
    );
  }
  const eyeSets = eyeEntries?.map(({ expression, dir }) => {
    const pair = (kind) => ({
      L: path.join(characterDir, dir, `${kind}_L.png`),
      R: path.join(characterDir, dir, `${kind}_R.png`),
    });
    // Stella's face is already bare. The old covers draw a vertical line
    // where the shorter locks now leave the temple visible.
    const eyes = pair("eyes");
    return name === "stella"
      ? { expression, eyes }
      : { expression, eyes, covers: pair("cover") };
  });

  const mouthFile = await readIfExists(
    path.join(characterDir, "closed-mouth.json"),
  );
  const mouth =
    mouthFile === null ? undefined : JSON.parse(mouthFile.toString());
  // The rig checks the points and the ink's size.
  if (
    mouthFile !== null &&
    (mouth === null ||
      typeof mouth !== "object" ||
      !Array.isArray(mouth.line) ||
      (mouth.ink !== undefined && typeof mouth.ink !== "string") ||
      Object.keys(mouth).some((key) => !["line", "ink"].includes(key)))
  ) {
    throw new Error(
      `corpus/${name}/closed-mouth.json: expected { "line": [[x, y], ...], "ink"?: <file> }`,
    );
  }
  const closedMouth = mouth && {
    line: mouth.line,
    ...(mouth.ink !== undefined && {
      inkPath: path.join(characterDir, mouth.ink),
    }),
  };

  return {
    layers,
    customParts,
    bakes: allBakes,
    extraParameters: channels?.extraParameters,
    extraPhysics: channels?.extraPhysics,
    eyeSets,
    armsBehind,
    closedMouth,
    detailLayers,
  };
}

// The stored pictures leave specks of the jaw on the neck. Replace that
// rectangle, including its transparent edges, before packing the atlas.
// Keep the cut and its report together and untouched in the scratch dir.
async function paintNeck(characterDir, scratch, layers) {
  const at = { "twin-picture": [411, 435], "wave-arms": [494, 231] }[
    path.basename(characterDir)
  ];
  if (!at) return;
  const [left, top] = at;
  const body = layers.find((l) => path.basename(l.path) === "body.png");
  const rgba = (file) =>
    sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data, info } = await rgba(body.path);
  const patch = await rgba(path.join(characterDir, "neck.png"));
  if (
    left + patch.info.width > info.width ||
    top + patch.info.height > info.height
  )
    throw new Error(`${characterDir}/neck.png extends outside the cut body`);
  const stride = patch.info.width * 4;
  // The demo hides this rectangle. A new speck in the cut must still
  // change the baseline even when the painted model is byte-identical.
  const raw = createHash("sha256");
  for (let y = 0; y < patch.info.height; y++) {
    const dst = ((top + y) * info.width + left) * 4;
    raw.update(data.subarray(dst, dst + stride));
    patch.data.copy(data, dst, y * stride, (y + 1) * stride);
  }
  const dir = path.join(scratch, "paint");
  await mkdir(dir, { recursive: true });
  body.path = path.join(dir, "body.png");
  await sharp(data, { raw: info }).png().toFile(body.path);
  return raw.digest("hex");
}

/**
 * A picture entry's rig inputs: the picture cut into layers in place, the
 * custom parts its landmarks declare (each hung from `hair_back` at its tie),
 * and their bakes from `pictureBakes`. A cut that fails stops the run: there
 * is nothing to rig. `part.box` is `[x0, y0, x1, y1]`, both corners inside.
 */
async function pictureInputs(
  name,
  characterDir,
  picture,
  rigPlan,
  decomposition,
) {
  const scratch = path.join(cutDir, name);
  await mkdir(scratch, { recursive: true });
  const mouth = {};
  // Exercise the two files that ship with the import skill at Wave's small size.
  const lipDir =
    name === "wave-arms"
      ? path.join("plugin", "skills", "iki-import-illustration", "assets")
      : characterDir;
  for (const [key, file] of [
    ["mouthKeyed", "mouth_keyed.png"],
    ["mouthInterior", "mouth_interior.png"],
  ]) {
    if (await isFile(path.join(lipDir, file))) {
      mouth[key] = path.join(lipDir, file);
    }
  }
  const cut = await cutLayersFromIllustration({
    imagePath: picture,
    landmarks: JSON.parse(
      await readFile(path.join(characterDir, "landmarks.json"), "utf8"),
    ),
    outputDir: scratch,
    keepDrawnLine: name === "wave-arms",
    ...mouth,
    ...(decomposition === undefined
      ? {}
      : { decomposition: { layers: decomposition.layers } }),
    ...(decomposition?.faceFeatures !== undefined && {
      faceFeatures: decomposition.faceFeatures,
    }),
  });
  if (!cut.ok) {
    console.error(`${name}: ${cut.error}`);
    process.exit(1);
  }
  if (!cut.passed) {
    console.error(
      `${name}: cut failed: ${cut.checks
        .filter((c) => !c.pass && c.level === "fail")
        .map((c) => c.id)
        .join(", ")}`,
    );
    process.exit(1);
  }
  const layers = cut.layers.map((layer) => ({ path: layer.path }));
  const rawNeckSha256 = await paintNeck(characterDir, scratch, layers);
  const customParts = cut.customParts.map((part) => ({
    id: part.id,
    path: part.path,
    anchor: "hair_back",
    tie: part.tie,
    after: part.after,
  }));
  const bakes =
    customParts.length === 0
      ? undefined
      : await pictureBakes(
          name,
          path.join(scratch, "bare.iki"),
          { layers, quantizeColors: 256, rigPlan, customParts },
          cut.customParts.map((part) => part.box),
        );
  const { eyeSets, lifts } = await liftEyeSets(name, characterDir, scratch);
  return {
    layers,
    customParts,
    bakes,
    cut,
    rawNeckSha256,
    eyeSets,
    lifts,
    drawnArms: cut.drawnArms,
    detailLayers: cut.detailLayers?.map(({ path }) => ({ path })),
  };
}

/**
 * The entry's drawn expression eyes, when it has `eye-sets.json`: each redraw
 * is lifted from the cut's layers into `eyes_<expression>/` of the scratch
 * directory (cleared first: the lift refuses an existing directory), as the
 * import skill's Step 11 does. A lift that is refused stops the run, as a
 * failed cut does.
 */
async function liftEyeSets(name, characterDir, scratch) {
  const file = await readIfExists(path.join(characterDir, "eye-sets.json"));
  if (file === null) {
    return {};
  }
  const entries = JSON.parse(file.toString()).eyeSets;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(
      `corpus/${name}/eye-sets.json: expected { "eyeSets": [{ "expression", "redraw", "crop": { x, y, w, h } }] }`,
    );
  }
  const eyeSets = [];
  const lifts = [];
  for (const { expression, redraw, crop } of entries) {
    // The expression builds a path to clear, so check it before liftEyeSet does.
    if (!isEyeSetExpressionId(expression)) {
      throw new Error(
        `corpus/${name}/eye-sets.json: expression must be a plain identifier, got ${JSON.stringify(expression)}`,
      );
    }
    await rm(path.join(scratch, `eyes_${expression}`), {
      recursive: true,
      force: true,
    });
    const lift = await liftEyeSet({
      imagePath: path.join(characterDir, "picture.png"),
      layersDir: scratch,
      redrawPath: path.join(characterDir, redraw),
      crop,
      expression,
      outputDir: scratch,
    });
    if (!lift.ok) {
      console.error(`${name}: lift ${expression}: ${lift.error}`);
      process.exit(1);
    }
    eyeSets.push(lift.entry);
    lifts.push({ expression, lift });
  }
  return { eyeSets, lifts };
}

/** J0, whose value at j √(1 − s) is the swing of a hanging strand. */
function j0(x) {
  let sum = 0;
  for (let i = 0; i < 32; i++) {
    sum += Math.cos(x * Math.sin(((i + 0.5) / 32) * Math.PI));
  }
  return sum / 32;
}

/** What a tail's lattice row `depth` (0 to 1 down its box) adds to its tie's
 *  displacement, canvas px: nothing down to the first row under the tie. On a
 *  nod it goes out, to its own side of the face, and an eighth as far up. */
function tailSwing(param, value, depth, tie, [, y0, , y1], faceX) {
  const height = y1 - y0 + 1;
  const root = Math.ceil(((tie[1] - y0) / height + 0.02) * 12) / 12;
  const s = root < 1 ? (depth - root) / (1 - root) : 0;
  if (s <= 0) return [0, 0];
  const { at, root: j, closes } = TAIL_SWING[param];
  const by =
    Math.sign(value) * at[Math.abs(value)] * height * j0(j * Math.sqrt(1 - s));
  if (closes === undefined) return [by, 0];
  const out = Math.max(by, -closes * height);
  return [tie[0] < faceX ? -out : out, -out / 8];
}

/**
 * The tails' bakes, computed rather than kept as data: the recipe is a few
 * lines and the picture is the input. Each part hangs from its knot: on every
 * ParamAngleX, ParamAngleY and ParamAngleZ stop, all 14 points of its 1x6
 * lattice take `hair_back`'s displacement at its tie, read with `probeRig` on
 * a bare rig (so it stays plumb on a roll); on the back hair's four swings it
 * takes the same plus a swing of its own, on a 1x12 lattice (`tailSwing`).
 * This is the bake the plugin's `iki-import-illustration` skill gives users
 * (`custom-parts.md`, "The bake"). Sample the eased nod at its own stops.
 */
async function pictureBakes(name, barePath, rigInput, boxes) {
  const parts = rigInput.customParts;
  const bare = await autoRigFromLayers({ ...rigInput, outputPath: barePath });
  if (!bare.ok) {
    console.error(`${name}: bare rig: ${bare.error}`);
    process.exit(1);
  }
  const stops = [
    ["ParamAngleX", [-30, -15, 15, 30]],
    ["ParamAngleY", [-30, -20, -10, 10, 20, 30]],
    ["ParamAngleZ", [-30, -20, -10, 10, 20, 30]],
    ...Object.keys(TAIL_SWING).map((param) => [param, [-20, -6, 6, 20]]),
  ];
  const queries = stops.flatMap(([param, values]) =>
    values.map((value) => ({
      op: "displacement",
      part: "hair_back",
      points: parts.map((part) => part.tie),
      pose: { [param]: value },
    })),
  );
  const probe = await probeRig({ modelPath: barePath, queries });
  if (!probe.ok) {
    console.error(`${name}: probe: ${probe.error}`);
    process.exit(1);
  }
  const model = JSON.parse(await readFile(barePath, "utf8"));
  const face = model.parts.find((part) => part.id === "face");
  const faceX = model.canvas.width / 2 + face.transform.x;
  const targets = [];
  let q = 0;
  for (const [param, values] of stops) {
    const atStop = values.map(() => probe.results[q++].points);
    parts.forEach((part, k) => {
      const rows = param in TAIL_SWING ? 12 : 6;
      const lattice = (value, [dx, dy]) =>
        Array.from({ length: rows + 1 }, (_, row) => {
          const [sx, sy] =
            param in TAIL_SWING
              ? tailSwing(param, value, row / rows, part.tie, boxes[k], faceX)
              : [0, 0];
          const share = param.startsWith("ParamHairBackLift")
            ? CUT_TAIL_NOD_SHARE
            : CUT_TAIL_SHARE;
          const point = [dx + share * sx, dy + share * sy].map(
            (v) => Math.round(v * 1000) / 1000,
          );
          return [point, point];
        }).flat();
      targets.push({
        id: `${part.id}-${param}`,
        param,
        parts: [part.id],
        grid: { cols: 1, rows },
        stops: Object.fromEntries(
          values.map((value, v) => {
            const at = atStop[v][k];
            if (at === null) {
              throw new Error(
                `corpus/${name}: ${part.id}'s tie is off hair_back at ${param} ${value}`,
              );
            }
            return [String(value), lattice(value, at)];
          }),
        ),
      });
    });
  }
  return { targets };
}

function summary(name, metrics) {
  const turn =
    metrics.turn === null
      ? "no turn"
      : `turn eyeShift ${metrics.turn.achieved.eyeShift.toFixed(3)} farEyeRatio ${metrics.turn.achieved.farEyeRatio.toFixed(4)} clamped ${JSON.stringify(metrics.turn.clamped)}`;
  return [
    `${name}: ${metrics.partCount} parts`,
    `${metrics.parameterCount} params`,
    `atlas ${metrics.atlasBytes} B`,
    `model ${metrics.modelBytes} B`,
    turn,
    `${metrics.patches?.length ?? 0} patches`,
    `${metrics.folds.offenders.length} fold offenders over ${metrics.folds.poses} poses`,
    `${metrics.physics.filter((target) => target.kind !== "ok").length} physics offenders of ${metrics.physics.length}`,
  ].join(", ");
}

function round3(value) {
  return value === null ? null : Math.round(value * 1000) / 1000;
}

/** Every number in `value` (however nested) to four significant digits. */
function round(value) {
  return typeof value === "number"
    ? Number(value.toPrecision(4))
    : Array.isArray(value)
      ? value.map(round)
      : value !== null && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([key, v]) => [key, round(v)]),
          )
        : value;
}

/** The cut's verdict and each check by its id (so a diff names the check),
 *  values to four significant digits: they run from fractions of a percent
 *  to pixel counts. */
function cutMetrics(cut) {
  return {
    passed: cut.passed,
    checks: Object.fromEntries(
      cut.checks.map((check) => [
        check.id,
        {
          level: check.level,
          pass: check.pass,
          value:
            check.value === null ? null : Number(check.value.toPrecision(4)),
        },
      ]),
    ),
    // Only a cut made with a decomposition has the key.
    ...(cut.decomposition === undefined
      ? {}
      : { decomposition: round(cut.decomposition) }),
    // Only a cut made with `faceFeatures` has the key.
    ...(cut.faceFeatures !== undefined && {
      faceFeatures: round(cut.faceFeatures),
    }),
  };
}

/** The lift's numbers to four significant digits, like the cut's checks. */
function liftMetrics({ expression, lift }) {
  return {
    expression,
    registration: round(lift.registration),
    colourOffset: round(lift.colourOffset),
    outsideChangedShare: round(lift.outsideChangedShare),
    sides: round(lift.sides),
    warnings: lift.warnings,
  };
}

/** The gate's verdict and each part's worst readings, rounded like the physics numbers. */
function customPartMetrics(gate) {
  return {
    ok: gate.ok,
    poses: gate.poses,
    parts: gate.parts.map((part) => ({
      id: part.id,
      ok: part.ok,
      folds: { ratio: round3(part.folds.ratio), pose: part.folds.pose },
      tiePx: round3(part.tie.px),
      slide: {
        px: round3(part.slide.slide.px),
        onAnchorPx: round3(part.slide.onAnchor.px),
      },
      exposed: {
        hiddenPx: part.exposed.hiddenPx,
        noTurnPx2: round3(part.exposed.noTurn.px2),
        turningPx2: round3(part.exposed.turning?.px2 ?? null),
      },
      ...(part.rigid === undefined ? {} : { rigidPx: round3(part.rigid.px) }),
      ...(part.hidden === undefined
        ? {}
        : {
            hidden: {
              atRest: round3(part.hidden.atRest),
              leftOut: part.hidden.leftOut,
            },
          }),
      tip: part.tip.map((tip) => ({
        param: tip.param,
        fromBare: tip.ends.map((end) => round3(end.fromBare)),
        travel: round3(tip.travel),
      })),
    })),
  };
}

/** Every leaf that differs between `a` and `b`, as `<path>: <a> → <b>`. */
function diffLeaves(a, b, at) {
  const bothObjects =
    a !== null &&
    b !== null &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b);
  if (!bothObjects) {
    return isDeepStrictEqual(a, b)
      ? []
      : [`${at}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
  }
  const keys = Array.isArray(a)
    ? Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i)
    : [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return keys.flatMap((key) =>
    diffLeaves(
      a[key],
      b[key],
      Array.isArray(a) ? `${at}[${key}]` : at === "" ? key : `${at}.${key}`,
    ),
  );
}

function withoutTextures(modelFile) {
  const {
    textures: _textures,
    generator: _generator,
    ...rest
  } = JSON.parse(modelFile.toString());
  return rest;
}

/** What a committed model says made it, and the hash of its bytes without
 * that, as the rig wrote them. A file that is missing or does not parse (a
 * merge's conflict markers) has neither and reads as stale. */
function committedModel(file) {
  try {
    const { generator, ...rest } = JSON.parse(file);
    return {
      generator,
      sha256: sha256(generator === undefined ? file : JSON.stringify(rest)),
    };
  } catch {
    return { generator: undefined, sha256: null };
  }
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The file's bytes, or null when it does not exist. */
async function readIfExists(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function isFile(file) {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function isDirectory(dir) {
  try {
    return (await stat(dir)).isDirectory();
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}
