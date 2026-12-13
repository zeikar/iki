import { IkiMotion, IkiPlayer } from "@ikijs/engine";
import { DEFAULT_LOOP, type IkiModel, parseIkiModel } from "@ikijs/format";
// The editor's default model, shared rather than copied: it has no textures, so
// it is bundled with the page and needs no fetch.
import { sampleModel } from "../../editor/src/sample-model";

const canvas = document.getElementById("iki") as HTMLCanvasElement;
const controls = document.getElementById("controls") as HTMLDivElement;
const panel = controls.parentElement!;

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
    slider.min = String(param.min);
    slider.max = String(param.max);
    slider.step = String((param.max - param.min) / 100);
    slider.value = String(def);
    slider.addEventListener("input", () => {
      // Idle rewrites the pose every frame, so a slider dragged under it would
      // snap straight back: a drag hands the pose to the user. (Only the user's
      // own changes fire "input"; the loop's writes to the slider do not.)
      if (idleCheckbox.checked) {
        idleCheckbox.checked = false;
        stopIdle();
      }
      const value = Number(slider.value);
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

  function frame(): void {
    drivers.update(performance.now());
    idleRafId = requestAnimationFrame(frame);
  }
  idleRafId = requestAnimationFrame(frame);
}

function stopIdle(): void {
  if (idleRafId !== undefined) {
    cancelAnimationFrame(idleRafId);
    idleRafId = undefined;
  }
  motion = undefined;
  syncLoopButtons();
}

// Build the "Idle" toggle once, outside buildControls(), so it survives every
// slider rebuild. Inserted as a sibling of #controls inside #panel.
const idleRow = document.createElement("div");
idleRow.className = "control";
const idleLabel = document.createElement("label");
const idleLabelText = document.createElement("span");
idleLabelText.textContent = "Idle";
const idleCheckbox = document.createElement("input");
idleCheckbox.type = "checkbox";
idleCheckbox.checked = true;
idleCheckbox.addEventListener("change", () => {
  if (idleCheckbox.checked) startIdle();
  else stopIdle();
});
idleLabel.append(idleLabelText, idleCheckbox);
idleRow.append(idleLabel);
panel.insertBefore(idleRow, controls);

// Model picker for the regression corpus models in public/ (Stella, cut from
// one finished picture, with drawn expression eyes; the hero, twin-tails, a
// bust with two baked custom-part tails, the far one going behind the head on
// a turn; twin-picture, the same character cut from one finished picture,
// beside it so the two ways of making a character compare; twin-decomposed,
// that cut again with an image model's layer decomposition of the picture;
// wave-arms, another picture cut with a decomposition whose arms turn on
// Arm L and Arm R; mint, mint with side locks and silver-hood, full bodies
// that declare a Wave; bob, a bust on the lip set), the vector sample, and a
// local .iki file.
// Stella leads so the select's default already names the model the page starts
// on. Built once, like the Idle row, so it survives the per-model control
// rebuilds.
const modelRow = document.createElement("div");
modelRow.className = "control";
const modelLabel = document.createElement("label");
const modelLabelText = document.createElement("span");
modelLabelText.textContent = "Model";
const modelSelect = document.createElement("select");
// `file` is the public/ model a fetched entry loads; switchModel looks it up.
const modelEntries: readonly { value: string; text: string; file?: string }[] =
  [
    {
      value: "stella",
      text: "Stella — cut from one picture",
      file: "stella.iki",
    },
    { value: "hero", text: "Twin (hero) — generated parts", file: "hero.iki" },
    {
      value: "twin-picture",
      text: "Twin — cut from one picture",
      file: "twin-picture.iki",
    },
    {
      value: "twin-decomposed",
      text: "Twin — cut with a layer decomposition",
      file: "twin-decomposed.iki",
    },
    {
      value: "wave-arms",
      text: "Wave — cut with drawn arms",
      file: "wave-arms.iki",
    },
    { value: "mint", text: "Mint — full body", file: "mint.iki" },
    { value: "mint-locks", text: "Mint — side locks", file: "mint-locks.iki" },
    {
      value: "silver-hood",
      text: "Silver Hood — full body",
      file: "silver-hood.iki",
    },
    { value: "bob", text: "Bob — bust", file: "bob.iki" },
    { value: "vector", text: "Vector sample" },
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
// Built once, beside the select, so it survives buildControls() rebuilds too.
const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.accept = ".iki,application/json";
fileInput.hidden = true;
modelSelect.addEventListener("change", () => {
  if (modelSelect.value === "file") {
    fileInput.click();
    return;
  }
  void switchModel(modelSelect.value);
});
// The dialog was dismissed without picking a file: roll the select back so it
// doesn't sit on the trigger entry claiming a model that was never loaded.
fileInput.addEventListener("cancel", () => {
  modelSelect.value = loadedModelValue;
});
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  // Clear so re-choosing the same file still fires this event.
  fileInput.value = "";
  if (file) void switchModel("local", file);
});
modelLabel.append(modelLabelText, modelSelect);
modelRow.append(modelLabel, fileInput);
panel.insertBefore(modelRow, controls);

