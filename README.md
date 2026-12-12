<div align="center">

# Iki

<h3>The open-source Live2D alternative with AI rigging.</h3>

<sub>息 (breath) · 生き (life) · 粋 (chic)</sub>

English | [日本語](./README.ja.md) | [简体中文](./README.zh-CN.md)

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ Live demo](https://zeikar.dev/iki/)** · **[Rig a sample in the editor, no install](https://zeikar.dev/iki/editor/?sample)** · **[Use it in your page](#play-a-model)** · **[Make one with AI](#make-a-character-with-ai)**

</div>

<table align="center">
  <tr>
    <th>Drawn from a sentence</th>
    <th colspan="3">Cut from one finished picture</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/"><img src="./.github/assets/hero.gif" width="220" alt="An Iki character turning its head, blinking and talking, rendered by the engine." /></a></td>
    <td><a href="https://zeikar.dev/charivo/playground/"><img src="./.github/assets/stella-picture.png" width="220" alt="A finished front-facing picture of a lavender-haired girl in a cardigan." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/charivo/playground/"><img src="./.github/assets/stella-rigged.gif" width="220" alt="The same picture rigged by Iki, turning its head, blinking, then squeezing its eyes shut, laughing and looking shocked with eyes an image model drew." /></a></td>
  </tr>
</table>

<p align="center"><sub>Twin was drawn part by part from a sentence. Stella was cut from one picture, and an image model drew her open mouth, the hair her head hid and her expression eyes. Both were rigged by Iki's auto-rigger, with no hand rigging. See <a href="https://zeikar.dev/iki/">Twin live</a>, or <a href="https://zeikar.dev/charivo/playground/">talk to Stella</a>.</sub></p>

**Iki** is a free, MIT-licensed engine that plays animated 2D characters in a
web page — an alternative to Live2D and [Inochi2D](https://inochi2d.com/). Its
auto-rigger takes a character split into parts (face, eyes, mouth, hair…) and
wires them to move, which is what "rigging" means here: the character blinks,
looks around, talks, turns and nods, with hair that sways.

The auto-rigger is plain geometry measured from the layers: there is no model
to download, and it runs even in your browser. AI is optional: it draws or cuts the
parts, and the editor rigs layers you already have with no AI at all.

Status: early (0.x) and released often; until 1.0 the format can still change
([what it can't do yet](#what-it-is-not-yet)).

[Make one with AI](#make-a-character-with-ai) ·
[Rig your own layers](#auto-rig-layers-you-already-have) ·
[Use it in your page](#play-a-model) · [How it compares](#how-iki-compares) ·
[FAQ](#faq)

**Try it now, no install:**

- [Watch the editor rig a sample character](https://zeikar.dev/iki/editor/?sample)
- [Drive a finished character in the playground](https://zeikar.dev/iki/playground/)
- [Talk to Stella, Twin and Mint, with voice](https://zeikar.dev/charivo/playground/)
  in Charivo, my framework for talking AI characters

Start from whichever you have:

| A sentence                                                                                         | One finished picture                                                                                                  | Layers you already have                                                                                                                           |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ask for a character and an image model [draws every part](#draw-every-part); the plugin rigs them. | The plugin [cuts a front-facing bust into parts](#cut-a-picture-you-already-have) and paints in what each part hides. | One PNG per part, or a simple PSD of the same layers, is [rigged in the editor](#auto-rig-layers-you-already-have): no AI, no install, no upload. |
| _Needs:_ Claude Code or Codex (AI coding assistants) with the [plugin](#make-a-character-with-ai)  | _Needs:_ Claude Code or Codex with the plugin                                                                         | _Needs:_ only a browser                                                                                                                           |

Whichever way, you get one `.iki` file: plain JSON you own, textures included.
The WebGL runtime [plays it in any browser](#play-a-model), and your app drives
it by setting its mouth, gaze and expression, as
[Charivo](https://github.com/zeikar/charivo), my framework for talking AI
characters, does: in its live demo you can talk to
[Twin](https://charivo.vercel.app/?character=twin), the drawn character above, or
to [Mint](https://charivo.vercel.app/?character=mint), a full body, with
chat, voice and lip-sync.

## Make a character with AI

Two of the three ways in go through one plugin: have an image model **draw every
part**, or **cut a picture you already have** into parts. Either way you get a
rigged `.iki` model.

You need:

- [Claude Code](https://github.com/anthropics/claude-code) or
  [Codex](https://github.com/openai/codex)
- To draw parts: the Codex CLI's image tool, even from Claude Code, signed in
  with `codex login` on a ChatGPT plan. Each image is billed and takes a few
  minutes, and a character is fifteen to twenty images (some parts are drawn
  twice to pick the better one). Without Codex, the plugin hands you the
  prompts to run in another image tool.
- Node 22 or later for the tool server, and Chrome, Edge or Chromium to check
  the renders

See the plugin's [prerequisites](./plugin#prerequisites). Install the plugin in
Claude Code:

```
/plugin marketplace add zeikar/iki
/plugin install iki@iki
```

Or in Codex:

```bash
codex plugin marketplace add zeikar/iki
codex plugin add iki@iki
```

Start a new Codex session to load it. Both get the same thing: the plugin's
instructions ("skills") and the tool server the assistant calls (an MCP
server). See the [plugin installation guide](./plugin#codex) for a local
checkout.

### Draw every part

Ask for a character — _"make me an iki character: short copper bob, green
eyes, school uniform"_. The plugin:

1. **Draws** each part on its own with an image model — face, eyes, irises,
   brows, mouth, nose, front and back hair, torso.
2. **Composes and checks** them on one canvas (`compose_layers_from_parts`,
   `measure_layers`), catching the geometry that would break in motion.
3. **Rigs** them (`auto_rig_from_layers`): eyelid-fold blink, gaze, lip-sync,
   head turn, nod and tilt, brows, breathing and hair physics, written to a
   `.iki` model.

One pass gives a first draft, written to `iki-char/iki-character.iki` in the
folder you ran it from ([open it](#see-your-model-move); in a repository, add
`iki-char/` to `.gitignore`). Twin, at the top of this page, started as
one and was refined with the plugin's `iki-character-loop`.

### Cut a picture you already have

Hand the plugin one finished, front-facing picture — _"rig this picture so it
moves: `my-character.png`"_ — as in the capture below. Its
`iki-import-illustration` skill finds where the eyes, mouth and hair are on the picture (`view_illustration_grid`), cuts it into layers in place and
fills in what each layer hides (`cut_layers_from_illustration`), then rigs
them as above. The model keeps the picture's own pixels, so at rest it is your
picture. What the picture hides (the hair behind the shoulders, the clothes
under the hair) can be drawn by an image model and merged in only where other
layers cover it, so the rest pose stays your picture. With a Gemini API key the
skill can also, after asking you, get the picture separated into layers in one
request (sent to Google, billed to your key), which draws what the large
layers hide; without a key the picture is cut from landmarks as before, and the
rest pose is your picture either way. A closed mouth is
stretched open to talk, and a generated mouth talks more cleanly, resting on
the drawn mouth's own line (the skill asks before drawing anything). An image
model can also draw the eyes for the `squeeze` (`> <`), `laugh` and `surprised`
expressions, shown instead of the picture's eyes while that expression plays.

<p align="center">
  <img src="./.github/assets/import-picture.png" width="260" alt="A finished front-facing picture of a twin-tailed girl." />
  →
  <img src="./.github/assets/import-rigged.gif" width="260" alt="The same picture rigged with the plugin, turning its head, blinking and talking." />
</p>

<p align="center"><sub>Twin again, this time cut from one picture of her and rigged by the plugin. Her open mouth came from the skill's optional step. Stella, at the top of this page, went further: an agent also had an image model draw the back hair her head and shoulders hid and the body under her side locks.</sub></p>

It needs a front-facing bust on a plain background, with both eyes showing.

<details>
<summary>What pictures work</summary>

Precisely: a transparent or one-colour background, both eyes uncovered, and the
face at least about a quarter of the picture's width. A three-quarter view, a
hand or a prop over the face, or a busy background is turned away. In a full-body picture the arms stay painted on the
body and the face comes out too small, so crop it to a bust first, keeping a
little more below the chin than there is from the eyes to the chin: a crop that
ends just under the chin is turned away too.

</details>

## Auto-rig layers you already have

Art already separated into layers needs no AI and no install. Open the
[editor](https://zeikar.dev/iki/editor/), press **Import layer set** in the
right-hand panel, and pick one PNG per part, or a PSD of the same layers. The
auto-rigger measures them and rigs them in the browser, in seconds, and the
files never leave it. **Export .iki** downloads the model. No art at hand?
[Watch it rig a sample set](https://zeikar.dev/iki/editor/?sample), or press
**Try sample layers** in the editor.

Name each layer for its part (`face`, `eye_L`, `mouth`, `hair_front`…), all
at the same size, each part drawn where it sits on the character.

<details>
<summary>Layer names and PSD rules</summary>

`Eye-L`, `eye l` and `eye_L.png` all read as `eye_L`; `_L` and `_R` are the
character's own left and right, so `eye_L` is on the viewer's right.

| Layer                                                            | What it is                                                                                                                                                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `face` (required)                                                | The head's skin, drawn without the eyes                                                                                                                                                                   |
| `eye_L`, `eye_R` (required)                                      | Each eye. With `iris_*`, `lash_*` and `lash_lower_*` as layers of their own, the eye white alone: it folds shut under the lash, and the iris (with optional `pupil_*` and `highlight_*`) follows the gaze |
| `mouth`, or `mouth_inner` + `lip_lower` + `lip_upper` (required) | A closed mouth, with an optional `mouth_open` to cross-fade to; or a lip set that folds open, with optional `mouth_teeth` and `mouth_tongue`                                                              |
| `brow_L`, `brow_R`                                               | Brows, raised and angled by expressions                                                                                                                                                                   |
| `nose`                                                           | A nose drawn apart from the face, so it leads the head turn                                                                                                                                               |
| `hair_front`, `hair_back`, `hair_side_L`, `hair_side_R`          | Bangs and back hair, which sway on springs, and the locks beside the ears, rooted under the bangs (they need `hair_front`)                                                                                |
| `body`, `arm_L`, `arm_R`                                         | The torso, which breathes and turns, and hanging arms that raise and bend (they need `body`)                                                                                                              |
| `blush_L`, `blush_R`                                             | A cheek blush that rests faint and deepens with an expression                                                                                                                                             |
| `forearm_pose_L`, `forearm_pose_R`                               | A second forearm drawn raised, which swaps in to wave (they need the arm)                                                                                                                                 |

The rig is only as good as the separation: a face with the eyes painted on, or
hair in one piece, has nothing to move apart. A PSD has to be a plain stack of
those layers: every layer one visible raster part, named for its part, at normal
blend and full opacity. Delete a background or sketch layer, and merge groups,
masks, clipped layers and effects into their part; text, shape, smart-object
and adjustment layers are refused too, each by name (8-bit RGB, up to 64
megapixels, no PSB). For one flattened picture, use
[the cut](#cut-a-picture-you-already-have) above.

</details>

An agent or a script does the same from PNG paths with `auto_rig_from_layers`
in [`@ikijs/mcp`](./packages/mcp), and the function under both is
`generateIkiFromLayerSet` in [`@ikijs/editor`](./packages/editor#auto-rig).

## See your model move

Every way in ends with a `.iki` file: the editor's **Export .iki** downloads
it, and the plugin writes it in the folder you ran it from, usually under
`iki-char/`. Open the [playground](https://zeikar.dev/iki/playground/) and
choose **Load a .iki file…** in the **Model** list. Leave **Idle** on to watch it blink
and look around, press an expression, or drag a slider to pose it yourself
(that turns Idle off). To put it
in your own page, see [Play a model](#play-a-model).

## Play a model

A `.iki` file is played by [`@ikijs/engine`](./packages/engine), a WebGL2
runtime, on a `<canvas>` in your own page:

```bash
npm install @ikijs/engine @ikijs/format
```

```ts
import { IkiMotion, IkiPlayer } from "@ikijs/engine";
import { loadIkiModel, StandardParameter } from "@ikijs/format";

const canvas = document.querySelector("canvas")!;
// Your own file, or this one to start with: Twin, at the top of the page.
const url = "https://zeikar.dev/iki/playground/hero.iki";
const model = loadIkiModel(await (await fetch(url)).text());

const player = new IkiPlayer(canvas);
await player.load(model);

// Alive on its own: blinking, breathing, a wandering gaze, hair physics.
const motion = new IkiMotion(
  model,
  (id) => player.getParameter(id),
  (id, value) => player.setParameter(id, value),
);

let mouthOpen = 0; // 0 to 1, from your lip-sync

const tick = (now: number) => {
  motion.update(now);
  // What your app drives goes after update(), so it wins.
  player.setParameter(StandardParameter.MouthOpen, mouthOpen);
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
// Started after the tick, so each frame is drawn with the pose just set.
player.start();
```

That is the whole integration, in a module script. Give the canvas a CSS size
and the player fills it. The engine knows nothing about your app: you set
parameters (named sliders such as mouth open or head angle), and it draws.
Every auto-rigged model answers to the same
[standard parameter ids](./packages/format/src/parameters.ts), so nothing is
wired per model. From there:

- `motion.playExpression("smile")` plays an expression the model declares.
- `motion.playMotion("Nod", 0)` plays one of its motions.
- `motion.setLoop("Thinking")` switches the loop it idles in (an auto-rigged
  model has `Listening` and `Thinking`; `"Idle"` is always there). While
  `Thinking`, call `motion.clearGazeTarget()`: a held gaze target keeps the
  eyes, so the loop cannot turn them up and aside.
- `motion.setGazeTarget(x, y)` holds the eyes on a point, each from -1 to 1,
  and the head follows them.
- `player.setView` frames a full-body model
  ([`@ikijs/engine`](./packages/engine#usage)).

It runs wherever WebGL2 does: a browser, an Electron window, an OBS browser
source. There is no native or Unity runtime.

For a character that talks, you do not have to write that loop. In a Charivo
app, [`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki)
is the renderer for a `.iki` model, and Charivo's chat, voice, lip-sync and
expressions drive it.

## What it is not, yet

Iki is early (0.x). It rigs and plays characters; it is not a VTuber app.
There is no webcam face tracking, so something has to drive the character:
your code, or a host app such as [Charivo](https://github.com/zeikar/charivo).
Characters are front views that turn about 30° either way, not full 3D turns.
It cannot load Live2D models. And until 1.0 the `.iki` format can still change:
a newer release may refuse a model an older one saved
([details](./packages/format#stability)).

## How Iki compares

Live2D Cubism is the industry standard, and it is far more mature than Iki in
every dimension that matters to an artist — editor, tooling, ecosystem, and the
quality ceiling of what you can rig with it. [Inochi2D](https://inochi2d.com/)
is the established open-source project in this space. Iki is the one that
combines a permissive license, a plain-JSON format you own, and a rig an AI
agent can build, through the Claude Code / Codex plugin or any MCP client.

|                          | Live2D Cubism                                                                                                                                            | Inochi2D                     | Iki                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------- |
| License                  | Proprietary SDK license; a publication license is required to distribute, with exemptions for individuals and small businesses ([terms][live2d-license]) | BSD-2-Clause                 | **MIT** — free for commercial use                                                                 |
| Editor                   | Cubism Editor (paid PRO tier, free tier)                                                                                                                 | Inochi Creator (open source) | A browser editor that auto-rigs layers, and an editing library for tools (early)                  |
| Model format             | `.moc3`, compiled and proprietary                                                                                                                        | Open                         | Plain JSON, typed and validated                                                                   |
| Runtime                  | Native SDKs, including a Web SDK                                                                                                                         | Native (D)                   | TypeScript + WebGL2, `npm install`                                                                |
| An AI agent can build it | —                                                                                                                                                        | —                            | Yes: a Claude Code / Codex plugin that draws a character, or cuts one from a picture, and rigs it |
| Maturity                 | Industry standard                                                                                                                                        | Established                  | Early (0.x, schema still settling)                                                                |

[live2d-license]: https://www.live2d.com/en/sdk/license/

If you need production-grade 2D rigging today, use Cubism. If you want an open
web format you can script against, that is what this is. A longer
[comparison](https://zeikar.dev/iki/live2d-alternative/) also covers Spine,
and which one fits which job.

## Packages

| Package                                          | What it is                                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| [`@ikijs/engine`](./packages/engine)             | The WebGL2 runtime that plays a `.iki` model                                                                |
| [`@ikijs/format`](./packages/format)             | The `.iki` format: types, loader and validator                                                              |
| [`@ikijs/editor`](./packages/editor)             | The auto-rigger and an editing core with no screen of its own (commands, undo and redo), for building tools |
| [`@ikijs/mcp`](./packages/mcp)                   | The tool server an AI assistant calls (MCP): compose and check parts, cut a picture, rig, render poses      |
| [`plugin/`](./plugin)                            | The Claude Code / Codex plugin: the character skills and the tool server in one install                     |
| [Playground](https://zeikar.dev/iki/playground/) | Seven sample models to pose with sliders, or a `.iki` file of your own ([source](./examples/playground))    |
| [Editor](https://zeikar.dev/iki/editor/)         | Auto-rig layers, edit parts, deformers and physics, export a `.iki` ([source](./examples/editor))           |

## Quick start (this repo)

Needs Node 22.13 or later and pnpm 11.

```bash
pnpm install
pnpm build
pnpm playground   # open the Vite URL and drag the sliders
```

To contribute, see [CONTRIBUTING.md](./CONTRIBUTING.md).

## The `.iki` format

A model is one JSON document: a flat list of parts drawn back to front, the
parameters that move them, and optional deformers, physics, expressions,
motion clips and loops. One the tools write also records which versions made it
(`generator`). The schema's types, a small hand-written example, the left/right
convention and the stability rules are in
[`@ikijs/format`](./packages/format#the-model).

## FAQ

**Can I use this commercially?** Yes — MIT, for everything in this repo. Models
you make are yours.

**Is this AI rigging?** The rigging is automatic, and an AI agent drives it: it
draws or cuts the parts, reads the checks, tunes the rig's settings and rigs
the parts that have no standard name, such as twin tails. The rigger itself is
geometry measured from the layers' pixels, with no model to download, which is
why it also runs in the browser with no AI at all.

**Can it auto-rig a PSD?** Yes, a simple one: layers named by part, with
groups, masks and effects merged in. See
[Auto-rig layers you already have](#auto-rig-layers-you-already-have).

**Can it rig a single image?** Yes, through the plugin, which
[cuts one finished, front-facing picture](#cut-a-picture-you-already-have)
into layers and rigs those. It needs an AI coding assistant to read the
picture; there is no one-click upload.

**Can it load Live2D models?** No. `.moc3` is a proprietary compiled format;
Iki has its own open format and no importer for it.

**Do I need the editor to use it?** No. `@ikijs/engine` and `@ikijs/format`
are enough to [play a model](#play-a-model). The editor app is where you
auto-rig layers, and `@ikijs/editor` is for building authoring tools.

## Roadmap

[ROADMAP.md](./ROADMAP.md) tracks what has landed and what is deferred; each
package's changes are in [Releases](https://github.com/zeikar/iki/releases).

## License

MIT © Zeikar
