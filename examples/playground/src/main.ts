import { IkiMotion, IkiPlayer, type IkiView } from "@ikijs/engine";
import {
  DEFAULT_FADE_SECONDS,
  DEFAULT_LOOP,
  type IkiExpression,
  type IkiModel,
  parseIkiModel,
  StandardParameter,
} from "@ikijs/format";
import { faceIn, gazeAt } from "./gaze";
import { linesFor, Voice, type VoiceLine } from "./voice";

const canvas = document.getElementById("iki") as HTMLCanvasElement;
const controls = document.getElementById("controls") as HTMLDivElement;
const stage = document.getElementById("stage")!;
const voiceRow = document.getElementById("voice")!;
const animations = document.getElementById("animations")!;
const modelSelect = document.getElementById("model") as HTMLSelectElement;
const fileInput = document.getElementById("file") as HTMLInputElement;
const idleCheckbox = document.getElementById("idle") as HTMLInputElement;
const modelError = document.getElementById("error")!;
const loading = document.getElementById("loading")!;
const drop = document.getElementById("drop")!;

// A full body is framed in a view this many times its width. 2.5 holds the
// rig's declared ranges in their worst combination with headroom: the arms
// reach 580 px past the box on a 1100-wide model, and the view leaves 825.
const FULL_BODY_VIEW_WIDTH = 2.5;

const player = new IkiPlayer(canvas);
// start() may be called any time, but nothing renders until the first load()
// resolves. load() swaps the model atomically — you never see a partial frame.
player.start();

// One slider per parameter, kept in a registry so the dev API can mirror
// programmatic parameter changes back into the UI.
const slidersById = new Map<
  string,
  { slider: HTMLInputElement; readout: HTMLSpanElement }
>();

// The most recently loaded parsed model — startIdle constructs the motion
// drivers from it.
let parsedModel: ReturnType<typeof parseIkiModel> | undefined;

// Single write path: sets the value on the player, then syncs slider + readout
// from what the engine actually stored. Used by the slider handlers, the motion
// loop, and the dev setParam API.
function mirrorParam(id: string, value: number): void {
  player.setParameter(id, value);
  // Read back rather than re-deriving the clamp: the engine owns the range
  // (and drops non-finite writes), so this is the one value guaranteed in sync.
  const v = player.getParameter(id);
  const ui = slidersById.get(id);
  if (ui) {
    ui.slider.value = String(v);
    ui.readout.textContent = Number(ui.slider.value).toFixed(2);
  }
}

// Build one slider per parameter. A real host (Charivo's render adapter) drives
// these same ids from lip-sync RMS, gaze, blink timers, and expressions.
function buildControls(): void {
  controls.replaceChildren();
  slidersById.clear();
  for (const param of player.getParameters()) {
    const wrap = document.createElement("div");
    wrap.className = "control";

    const def = player.getParameter(param.id);
    const label = document.createElement("label");
    const name = document.createElement("span");
    name.textContent = param.name ?? param.id;
    const readout = document.createElement("span");
    readout.textContent = def.toFixed(2);
    label.append(name, readout);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.id = "slider-" + slidersById.size;
    label.htmlFor = slider.id;
    readout.setAttribute("aria-hidden", "true");
    slider.min = String(param.min);
    slider.max = String(param.max);
    slider.step = String((param.max - param.min) / 100);
    slider.value = String(def);
    slider.addEventListener("input", () => {
      // Idle rewrites the pose every frame, so a slider dragged under it would
      // snap straight back: a drag hands the pose to the user. (Only the user's
      // own changes fire "input"; the loop's writes to the slider do not.)
      // Read first: pausing ends a line, which resets the mouth's slider.
      const value = Number(slider.value);
      pauseIdle();
      // Route through mirrorParam so the readout tracks the engine's clamp.
      mirrorParam(param.id, value);
    });

    wrap.append(label, slider);
    controls.append(wrap);
    slidersById.set(param.id, { slider, readout });
  }
}

// --- Idle motion loop ----------------------------------------------------------