// Why the last model switch failed, under the picker; hidden until one does.
const modelError = document.createElement("div");
modelError.className = "control error";
modelError.setAttribute("role", "alert");
modelError.hidden = true;
panel.insertBefore(modelError, controls);

// The play buttons for the loaded model, between the picker and the sliders;
// buildAnimationControls() refills it on every load.
const animations = document.createElement("div");
panel.insertBefore(animations, controls);

// Monotonic token so a slow fetch can't clobber a newer selection: only the
// most recent switchModel call is allowed to load and restart the drivers.
let modelSwitchSeq = 0;
// The picker value of the model actually loaded — the failure path rolls the
// select back to this so the UI never claims a model that didn't load.
let loadedModelValue = "stella";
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
  try {
    let raw: unknown = sampleModel;
    const fetched = modelEntries.find((e) => e.value === which)?.file;
    if (fetched) raw = await fetchModel(fetched);
    if (which === "local")
      raw = file ? JSON.parse(await file.text()) : cachedLocalRaw;
    if (seq !== modelSwitchSeq) return; // superseded while fetching
    await loadModel(raw);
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
      modelSelect.value = "local";
    }
    loadedModelValue = which;
    modelError.hidden = true;
    // Rebuild the motion drivers against the new model.
    if (idleCheckbox.checked) {
      stopIdle();
      startIdle();
    }
  } catch (err) {
    // Keep the current model on a failed switch, and say why under the picker:
    // someone opening their own .iki has no other way to learn what is wrong.
    console.error("Iki: model switch failed", err);
    if (seq !== modelSwitchSeq) return; // a newer switch owns the picker now
    modelSelect.value = loadedModelValue;
    const reason = err instanceof Error ? err.message : String(err);
    modelError.textContent = `Could not load ${file?.name ?? which}: ${reason}`;
    modelError.hidden = false;
  }
}

// Validate the model through the format parser — a real host does this for any
// untrusted .iki source. IkiFormatError is thrown here if the model is malformed.
// load() resolves to a report of any textures that failed to decode/upload; the
// rest of the model still renders. Controls are rebuilt against whatever
// parameters the loaded model declares.
async function loadModel(rawModel: unknown): Promise<void> {
  const parsed = parseIkiModel(rawModel);
  const { failedTextures, superseded } = await player.load(parsed);
  // A newer load() overtook this one, so the player never adopted `parsed`.
  // Adopting it here anyway would point the driver model at something that is
  // not on screen and rebuild the sliders from the wrong descriptors.
  if (superseded) return;
  parsedModel = parsed;
  // A taller-than-wide model is a full body: frame it in a view wider than it.
  // A class sizes the canvas, not inline styles, so a caller's own
  // style.width/height set before the load keeps winning.
  const { width: modelW, height: modelH } = parsed.canvas;
  if (modelH > modelW) {
    player.setView({
      x: 0,
      y: 0,
      width: FULL_BODY_VIEW_WIDTH * modelW,
      height: modelH,
    });
    canvas.classList.add("full-body");
    canvas.style.setProperty(
      "--view-aspect",
      String((FULL_BODY_VIEW_WIDTH * modelW) / modelH),
    );
  } else {
    player.setView();
    canvas.classList.remove("full-body");
    canvas.style.removeProperty("--view-aspect");
  }
  buildControls();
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
    animations.append(
      note("This model declares no expressions, motions or loops."),
    );
    return;
  }
  if (expressions.length > 0) {
    animations.append(
      buttonRow("Expressions", [
        ...expressions.map((e) =>
          playButton(e.id, e.description, (m) => m.playExpression(e.id)),
        ),
        playButton("Stop", undefined, (m) => m.stopExpression()),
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
  const active = motion?.activeLoop() ?? DEFAULT_LOOP;
  for (const [name, button] of loopButtons) {
    button.setAttribute("aria-pressed", String(name === active));
  }
}

function buttonRow(title: string, buttons: HTMLButtonElement[]): HTMLElement {
  const row = document.createElement("div");
  row.className = "control";
  const heading = document.createElement("div");
  heading.className = "row-title";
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
    if (!idleCheckbox.checked) {
      idleCheckbox.checked = true;
      startIdle();
    }
    if (motion) play(motion);
  });
  return button;
}

function note(text: string): HTMLElement {
  const line = document.createElement("div");
  line.className = "control note";
  line.textContent = text;
  return line;
}

// Start on Stella, the character the README and Charivo's playground show. She
// has to be fetched, and a switch's rollback is no use when nothing is on
// screen yet, so a failure falls back to the inline sample: the simpler model
// is a better first frame than an empty canvas.
try {
  await loadModel(await fetchModel("stella.iki"));
} catch (err) {
  console.error("Iki: Stella load failed, falling back to the sample", err);
  loadedModelValue = "vector";
  modelSelect.value = "vector";
  await loadModel(sampleModel);
}

// Checkbox is on by default; start the idle loop after the first model load.
// (An uncheck during the fetch is honoured too — the mirror image of
// startIdle()'s early return before a model has landed.)
if (idleCheckbox.checked) startIdle();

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
