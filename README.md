<div align="center">

# Iki

<h3>The open-source Live2D alternative with AI rigging.</h3>

An open character format, an auto-rigger your AI agent can drive, and a web runtime. All MIT.

<sub>息 (breath) · 生き (life) · 粋 (chic)</sub>

English | [日本語](./README.ja.md) | [简体中文](./README.zh-CN.md)

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ Live demo: meet Stella](https://zeikar.dev/iki/playground/)** · **[Rig a sample in your browser](https://zeikar.dev/iki/editor/?sample)** · **[Make one with AI](#make-a-character-with-ai)** · **[Use it in your page](#play-a-model)**

</div>

<table align="center">
  <tr>
    <th colspan="3">Stella</th>
    <th colspan="3">Kuro</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/stella-picture.png" width="190" alt="A finished front-facing picture of a lavender-haired girl in a cardigan." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/stella-rigged.webp" width="190" alt="The same picture rigged by Iki: she looks around, sways while she talks, winks, laughs, is startled, turns away in a huff with her eyes shut, peeks back and gives in with a smile." /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/kuro-picture.png" width="190" alt="A finished front-facing picture of a black-haired cat girl with a bell collar." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/"><img src="./.github/assets/kuro-rigged.webp" width="190" alt="The same picture rigged by Iki: she sulks with her cat ears folded back, pricks them up, laughs, talks with a smug look, winks, is startled, shakes her head with her eyes squeezed shut and turns away in a huff." /></a></td>
  </tr>
</table>

<p align="center"><sub>Both came from one finished picture. Nano Banana 3 split each into layers and painted what they had hidden, and an image model drew Stella's open mouth, the expression eyes of both and Kuro's ears down to their roots. Iki's auto-rigger rigged both, with no hand rigging; Kuro's ears move on channels of their own, perking, drooping and trailing her turns.</sub></p>

<table align="center">
  <tr>
    <th colspan="3">Ember</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-picture.png" width="177" alt="A finished front-facing picture, head to toe, of a girl with long black hair, red inside, in a blazer, a pleated skirt and laced boots." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-rigged.webp" width="567" alt="The same picture rigged by Iki, the whole figure beside a close-up: she looks around with her hips moving over her planted feet, winks with a hand at her hip, laughs, dances with her skirt swinging, is startled, turns away in a huff with both hands on her hips and gives in with a smile." /></a></td>
  </tr>
</table>

<p align="center"><sub>Ember, a full-body character, came from one finished picture too, by a longer way: Nano Banana 3 split it into layers, an image model painted the shirt behind the ribbon, and Claude wrote scripts for her that tidied the layers, cut the skirt out as a layer of its own, painted the tops of the legs under it and shaped how the ribbon and the skirt swing. The auto-rigger did the rest: her feet stay planted while the hips and knees move, and her hair sways on springs. The plugin now <a href="#describe-a-character">makes a full body this way</a>; Ember is the only one so far.</sub></p>

**Iki** plays animated 2D characters, the VTuber-style kind, in a web page:
they blink, look around, talk, turn and nod, with hair that sways. It is free
and MIT-licensed, an alternative to Live2D and
[Inochi2D](https://inochi2d.com/), made for characters an AI drives: AI
VTubers (AITubers), AI companions, an avatar in your web app.

Its auto-rigger takes a character split into parts (face, eyes, mouth, hair…)
and wires them to move. It is plain geometry measured from the layers, so it
runs in your browser with nothing to download. AI is optional: it draws the
character, and helps cut a picture into its parts.

Start from whichever you have:

| A sentence                                                                                                                              | One finished picture                                                                                                     | Layers you already have                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ask for a character and an image model [draws it as one picture](#describe-a-character); the plugin cuts that into parts and rigs them. | The plugin [cuts a front-facing picture into parts](#cut-a-picture-you-already-have) and paints in what each part hides. | One PNG per part, or a simple PSD of the same layers, is [rigged in the editor](#auto-rig-layers-you-already-have): no AI, no install, no upload. |
| _Needs:_ Claude Code or Codex (AI coding assistants) with the [plugin](#make-a-character-with-ai)                                       | _Needs:_ Claude Code or Codex with the plugin                                                                            | _Needs:_ only a browser                                                                                                                           |

Whichever way, you get one `.iki` file: plain JSON you own, textures included
([the format](./packages/format#the-model)). The WebGL runtime
[plays it in any browser with WebGL2](#play-a-model), and your app drives its mouth, gaze
and expressions. [Charivo](https://github.com/zeikar/charivo), my framework for
talking AI characters, does exactly that: talk to
[Twin](https://charivo.vercel.app/?character=twin) or
[Mint](https://charivo.vercel.app/?character=mint) in its live demo, with
chat, voice and lip-sync, or hear Stella's recorded lines in its
[playground](https://zeikar.dev/charivo/playground/).

Status: early (0.x) and released often
([what it can't do yet](#what-it-is-not-yet)).

## Make a character with AI

One plugin, for [Claude Code](https://github.com/anthropics/claude-code) or
[Codex](https://github.com/openai/codex), draws the character you
describe or takes a picture you already have, cuts the picture into layers and
rigs them into a `.iki` model.
The quickest start is one line to Claude Code or Codex:

```text
Read the README at https://github.com/zeikar/iki, install its plugin, then make me an Iki character: a girl with short silver hair, blue eyes and a black hoodie
```

The plugin loads in a new session: once it is installed, start one and ask
for the character there. To install it yourself, in Claude Code:

```
/plugin marketplace add zeikar/iki
/plugin install iki@iki
```

From a shell, the same is `claude plugin marketplace add zeikar/iki` then
`claude plugin install iki@iki`. In Codex: `codex plugin marketplace add zeikar/iki`, then
`codex plugin add iki@iki`, and start a new session. The plugin also needs Node 22 or
later and Chrome, Edge or Chromium
([prerequisites](./plugin#prerequisites)).

> [!TIP]
> **Strongly recommended: one finished picture → Nano Banana 3 → Claude Opus 5.6**
>
> 1. **One finished picture**: a front-facing bust on a plain background, both eyes open with their lower lashes or lid line drawn. Yours, or one the plugin [has drawn for you](#describe-a-character).
> 2. **Nano Banana 3 draws the layers**: one request for the whole picture and one for the eyes and brows, about US$0.80 together. Set a [`GEMINI_API_KEY`](https://ai.google.dev/gemini-api/docs/api-key) with billing turned on in your environment before you start Claude Code. The picture goes to Google.
> 3. **Claude Code on Claude Opus 5.6** runs the cut and the auto-rigger and checks the renders. Ember, above, was made with it too, by a longer way.
>
> Ask for it like this:
>
> ```text
> Rig my-character.png with Iki. Use my GEMINI_API_KEY: have Nano Banana 3 draw its layers, and the eyes and brows as layers too.
> ```
>
> No key? Ask for the Gemini web app instead, at no extra charge. You paste the plugin's prompts there yourself and download what comes back: first four prompts, one at a time, with your picture; then six in one message, with a close-up of the face, for the eyes and brows.

| What                                                                   | Done by                                                                                                                                               | Needed?                                                                                                                    |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Runs the steps, reads the checks and the renders                       | Claude Code or Codex                                                                                                                                  | Yes                                                                                                                        |
| Draws the character, an open mouth, expression eyes, hidden hair       | The Codex CLI's image tool (`codex login` on a ChatGPT plan; billed per image)                                                                        | To draw. Without it, the plugin hands you the prompts                                                                      |
| Separates a finished picture into layers                               | Google Gemini's Nano Banana 3: your picture goes to Google, about US$0.40 a request on your own `GEMINI_API_KEY`, and one more for the eyes and brows | Optional, except for a full body. Without a key, use the Gemini web app (above) or have the picture cut from its landmarks |
| Rigs the parts: blink, gaze, a mouth that opens to talk, turn, physics | No AI: geometry measured from the layers                                                                                                              | —                                                                                                                          |

### Describe a character

Ask for a character — _"make me an iki character: long wavy honey-blonde hair,
amber eyes, a green knit vest"_. The plugin has it drawn as one picture, shows it
to you, and once you like it cuts it into layers and rigs them the same way as
[a picture of your own](#cut-a-picture-you-already-have). That takes two to
five images, a few minutes each, and with a Gemini key two requests. The model
is `iki-char/character.iki` in the folder you ran it from
([open it](#see-your-model-move)).

A full body is made the same way, from one tall picture: the feet stay planted
while the hips and knees move, the elbows bend, and a skirt or a ribbon can swing.
It needs a Gemini key and takes longer, since the agent writes scripts for each
character. Ember, at the top of this page, is the only one made like this so far,
so yours may come out as a bust instead.

A hand that waves, or a full body without a key, is drawn part by part instead:
fifteen to twenty images, for a first draft to refine with the plugin's
`iki-character-loop`. It never looks as much like one drawing. Twin, in the
playground, is a bust that was drawn part by part.

### Cut a picture you already have

Hand the plugin one finished, front-facing picture — _"rig this picture so it
moves: `my-character.png`"_. It finds the eyes, mouth and hair, cuts the
picture into layers in place and rigs them. By default the plugin fits a
**built-in lip set** to the mouth corners. The lips follow the drawn curve
when it can be measured and open over teeth and a tongue. This works locally
without generating images. Ask to keep the original mouth if you want its
exact appearance. That option stretches the drawing when the character talks.

Four optional extras draw what the picture never did. The plugin asks before
each, unless your request already says to draw it with your Gemini key or in the
web app, as the recommended one above does:

- **The hair and body that other parts hide**: Gemini's Nano Banana 3 separates the picture into layers in one request (the picture is sent to Google), or the Codex image tool draws them part
  by part. Either is used only where another layer covers it, except on a full body: there Gemini's layers can replace what shows too, close to your picture but not its pixels.
  On a picture that allows it (below), the Gemini request also separates the
  arms, so they move.
- **A custom lip set** drawn to match your character's style.
- **Expression eyes** for `squeeze` (`> <`), `laugh` and `surprised`, shown
  instead of the picture's eyes while that expression plays.
- **The eyes and brows as layers of their own**: one more Gemini request, on a close-up of the face (sent to Google, billed to your key), or six prompts you paste in the Gemini web app. The lashes then leave no flecks on the skin when the eyes shut, the lid crease is one clean line, and the brows stay whole under the bangs. If the answer does not line up with the picture, the plugin keeps the eyes and brows it cut itself.

Stella and Kuro, at the top of this page, were both made this way, with their layers drawn by Nano Banana 3.

It needs a front-facing picture on a plain background, with both eyes showing: a
bust, or a whole figure with its arms clear of the body and a gap between its legs.

<details>
<summary>What pictures work</summary>

Precisely: a transparent or one-colour background, both eyes uncovered, and the
face at least about a quarter of the picture's width. A three-quarter view, a
hand or a prop over the face, or a busy background is turned away. Arms stay
painted on the body unless the Gemini request separates them, which it does
only when they are drawn apart (not touching or crossing, not behind the body,
no hand over the hair) and the picture has no tails or ponytails; each arm then
turns at the shoulder as one piece, with no elbow.

A full-body picture can be rigged whole, with elbows that bend, when both arms
hang clear of the body with empty hands, there is a gap between the legs, the hair
falls loose behind the shoulders, both eyes have a lower lash or lid line, and you
have a Gemini key. This has worked once so far, for Ember, so yours may come down
to a bust. Crop any other to a bust first, and keep a little more below the chin
than there is from the eyes to the chin: a crop that ends just under the chin is
turned away too.

</details>

## Auto-rig layers you already have

Art already separated into layers needs no AI and no install. Open the
[editor](https://zeikar.dev/iki/editor/), press **Import layer set**, and pick
one PNG per part, or a PSD of the same layers. The auto-rigger rigs them in
the browser, in seconds, and the files never leave it. **Export .iki**
downloads the model. No art at hand?
[Watch it rig a sample set](https://zeikar.dev/iki/editor/?sample).

Name each layer for its part (`face`, `eye_L`, `mouth`, `hair_front`…), all
at the same size, each part drawn where it sits on the character.

<details>
<summary>Layer names and PSD rules</summary>

`Eye-L`, `eye l` and `eye_L.png` all read as `eye_L`; `_L` and `_R` are the
character's own left and right, so `eye_L` is on the viewer's right.

| Layer                                                            | What it is                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `face` (required)                                                | The head's skin, drawn without the eyes                                                                                                                                                                                                                                                                                  |
| `eye_L`, `eye_R` (required)                                      | Each eye. With `iris_*`, `lash_*` and `lash_lower_*` as layers of their own, the eye white alone: it folds shut under the lash, and the iris (with optional `pupil_*` and `highlight_*`) follows the gaze. A `crease_*` layer, the eyelid's fold line drawn apart from the skin, follows the upper lash as the eye shuts |
| `mouth`, or `mouth_inner` + `lip_lower` + `lip_upper` (required) | A closed mouth, with an optional `mouth_open` to cross-fade to; or a lip set that folds open, with optional `mouth_teeth` and `mouth_tongue`                                                                                                                                                                             |
| `brow_L`, `brow_R`                                               | Brows, raised and angled by expressions                                                                                                                                                                                                                                                                                  |
| `nose`                                                           | A nose drawn apart from the face, so it leads the head turn                                                                                                                                                                                                                                                              |
| `hair_front`, `hair_back`, `hair_side_L`, `hair_side_R`          | Bangs and back hair, which sway on springs, and the locks beside the ears, rooted under the bangs (they need `hair_front`)                                                                                                                                                                                               |
| `body`, `arm_L`, `arm_R`                                         | The torso, which breathes and turns, and hanging arms that raise and bend (they need `body`)                                                                                                                                                                                                                             |
| `blush_L`, `blush_R`                                             | A cheek blush that rests faint and deepens with an expression                                                                                                                                                                                                                                                            |
| `forearm_pose_L`, `forearm_pose_R`                               | A second forearm drawn raised, which swaps in to wave (they need the arm)                                                                                                                                                                                                                                                |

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

Drop your `.iki` file onto the [playground](https://zeikar.dev/iki/playground/)
or click **Open .iki**. Leave **Idle** on to watch it blink and
follow your cursor, pick an expression, or drag a slider to pose it
yourself. The **Talk** lines show the mouth under a voice: the engine has no
audio or lip-sync of its own, so the page sets `ParamMouthOpenY` from the
recording's loudness ([`voice.ts`](./examples/playground/src/voice.ts)), as your
app would.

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
// Your own file, or this one to start with: Stella, at the top of the page.
const url = "https://zeikar.dev/iki/playground/stella.iki";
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

That is the whole integration, in a module script. The engine knows nothing about your app: you
set parameters (named sliders such as mouth open or head angle), and it draws.
Auto-rigged models share the same
[standard parameter ids](./packages/format/src/parameters.ts), so nothing is
wired per model. Expressions, motions, loops (`Listening`, `Thinking`, `Swaying`) and a
gaze target are one call each on `IkiMotion`
([usage](./packages/engine#motion-drivers)).

It runs wherever WebGL2 does: a browser, an Electron window, an OBS browser
source. There is no native or Unity runtime. For a character that talks, you
do not have to write that loop:
[`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki)
renders a `.iki` model in a Charivo app, and Charivo's chat, voice, lip-sync
and expressions drive it.

## Made with Iki

<p align="center">
  <a href="https://x.com/Elyvsaya/status/2132863115691950364"><img src="./.github/assets/made-with-elyvsaya.gif" width="260" alt="A blonde, fox-eared girl laughing, then winking with her tongue out." /></a>
</p>

**[Yuzuki (@Elyvsaya)](https://x.com/Elyvsaya)** drew this fox-eared character,
split her into parts with Nano Banana 3, rigged her with Iki and built a browser
studio around the engine, with webcam face tracking, 14 expressions and a
transparent background for OBS
([how it was made](https://x.com/Elyvsaya/status/2132086354037375119)),
starting from a workflow [@memuringo7544](https://x.com/memuringo7544) shared.
Shown with the artist's permission; the character and the clip are theirs, not
part of this repo's MIT license.

**[Hikari](https://github.com/JayDev-27/Hikari)** by
[JayDev-27](https://github.com/JayDev-27): an anime companion for the macOS
desktop, with five Iki characters that talk and gesture.

Made something with Iki? [Show it in Discussions](https://github.com/zeikar/iki/discussions/categories/show-and-tell).

## What it is not, yet

- **Not a VTuber app.** Iki itself has no webcam face tracking: your code, or a host
  app such as [Charivo](https://github.com/zeikar/charivo), drives the
  character.
- **Not a full 3D turn.** Characters are front views that turn about 30°
  either way.
- **Not a Live2D player.** It cannot load Live2D models.
- **Not stable yet.** Until 1.0 the `.iki` format can still change: a newer
  release may refuse a model an older one saved
  ([details](./packages/format#stability)).

Iki is being worked on actively, and much of what changed lately came from what
people ran into while building with it. If something you need is missing or
falls short, [open an issue](https://github.com/zeikar/iki/issues/new): a rough
note is enough, and it gets read.

## How Iki compares to Live2D and Inochi2D

Live2D Cubism is the industry standard and far more mature than Iki.
[Inochi2D](https://inochi2d.com/) is the established open-source project in
this space. Iki is the one that combines a permissive license, a plain-JSON
format you own, and a rig an AI agent can build.

|                          | Live2D Cubism                                                                                                       | Inochi2D                     | Iki                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------- |
| License                  | Proprietary SDK license; a publication license is required to distribute, with exemptions ([terms][live2d-license]) | BSD-2-Clause                 | **MIT** — free for commercial use                                                                 |
| Editor                   | Cubism Editor (paid PRO tier, free tier)                                                                            | Inochi Creator (open source) | A browser editor that auto-rigs layers, and an editing library for tools (early)                  |
| Model format             | `.moc3`, compiled and proprietary                                                                                   | Open                         | Plain JSON, typed and validated                                                                   |
| Runtime                  | Native SDKs, including a Web SDK                                                                                    | Native (D)                   | TypeScript + WebGL2, `npm install`                                                                |
| An AI agent can build it | —                                                                                                                   | —                            | Yes: a Claude Code / Codex plugin that draws a character, or cuts one from a picture, and rigs it |
| Maturity                 | Industry standard                                                                                                   | Established                  | Early (0.x, schema still settling)                                                                |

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
| [Playground](https://zeikar.dev/iki/playground/) | Sample models to pose with sliders, or a `.iki` file of your own ([source](./examples/playground))          |
| [Editor](https://zeikar.dev/iki/editor/)         | Auto-rig layers, edit parts, deformers and physics, export a `.iki` ([source](./examples/editor))           |

To work on this repo: Node 22.13 or later and pnpm 11, then `pnpm install`,
`pnpm build` and `pnpm playground`. See [CONTRIBUTING.md](./CONTRIBUTING.md),
the [roadmap](./ROADMAP.md) and the
[releases](https://github.com/zeikar/iki/releases).

## FAQ

**Can I use this commercially?** Yes — MIT, for everything in this repo except the [character shown as made with Iki](#made-with-iki), which is its artist's. Iki claims no rights in the models you make.

**Is this AI rigging?** The rigging is automatic, and an AI agent drives it: it
draws or cuts the parts, reads the checks and tunes the rig. The rigger itself
is geometry measured from the layers' pixels, which is why it also runs in the
browser with no AI at all.

**Can it rig a single image?** Yes, through the plugin, which
[cuts one finished, front-facing picture](#cut-a-picture-you-already-have)
into layers and rigs those. It needs an AI coding assistant to read the
picture; there is no one-click upload.

**Can it auto-rig a PSD?** Yes, a simple one: layers named by part, with
groups, masks and effects merged in
([how](#auto-rig-layers-you-already-have)).

**Can I use it for an AI VTuber (AITuber)?** Yes, that is what it is for. Your
app, or a host such as [Charivo](https://github.com/zeikar/charivo), sets the
mouth, gaze and expressions from the AI's reply and its voice; there is no
webcam tracking for a human VTuber.

**Can it load Live2D models?** No. `.moc3` is a proprietary compiled format;
Iki has its own open format and no importer for it.

## License

MIT © Zeikar

The sample characters are MIT too: the `.iki` models in
[`examples/playground/public`](./examples/playground/public), and the pictures
and layers they are rigged from in [`corpus`](./corpus). Use them in your own
app, change them or ship them commercially; just keep the
[license notice](./LICENSE). The work under [Made with Iki](#made-with-iki)
belongs to its makers.