let idleRafId: number | undefined;
// The running loop's drivers, which the play buttons drive too; undefined
// while the loop is stopped.
let motion: IkiMotion | undefined;

// The cursor (or a finger) over the stage, which the character looks at; over
// the panel it looks around by itself.
let pointer: { x: number; y: number } | undefined;
let face = { x: 0.5, y: 0.4 };
for (const type of ["pointerdown", "pointermove"] as const)
  stage.addEventListener(type, (e) => {
    pointer = { x: e.clientX, y: e.clientY };
  });
for (const type of ["pointerleave", "pointercancel"] as const)
  stage.addEventListener(type, () => {
    pointer = undefined;
  });

function startIdle(): void {
  // Idempotent: do nothing if already running.
  if (idleRafId !== undefined) return;
  // Nothing to drive until the first model lands; the post-load startIdle()
  // call below starts the loop then.
  if (parsedModel === undefined) return;

  // Construct a fresh instance each start so the first update always
  // establishes a clean time base (no leftover prevNowMs from a prior run).
  // The drivers read the live pose straight off the player and write through
  // mirrorParam so the sliders track them; the player renders on its OWN
  // render loop (drivers/rendering decoupled — no same-frame render guarantee).
  const drivers = new IkiMotion(
    parsedModel,
    (id) => player.getParameter(id),
    mirrorParam,
  );
  motion = drivers;
  // A fresh IkiMotion is back on Idle.
  syncLoopButtons();

  let lastMs = performance.now();
  function frame(): void {
    const now = performance.now();
    if (fading && (fading.leftMs -= Math.min(50, now - lastMs)) <= 0)
      fading = undefined;
    lastMs = now;
    if (pointer) {
      const gaze = gazeAt(
        pointer,
        face,
        canvas.getBoundingClientRect(),
        stage.getBoundingClientRect(),
      );
      drivers.setGazeTarget(gaze.x, gaze.y);
    } else drivers.clearGazeTarget();
    drivers.update(now);
    // After update(), whose expressions may write the mouth too.
    const open = voice.mouthOpen(now) ?? (fading ? 0 : undefined);
    if (open !== undefined) mirrorParam(StandardParameter.MouthOpen, open);
    idleRafId = requestAnimationFrame(frame);
  }
  idleRafId = requestAnimationFrame(frame);
}

function stopIdle(): void {
  // The loop is what moves the mouth, so a line cannot outlive it.
  const held = [playing?.expression, fading?.expression];
  stopLine();
  fading = undefined;
  // Nothing is left to fade the line's expression out, so drop it here.
  for (const { parameter } of held.flatMap((e) => e?.parameters ?? [])) {
    const rest = player.getParameters().find((p) => p.id === parameter);
    if (rest) mirrorParam(parameter, rest.default);
  }
  if (idleRafId !== undefined) {
    cancelAnimationFrame(idleRafId);
    idleRafId = undefined;
  }
  motion = undefined;
  syncLoopButtons();
}

/** Hands the pose to the user's own slider. */
function pauseIdle(): void {
  if (!idleCheckbox.checked) return;
  idleCheckbox.checked = false;
  stopIdle();
}

/** Turns the loop back on for what only runs inside it. */
function ensureIdle(): void {
  if (idleCheckbox.checked) return;
  idleCheckbox.checked = true;
  startIdle();
}

// --- Voice ---------------------------------------------------------------------

const voice = new Voice();
// The line playing: its button, pressed meanwhile, and the expression it holds.
let playing:
  | { button: HTMLButtonElement; expression?: IkiExpression }
  | undefined;
// Under the buttons: what the line playing says, else what the row is.
const voiceNote = document.createElement("p");
const VOICE_NOTE =
  "AI-generated voice. The engine has no audio: this page sets Mouth Open from the recording's loudness, as your app would.";
// The last line's expression while it fades out. One that opens the mouth (a
// laugh) would pop it open again, so the mouth is held shut meanwhile. Counted
// in frames, as the engine's fade is: a hidden tab stops both.
let fading: { expression: IkiExpression; leftMs: number } | undefined;

