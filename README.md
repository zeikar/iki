<div align="center">

# Iki

<h3>The open-source Live2D alternative with AI rigging.</h3>

An open character format, an auto-rigger your AI agent can drive, and a web runtime.
All MIT. No Cubism SDK.

<sub>息 (breath) · 生き (life) · 粋 (chic)</sub>

English | [日本語](./README.ja.md) | [简体中文](./README.zh-CN.md)

[![@ikijs/engine on npm](https://img.shields.io/npm/v/@ikijs/engine?label=%40ikijs%2Fengine&color=cb3837&logo=npm)](https://www.npmjs.com/package/@ikijs/engine)
[![@ikijs/engine downloads per month](https://img.shields.io/npm/dm/@ikijs/engine?color=cb3837)](https://www.npmjs.com/package/@ikijs/engine)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**[▶ Live demo: meet Stella](https://zeikar.dev/iki/playground/?model=stella)** · **[Rig a sample in your browser](https://zeikar.dev/iki/editor/?sample)** · **[Make one with AI](#make-a-character-with-ai)** · **[Use it in your page](#play-a-model)**

</div>

<table align="center">
  <tr>
    <th colspan="3">Stella</th>
    <th colspan="3">Kuro</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=stella"><img src="./.github/assets/stella-picture.png" width="190" alt="A finished front-facing picture of a lavender-haired girl in a cardigan." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=stella"><img src="./.github/assets/stella-rigged.webp" width="190" alt="The same picture rigged by Iki: she looks around, sways while she talks, winks, laughs, is startled, turns away in a huff with her eyes shut, peeks back and gives in with a smile." /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=kuro"><img src="./.github/assets/kuro-picture.png" width="190" alt="A finished front-facing picture of a black-haired cat girl with a bell collar." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=kuro"><img src="./.github/assets/kuro-rigged.webp" width="190" alt="The same picture rigged by Iki: she sulks with her cat ears folded back, pricks them up, laughs, talks with a smug look, winks, is startled, shakes her head with her eyes squeezed shut and turns away in a huff." /></a></td>
  </tr>
</table>

<p align="center"><sub>Each made from one finished picture: AI drew the layers, and Iki's auto-rigger made them move. No hand rigging.</sub></p>

**Iki** plays animated 2D characters in a web page: they blink, look around,
talk, turn and nod, with hair that sways. It is a free alternative to Live2D and
[Inochi2D](https://inochi2d.com/), made for characters an AI drives: AI VTubers
(AITubers), AI companions, an avatar in your web app.

<a id="ember"></a>

<table align="center">
  <tr>
    <th colspan="3">Ember</th>
    <th colspan="3">Volt</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-picture.png" width="90" alt="A finished front-facing picture, head to toe, of a girl with long black hair, red inside, in a blazer, a pleated skirt and laced boots." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-rigged.webp" width="290" alt="The same picture rigged by Iki, the whole figure beside a close-up: she looks around with her hips moving over her planted feet, winks with a hand at her hip, laughs, dances with her skirt swinging, is startled, turns away in a huff with both hands on her hips and gives in with a smile." /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=volt"><img src="./.github/assets/volt-picture.png" width="90" alt="A finished front-facing picture, head to toe, of a girl with pink hair, blue strands in it and a lightning clip, in a track jacket, shorts and sneakers." /></a></td>
    <td>→</td>
    <td><a href="https://zeikar.dev/iki/playground/?model=volt"><img src="./.github/assets/volt-rigged.webp" width="290" alt="The same picture rigged by Iki, the whole figure beside a close-up: she looks around, stretches to each side with a hand on her hip, laughs with both hands on her hips, bounces on the spot with her arms bent, winks and is startled." /></a></td>
  </tr>
</table>

<p align="center"><sub>Ember and Volt, full bodies, each from one picture and scripts the agent wrote for her; Volt's hands were drawn again. <a href="https://zeikar.dev/iki/playground/?model=ash">Ash</a> was made the same way. See <a href="./plugin#what-pictures-work">which pictures work for a full body</a>.</sub></p>

Start from whichever you have:

| You have                                                      | What happens                                                                              | You need                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------- |
| [One finished picture](#cut-a-picture-you-already-have)       | The plugin cuts it into layers, paints in what each one hides, and rigs them              | Claude Code or Codex            |
| [A picture, and another AI agent](#with-any-ai-agent)         | Gemini draws the picture's layers, and your agent rigs them through the tool server       | Any agent that runs MCP servers |
| [A sentence](#describe-a-character)                           | An image model draws the character; the plugin cuts the picture into layers and rigs them | Claude Code or Codex            |
| [Layers, as PNGs or a PSD](#auto-rig-layers-you-already-have) | The editor rigs them in your browser: no AI, no install, no upload                        | A browser                       |

Whichever way, you get one `.iki` file: plain JSON you own, textures included
([the format](./packages/format#the-model)). To see one in an app, talk to
[Twin](https://charivo.vercel.app/?character=twin) or
[Mint](https://charivo.vercel.app/?character=mint) in the live demo of
[Charivo](https://github.com/zeikar/charivo), my framework for talking AI
characters.

Status: early (0.x) and released often
([what it can't do yet](#what-it-is-not-yet)).

## Play a model

To look at a `.iki` file, drop it onto the
[playground](https://zeikar.dev/iki/playground/). To put it in a page of your own,
save this as `index.html` and open it in a browser, with nothing to install:

```html
<!doctype html>
<meta charset="utf-8" />
<style>
  body {
    margin: 0;
  }
  canvas {
    display: block;
    width: 100vw;
    height: 100vh;
  }
</style>
<canvas></canvas>
<script type="module">
  import { IkiMotion, IkiPlayer } from "https://esm.sh/@ikijs/engine";
  import { loadIkiModel } from "https://esm.sh/@ikijs/format";

  // Stella, at the top of the page.
  const url = "https://zeikar.dev/iki/playground/stella.iki";
  const model = loadIkiModel(await (await fetch(url)).text());

  const player = new IkiPlayer(document.querySelector("canvas"));
  await player.load(model);

  // Blinking, breathing, a wandering gaze, hair physics.
  const motion = new IkiMotion(
    model,
    (id) => player.getParameter(id),
    (id, value) => player.setParameter(id, value),
  );
  const tick = (now) => {
    motion.update(now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Started after the tick, so each frame is drawn with the pose just set.
  player.start();
</script>
```

The background is transparent, so the same file works as an OBS browser source.
For your own character, change `url`. A page opened as a file cannot fetch a
`.iki` from your disk, so serve the folder (`npx serve`), or host the `.iki`
somewhere that allows cross-origin requests (CORS). The imports follow the latest
release; for a page you keep, pin each package to its own version
(`@ikijs/engine@x.y.z`, `@ikijs/format@x.y.z`).

In an app, the same code runs from npm:

```bash
npm install @ikijs/engine @ikijs/format
```

Your app moves the character by setting parameters, named sliders such as mouth
open or head angle:

```ts
import { StandardParameter } from "@ikijs/format";

const tick = (now: number) => {
  motion.update(now);
  // What your app drives goes after update(), so it wins.
  player.setParameter(StandardParameter.MouthOpen, mouthOpen); // 0 to 1, from your lip-sync
  requestAnimationFrame(tick);
};
```

Auto-rigged models share the same
[parameter ids](./packages/format/src/parameters.ts), so nothing is wired per
model. Expressions, motions, loops and a gaze target are one call each on
`IkiMotion` ([usage](./packages/engine#motion-drivers)). It runs wherever WebGL2
does: a browser or an Electron window, for example. There is no native or
Unity runtime.

**For a character that talks**, use [Charivo](https://github.com/zeikar/charivo).
Iki draws the character; Charivo drives it with chat, voice, lip-sync and
expressions, through
[`@charivo/render-iki`](https://www.npmjs.com/package/@charivo/render-iki). See its
[React (Next.js) example](https://github.com/zeikar/charivo/tree/main/examples/web),
and open it with `?character=twin` for an Iki character.

## Make a character with AI

One plugin for [Claude Code](https://github.com/anthropics/claude-code) and
[Codex](https://github.com/openai/codex) turns one picture, or only a description,
into a rigged character. It does best on **Claude Opus 5.6** or **GPT-6.3 Astra**.
To install it, tell Claude Code or Codex:

```text
Read the README at https://github.com/zeikar/iki and install its plugin
```

<details>
<summary>Or install it yourself</summary>

```bash
# Claude Code
claude plugin marketplace add zeikar/iki
claude plugin install iki@iki

# Codex
codex plugin marketplace add zeikar/iki
codex plugin add iki@iki
```

</details>

The plugin loads in a new session, so start one, then ask for a character
[from your picture](#cut-a-picture-you-already-have) or
[from a description](#describe-a-character). It needs Node 22 or later and Chrome,
Edge or Chromium ([prerequisites](./plugin#prerequisites)).

The plugin's tools also take parts and springs of your agent's own making. Here
Claude cut Ash's hair and Ember's back hair into strands and put them on springs,
with a script for each character:

<table align="center">
  <tr>
    <th>Ash</th>
    <th>Ember</th>
  </tr>
  <tr>
    <td><a href="https://zeikar.dev/iki/playground/?model=ash"><img src="./.github/assets/ash-strands.webp" width="400" alt="Two copies of Ash, a silver-haired young man, turn, nod and tilt their heads side by side: on the left his hair sways in one piece, on the right the locks swing separately." /></a></td>
    <td><a href="https://zeikar.dev/iki/playground/?model=ember"><img src="./.github/assets/ember-strands.webp" width="400" alt="Two copies of Ember turn and tilt their heads side by side: on the left her long hair sways in one piece, on the right its strands spread, trail behind her and settle one after another." /></a></td>
  </tr>
</table>

<p align="center"><sub>Left of each pair: the hair as the auto-rigger moves it. Right: cut into 22 strands for Ash and 21 for Ember. The plugin does not do this by itself.</sub></p>

### Cut a picture you already have

The plugin splits the picture into layers, fits a built-in lip set to the mouth and
rigs it all. Google's Nano Banana 3 makes the best layers, and you don't need an API
key for it:

| Layers from                                | Cost                                | Your part                                                                                                                  | What the hair and clothes hide                |
| ------------------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Gemini web app**                         | No extra charge                     | Paste the plugin's prompts, twice, and download about ten pictures                                                         | Drawn by Nano Banana 3                        |
| **Gemini API**                             | About US$0.80, two requests         | Set a [`GEMINI_API_KEY`](https://ai.google.dev/gemini-api/docs/api-key) with billing turned on before you start your agent | Drawn by Nano Banana 3                        |
| **Codex image tool** (experimental, busts) | 6 to 11 images on your ChatGPT plan | Set up [Codex](#describe-a-character)                                                                                      | Filled in, or drawn if you ask for all layers |
| **The picture alone**                      | No extra charge                     | Nothing                                                                                                                    | Filled in from the paint around it            |

Copy the request for the way you want. For the picture alone, or if you are not sure,
send only its first sentence, and the plugin asks you.

**Gemini web app**

```text
Rig my-character.png with Iki. No API key, use the Gemini web app:
have it draw the picture's layers, and the eyes and brows as layers too.
```

**Gemini API**

```text
Rig my-character.png with Iki. Use my GEMINI_API_KEY:
have Nano Banana 3 draw its layers, and the eyes and brows as layers too.
```

No Gemini, or would rather not use it? Ask for the Codex image tool instead: it is
experimental, and best kept to the eyes and brows ([what we saw](./plugin#what-each-step-uses)).

The picture has to be front-facing, on a plain background, with both eyes showing
([what pictures work](./plugin#what-pictures-work)). With Gemini it goes to Google,
with Codex to OpenAI. For the eyes and brows as layers, both eyes also have to be
open, each with its lower lid line or lower lashes drawn.

A mouth in your own style and eyes for expressions can be drawn too; the plugin asks
before each ([the extras](./plugin#optional-extras),
[what each step uses and costs](./plugin#what-each-step-uses)).

### Describe a character

No picture yet? The plugin has a few drawn and lets you pick one, then splits and
rigs it in any of [the ways above](#cut-a-picture-you-already-have). Ask:

```text
Make me an Iki character: long wavy honey-blonde hair, amber eyes, a green knit vest
```

The Codex CLI's image tool does the drawing, also when you work in Claude Code
([billed](./plugin#what-each-step-uses), a few minutes a picture): install
[Codex](https://github.com/openai/codex) and run `codex login` once, on a ChatGPT
plan. Without it, the plugin hands you the prompts for another image tool. The model is `iki-char/character.iki` in the folder you ran it from.

A [full body](./plugin#a-full-body) is made the same way, but only with layers from
Gemini, in the web app or by the API: that is how [Ember and Volt](#ember) were made.

### With any AI agent

No Claude Code or Codex? Any agent that runs
[MCP](https://modelcontextprotocol.io/) servers can rig a picture with Iki: you ask
the Gemini app for its layers, and the agent does the rest. Tell it:

```text
Read https://github.com/zeikar/iki/blob/main/packages/mcp/ANY-AGENT.md and rig my-character.png with Iki. Walk me through the steps that are mine.
```

[The guide](./packages/mcp/ANY-AGENT.md) is short enough to follow yourself. An
[article by @memuringo7544](https://x.com/memuringo7544/status/2130646166211822037)
(in Japanese) made this route popular.

## Auto-rig layers you already have

Art already separated into layers needs no AI and no install. Open the
[editor](https://zeikar.dev/iki/editor/), press **Import layer set**, and pick
one PNG per part, or a simple PSD of the same layers. It is rigged in your browser
in seconds, the files never leave it, and **Export .iki** downloads the model. No
art at hand? [Watch it rig a sample set](https://zeikar.dev/iki/editor/?sample).

Name each layer for its part (`face`, `eye_L`, `mouth`, `hair_front`…), all at the
same size, each part drawn where it sits on the character:
[layer names](./examples/editor#layer-names) and
[PSD rules](./examples/editor#psd-rules). From an agent, use the
[tool server](./packages/mcp#readme); from a script,
[`@ikijs/editor`](./packages/editor#auto-rig).

## Made with Iki

<p align="center">
  <a href="https://x.com/Elyvsaya/status/2132863115691950364"><img src="./.github/assets/made-with-elyvsaya.gif" width="260" alt="A blonde, fox-eared girl laughing, then winking with her tongue out." /></a>
</p>

<p align="center"><sub><a href="https://x.com/Elyvsaya">Yuzuki</a> drew her, split her into parts with Nano Banana 3 and rigged her with Iki, starting from a workflow <a href="https://x.com/memuringo7544">@memuringo7544</a> shared.<br />Shown with the artist's permission: the character and the clip are theirs, not part of this repo's MIT license.</sub></p>

| Project                                            | Made by                                         | What it is                                                                                                                                                                                           |
| -------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser studio                                     | [Yuzuki](https://x.com/Elyvsaya)                | Built on Iki's engine for the character above, with webcam face tracking, 14 expressions and a transparent background for OBS ([how it was made](https://x.com/Elyvsaya/status/2132086354037375119)) |
| [Hikari](https://github.com/JayDev-27/Hikari)      | [JayDev&#8209;27](https://github.com/JayDev-27) | An anime companion for the macOS desktop, with five Iki characters that talk and gesture                                                                                                             |
| [Rexclaw](https://github.com/Codemarchant/rexclaw) | [Codemarchant](https://github.com/Codemarchant) | Voice companions for Windows, macOS and Linux, with five characters that come in 3D and as Iki 2D rigs                                                                                               |
| [Kanadeus](https://github.com/Linaqruf/kanadeus)   | [Linaqruf](https://github.com/Linaqruf)         | A studio for directing an animated character from one illustration                                                                                                                                   |

Made something with Iki? [Show it in Discussions](https://github.com/zeikar/iki/discussions/categories/show-and-tell).

## What it is not, yet

- **Not a VTuber app.** There is no webcam face tracking: your code, or a host app
  such as [Charivo](https://github.com/zeikar/charivo), drives the character.
- **Not a full 3D turn.** Characters are front views that turn about 30°
  either way.
- **Not a Live2D player.** Iki uses none of Live2D's software, and cannot load its
  models (`.moc3`).
- **Not stable yet.** Until 1.0 the `.iki` format can still change: a newer
  release may refuse a model an older one saved
  ([details](./packages/format#stability)).

Something missing or falling short?
[Open an issue](https://github.com/zeikar/iki/issues/new): a rough note is enough,
and it gets read.

## How Iki compares to Live2D and Inochi2D

Live2D Cubism is the industry standard and far more mature than Iki.
[Inochi2D](https://inochi2d.com/) is the established open-source project in
this space. Iki is the one that combines a permissive license, a plain-JSON
format you own, and a rig an AI agent can build.

|                          | Live2D Cubism                                                                                                       | Inochi2D                     | Iki                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| License                  | Proprietary SDK license; a publication license is required to distribute, with exemptions ([terms][live2d-license]) | BSD-2-Clause                 | **MIT** — free for commercial use                                                                                                          |
| Editor                   | Cubism Editor (paid PRO tier, free tier)                                                                            | Inochi Creator (open source) | A browser editor that auto-rigs layers, and an editing library for tools (early)                                                           |
| Model format             | `.moc3`, compiled and proprietary                                                                                   | Open                         | Plain JSON, typed and validated                                                                                                            |
| Runtime                  | Native SDKs, including a Web SDK                                                                                    | Native (D)                   | TypeScript + WebGL2, `npm install`                                                                                                         |
| An AI agent can build it | —                                                                                                                   | —                            | Yes: a Claude Code / Codex plugin that draws a character, or cuts one from a picture, and rigs it; a tool server (MCP) for any other agent |
| Maturity                 | Industry standard                                                                                                   | Established                  | Early (0.x, schema still settling)                                                                                                         |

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

**Is this AI rigging?** The rigging is automatic, and an AI agent drives it: it
draws or cuts the parts, reads the checks and tunes the rig. The rigger itself
is geometry measured from the layers' pixels, which is why it also runs in the
browser with no AI at all.

**Can it rig a single image?** Yes, through the plugin, which
[cuts one finished, front-facing picture](#cut-a-picture-you-already-have)
into layers and rigs those, or [with any other AI agent](#with-any-ai-agent) once
Gemini has drawn the layers. There is no one-click upload.

**Can I use it for an AI VTuber (AITuber)?** Yes, that is what it is for. Your
app, or a host such as [Charivo](https://github.com/zeikar/charivo), sets the
mouth, gaze and expressions from the AI's reply and its voice.

## License

MIT © Zeikar, free for commercial use. Iki claims no rights in the models you make.

The sample characters are MIT too: the `.iki` models in
[`examples/playground/public`](./examples/playground/public), and the pictures
and layers they are rigged from in [`corpus`](./corpus). Keep the
[license notice](./LICENSE) when you ship one. The work under
[Made with Iki](#made-with-iki) belongs to its makers.