function stopLine(): void {
  if (!playing) return;
  const { button, expression } = playing;
  playing = undefined;
  voice.stop();
  button.setAttribute("aria-pressed", "false");
  voiceNote.textContent = VOICE_NOTE;
  if (expression) {
    motion?.stopExpression();
    const fade = expression.fadeOut ?? DEFAULT_FADE_SECONDS;
    fading = { expression, leftMs: fade * 1000 + 50 };
  }
  const mouth = player
    .getParameters()
    .find((p) => p.id === StandardParameter.MouthOpen);
  if (mouth) mirrorParam(mouth.id, mouth.default);
}

/** The visitor picked the face themselves: the line's end leaves it alone. */
function keepExpression(): void {
  if (playing) playing.expression = undefined;
  fading = undefined;
}

async function playLine(
  line: VoiceLine,
  button: HTMLButtonElement,
): Promise<void> {
  stopLine();
  ensureIdle();
  const expression = parsedModel?.expressions?.find(
    (e) => e.id === line.expression,
  );
  if (expression) motion?.playExpression(expression.id);
  const current = { button, expression };
  playing = current;
  button.setAttribute("aria-pressed", "true");
  voiceNote.textContent = line.text;
  modelError.hidden = true;
  try {
    await voice.play(`${import.meta.env.BASE_URL}voice/${line.file}`, stopLine);
  } catch (err) {
    // Another line, or a stop, cut this one off while it was loading.
    if (playing !== current) return;
    stopLine();
    modelError.textContent = `Could not play the line: ${err instanceof Error ? err.message : String(err)}`;
    modelError.hidden = false;
  }
}

/** One button per recorded line; none on a model whose mouth cannot open. */
function buildVoiceControls(model: IkiModel, which: string): void {
  voiceRow.replaceChildren();
  if (!model.parameters.some((p) => p.id === StandardParameter.MouthOpen))
    return;
  const buttons = linesFor(which).map((line) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = line.label;
    button.title = line.text;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (playing?.button === button) stopLine();
      else void playLine(line, button);
    });
    return button;
  });
  const row = buttonRow("Talk", buttons);
  voiceNote.textContent = VOICE_NOTE;
  row.append(voiceNote);
  voiceRow.append(row);
}

idleCheckbox.addEventListener("change", () => {
  if (idleCheckbox.checked) startIdle();
  else stopIdle();
});

// Model picker for the models in public/: the four current ones first, then
// the older ones, marked Legacy as they fall well short of those; the editor's
// default model, and a local .iki file. They are the regression corpus's
// (corpus/README.md says what each one guards).
// `file` is the public/ model a fetched entry loads; switchModel looks it up.
const modelEntries: readonly { value: string; text: string; file?: string }[] =
  [
    {
      value: "stella",
      text: "Stella — made from one picture",
      file: "stella.iki",
    },
    { value: "kuro", text: "Kuro — moving cat ears", file: "kuro.iki" },
    {
      value: "ember",
      text: "Ember — full body from one picture",
      file: "ember.iki",
    },
    {
      value: "volt",
      text: "Volt — full body from one picture",
      file: "volt.iki",
    },
    {
      value: "hero",
      text: "Legacy: Twin (hero) — generated parts",
      file: "hero.iki",
    },
    {
      value: "twin-picture",
      text: "Legacy: Twin — cut from one picture",
      file: "twin-picture.iki",
    },
    {
      value: "twin-decomposed",
      text: "Legacy: Twin — cut with a layer decomposition",
      file: "twin-decomposed.iki",
    },
    {
      value: "twin-features",
      text: "Legacy: Twin — cut with the eyes and brows as layers",
      file: "twin-features.iki",
    },
    {
      value: "wave-arms",
      text: "Legacy: Wave — cut with drawn arms",
      file: "wave-arms.iki",
    },
    { value: "mint", text: "Legacy: Mint — full body", file: "mint.iki" },
    {
      value: "mint-locks",
      text: "Legacy: Mint — side locks",
      file: "mint-locks.iki",
    },
    {
      value: "silver-hood",
      text: "Legacy: Silver Hood — full body",
      file: "silver-hood.iki",
    },
    { value: "bob", text: "Legacy: Bob — bust", file: "bob.iki" },
    { value: "viola", text: "Viola — the editor's model", file: "viola.iki" },
    { value: "file", text: "Load a .iki file…" },
  ];
// "file" is the trigger entry (always re-selectable, opens the file dialog);
// "local" is added once a file has actually loaded, titled with its name.
let fileOption: HTMLOptionElement | undefined;
for (const { value, text } of modelEntries) {
  const opt = document.createElement("option");
  opt.value = value;
  opt.textContent = text;
  modelSelect.append(opt);
  if (value === "file") fileOption = opt;
}
document
  .getElementById("open")!
  .addEventListener("click", () => fileInput.click());
modelSelect.addEventListener("change", () => {
  if (modelSelect.value === "file") {
    modelSelect.value = loadedModelValue;
    fileInput.click();
    return;
  }
  void switchModel(modelSelect.value);
});
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  // Clear so re-choosing the same file still fires this event.
  fileInput.value = "";
  if (file) void switchModel("local", file);
});

// Only intercept files. Dropping text or a link should not show a model target.
window.addEventListener("dragover", (event) => {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  drop.hidden = false;
});
window.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) drop.hidden = true;
});
window.addEventListener("drop", (event) => {
  drop.hidden = true;
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  event.preventDefault();
  if (files.length !== 1 || !/\.(iki|json)$/i.test(files[0].name)) {
    modelError.textContent = "Drop a single .iki or .json model file.";
    modelError.hidden = false;
    return;
  }
  void switchModel("local", files[0]);
});

// Monotonic token so a slow fetch can't clobber a newer selection: only the
// most recent switchModel call is allowed to load and restart the drivers.
let modelSwitchSeq = 0;
// The picker value of the model actually loaded — the failure path rolls the
// select back to this so the UI never claims a model that didn't load. Empty
// until one has: the picker then shows nothing, and any entry can be picked.
let loadedModelValue = "";
// The raw model of the last successfully loaded local file, so re-selecting
// "local" (e.g. after switching away and back) doesn't need to reopen the
// file dialog.
let cachedLocalRaw: unknown;
// The "local" <option>, created on the first successful file load.
let localOption: HTMLOptionElement | undefined;

// BASE_URL-relative: models in public/ are served beside the page, so under a
// GitHub Pages sub-path build the fetch must carry the same base as the page.
async function fetchModel(file: string): Promise<unknown> {
  const res = await fetch(`${import.meta.env.BASE_URL}${file}`);
  if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
  return res.json();
}

async function switchModel(which: string, file?: File): Promise<void> {
  const seq = ++modelSwitchSeq;
  player.cancelLoad();
  loading.hidden = false;
  modelError.hidden = true;
  try {
    let raw: unknown;
    const fetched = modelEntries.find((e) => e.value === which)?.file;
    if (fetched) raw = await fetchModel(fetched);
    if (which === "local")
      raw = file ? JSON.parse(await file.text()) : cachedLocalRaw;
    if (seq !== modelSwitchSeq) return; // superseded while fetching
    await loadModel(raw, which);
    if (seq !== modelSwitchSeq) return; // superseded while loading
    if (which === "local" && file) {
      cachedLocalRaw = raw;
      if (!localOption) {
        if (!fileOption) {
          throw new Error(
            "Iki: model picker is missing the file trigger option",
          );
        }
        localOption = document.createElement("option");
        localOption.value = "local";
        modelSelect.insertBefore(localOption, fileOption);
      }
      localOption.textContent = file.name;
    }
    loadedModelValue = which;
    modelSelect.value = which;
    // Rebuild the motion drivers against the new model.
    if (idleCheckbox.checked) {
      stopIdle();
      startIdle();
    }
  } catch (err) {
    // Keep the current model on a failed switch, and say why on the stage:
    // someone opening their own .iki has no other way to learn what is wrong.
    console.error("Iki: model switch failed", err);
    if (seq !== modelSwitchSeq) return; // a newer switch owns the picker now
    modelSelect.value = loadedModelValue;
    const reason = err instanceof Error ? err.message : String(err);
    const message = `Could not load ${file?.name ?? which}: ${reason}`;
    modelError.textContent = message;
    modelError.hidden = false;
    // A failed first load has no previous model to keep on screen: try another,
    // and keep saying why the first one is not there.
    if (!parsedModel && which !== "viola") {
      const fallback = switchModel("viola");
      const fallbackSeq = modelSwitchSeq;
      await fallback;
      if (fallbackSeq !== modelSwitchSeq) return;
      modelError.textContent = message;
      modelError.hidden = false;
    }
  } finally {
    if (seq === modelSwitchSeq) loading.hidden = true;
  }
}

// Validate the model through the format parser — a real host does this for any
// untrusted .iki source. IkiFormatError is thrown here if the model is malformed.
// load() resolves to a report of any textures that failed to decode/upload; the
// rest of the model still renders. Controls are rebuilt against whatever
// parameters the loaded model declares.
async function loadModel(rawModel: unknown, which = "local"): Promise<void> {
  const parsed = parseIkiModel(rawModel);
  const { failedTextures, superseded } = await player.load(parsed);
  // A newer load() overtook this one, so the player never adopted `parsed`.
  // Adopting it here anyway would point the driver model at something that is
  // not on screen and rebuild the sliders from the wrong descriptors.
  if (superseded) return;
  stopLine();
  parsedModel = parsed;
  // A taller-than-wide model is a full body: frame it in a view wider than it.
  // A class sizes the canvas, not inline styles, so a caller's own
  // style.width/height set before the load keeps winning.
  const { width: modelW, height: modelH } = parsed.canvas;
  let view: IkiView;
  if (modelH > modelW) {
    view = {
      x: 0,
      y: 0,
      width: FULL_BODY_VIEW_WIDTH * modelW,
      height: modelH,
    };
    canvas.classList.add("full-body");
    canvas.style.setProperty(
      "--view-aspect",
      String((FULL_BODY_VIEW_WIDTH * modelW) / modelH),
    );
  } else {
    // A bust cut from a picture can touch the top edge even at rest. Reserve
    // room for breathing and tilting (a cat ear rises 69 px on a 1100 px
    // canvas). Measure once so the framing stays still as the character moves.
    // The square stage needs at least the width's height too, or a bust wider
    // than tall (Kuro's 1100 x 1005) floats above the stage's bottom edge.
    const bounds = player.getContentBounds();
    const top = bounds ? bounds.y + bounds.height / 2 : modelH / 2;
    const extra = Math.max(
      0,
      top + 0.08 * modelH - modelH / 2,
      modelW - modelH,
    );
    // Raising the centre by half the extra height keeps the bottom anchored.
    view = { x: 0, y: extra / 2, width: modelW, height: modelH + extra };
    canvas.classList.remove("full-body");
    canvas.style.removeProperty("--view-aspect");
  }
  player.setView(view);
  face = faceIn(parsed, view);
  buildControls();
  buildVoiceControls(parsed, which);
  buildAnimationControls(parsed);
  if (failedTextures.length > 0) {
    console.warn(
      `Iki: ${failedTextures.length} texture(s) failed to load`,
      failedTextures,
    );
  }
}

// One button per expression and per motion clip. The model is the catalog:
// the buttons come only from what it declares, never from a fixed list.
function buildAnimationControls(model: IkiModel): void {
  animations.replaceChildren();
  const expressions = model.expressions ?? [];
  const groups = Object.entries(model.motions ?? {});
  const loops = Object.entries(model.loops ?? {});
  loopButtons.clear();
  if (expressions.length === 0 && groups.length === 0 && loops.length === 0) {
    const note = document.createElement("p");
    note.textContent = "This model has no expressions, motions or loops.";
    animations.append(note);
    return;
  }
  if (expressions.length > 0) {
    animations.append(
      buttonRow("Expressions", [
        ...expressions.map((e) =>
          playButton(e.id, e.description, (m) => {
            keepExpression();
            m.playExpression(e.id);
          }),
        ),
        playButton("Stop", undefined, (m) => {
          keepExpression();
          m.stopExpression();
        }),
      ]),
    );
  }
  if (groups.length > 0) {
    animations.append(
      buttonRow(
        "Motions",
        groups.flatMap(([group, clips]) =>
          clips.map((clip, i) =>
            playButton(
              clips.length > 1 ? `${group} ${i}` : group,
              clip.description,
              (m) => m.playMotion(group, i),
            ),
          ),
        ),
      ),
    );
  }
  if (loops.length > 0) {
    // Idle always exists: procedural unless the model declares loops.Idle.
    const names = [
      DEFAULT_LOOP,
      ...loops.map(([group]) => group).filter((g) => g !== DEFAULT_LOOP),
    ];
    for (const name of names) {
      const description = model.loops?.[name]?.[0]?.description;
      loopButtons.set(
        name,
        playButton(name, description, (m) => {
          m.setLoop(name);
          syncLoopButtons();
        }),
      );
    }
    animations.append(buttonRow("Loops", [...loopButtons.values()]));
    syncLoopButtons();
  }
}

// The Loops row's buttons by loop name, so the pressed one can be re-read
// whenever the loop changes or the drivers are rebuilt or dropped.
const loopButtons = new Map<string, HTMLButtonElement>();

function syncLoopButtons(): void {
  const active = motion?.activeLoop();
  for (const [name, button] of loopButtons) {
    button.setAttribute("aria-pressed", String(name === active));
  }
}

function buttonRow(title: string, buttons: HTMLButtonElement[]): HTMLElement {
  const row = document.createElement("section");
  const heading = document.createElement("h3");
  heading.textContent = title;
  const list = document.createElement("div");
  list.className = "buttons";
  list.append(...buttons);
  row.append(heading, list);
  return row;
}

function playButton(
  label: string,
  title: string | undefined,
  play: (motion: IkiMotion) => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  if (title) button.title = title;
  button.addEventListener("click", () => {
    // Clips and expressions only run inside the motion loop, so a press with
    // it stopped turns it back on first instead of doing nothing.
    ensureIdle();
    if (motion) play(motion);
  });
  return button;
}

// A link can open on a model and a stage background: ?model=kuro&bg=light.
const query = new URLSearchParams(location.search);
const grounds: Record<string, string> = {
  light: "ground-paper",
  green: "ground-key",
};
const ground = grounds[query.get("bg") ?? ""];
if (ground)
  (document.getElementById(ground) as HTMLInputElement).checked = true;
// Share the sequence guard with file opens during the initial fetch.
await switchModel(
  modelEntries.find((e) => e.value === query.get("model") && e.file)?.value ??
    "stella",
);

// Dev-only injection API for Playwright visual tests (see
// .claude/skills/iki-visual-test). Stripped from production builds: in a vite
// build `import.meta.env.DEV` is false, so window.__iki is never attached.
if (import.meta.env.DEV) {
  // Stop the idle loop (and reflect that in the checkbox) so Playwright callers
  // get a deterministic frame — idle rAF would overwrite setParam/reset results
  // before nextFrame() settles. Human-facing default-on behavior is unchanged.
  function pauseIdleForDevOp(): void {
    stopIdle();
    idleCheckbox.checked = false;
  }

  window.__iki = {
    player,
    getParams: () => player.getParameters(),
    setParam: (id: string, value: number) => {
      pauseIdleForDevOp();
      mirrorParam(id, value);
    },
    reset: () => {
      pauseIdleForDevOp();
      for (const param of player.getParameters())
        mirrorParam(param.id, param.default);
    },
    load: (rawModel: unknown) => {
      pauseIdleForDevOp();
      return loadModel(rawModel);
    },
    nextFrame: () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  };
}
