# Iki — Claude Code and Codex plugin

Make a rigged, animated 2D character by asking for one, or by handing over one
finished picture. Either way the picture is cut into layers and rigged.

```
"make me an iki character: silver-haired swordswoman, flat cel shading"
   → one finished picture → its layers → auto-rig → hero.iki
```

The result is a `.iki` model that blinks (eyelid fold), gazes, opens its mouth
to talk, turns, nods and tilts its head with hair that sways behind it, and
emotes with its brows — playable in the browser with
[`@ikijs/engine`](https://www.npmjs.com/package/@ikijs/engine). A full body,
split from one tall picture with a Gemini key, also raises and bends its arms,
turns its body and moves its hips and knees over planted feet; with one more drawing, its raised forearm, it waves. It also declares motions (Nod,
Shake, Tilt, Flinch, Bounce, Droop, Wink, Giggle, Bow, TurnAway) and, with a
pose forearm, a Wave, and up to eleven default expressions (smile, laugh, wink,
angry, sad, surprised, shy, nervous, relieved, smug, unimpressed; shy needs the
cheek blush or a gaze), each with a description a host picks by; a model cut
from a picture can also show eyes an image model drew for laugh, surprised and a
squeezed-shut `squeeze` while that expression plays. It also declares three
loops, Listening, Thinking and Swaying, which a host switches to with
`IkiMotion.setLoop` over the procedural idle.

## What's in it

| Component                                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`iki-character`** (skill)               | Draws the character you describe as one picture (`iki-create-image`), shows it to you, then cuts and rigs it (`iki-import-illustration`), a full body from head to toe among them with a Gemini key. What the picture lacks (a mouth, eyes for an expression, cloth behind a ribbon) is drawn on its own and put in, as its `parts.md` says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **`iki-character-loop`** (skill)          | Makes a character with every part drawn one by one, for a full body without a key, and refines it against a reference in a generator/critic loop until it is worth shipping                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **`iki-import-illustration`** (skill)     | Rigs one finished, front-facing picture you already have, a bust or, by its `full-figure.md` (tried on one character so far), a whole figure: landmarks read off it, cut into layers in place (`view_illustration_grid`, `cut_layers_from_illustration`, needs `@ikijs/mcp` 0.38.0), then auto-rig; optionally, after asking, merges an image model's drawing of the hair and clothes the picture hides under the layers that cover them (`merge_generated_layer`, needs 0.40.0) and lifts eyes an image model drew for `squeeze`, `laugh` and `surprised` into the rig (`lift_eye_set`, needs 0.43.0), and, with a `GEMINI_API_KEY`, can have the picture split into layers in one request to Google's Gemini API (billed to you, about US$0.40) that draws what the layers hide (`cut_layers_from_illustration`'s `decomposition`, needs 0.44.0), or hands you four prompts to paste in the Gemini web app yourself, at no extra charge (needs 0.45.0); can also have the eyes and brows drawn as layers from a crop of the face, only on your yes (`cut_layers_from_illustration`'s `faceFeatures`): in one more request with the same key (billed to you, about US$0.40, needs 0.51.0), or by six prompts you paste in the web app as one message (needs 0.61.0); with the arms asked for in the API request, each arm of the picture turns about its shoulder as one piece (`arm_L`, `arm_R`, `drawnArms`, needs 0.45.0); a whole figure's hanging arms also bend at the elbow |
| **`iki-create-image`** (skill)            | Draws the reference and the parts through the Codex CLI's image tool, or hands you the prompts when Codex is not set up; the other skills call it; for a picture you already have, its `decompose-layers.mjs` asks Google's Gemini API (a second service, `GEMINI_API_KEY`) for the layer decomposition, or, from `iki-import-illustration` with `@ikijs/mcp` 0.51.0, for the eyes and brows of a face crop, only on your yes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **`iki-character-artist`** (agent)        | Draws, composes, tunes `layout.json`, proposes `patches.json` keyform fixes, re-rigs — the loop's generator half                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **`iki-character-critic`** (agent)        | Scores a rubric and emits typed findings — the loop's discriminator half                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **`iki-character-appeal-critic`** (agent) | Judges the renders for appeal without the reference and names free layout retunes, beside the critic every round                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **`iki` MCP server**                      | [`@ikijs/mcp`](https://www.npmjs.com/package/@ikijs/mcp) over `npx`: read/validate `.iki`, `compose_layers_from_parts`, `measure_layers`, `auto_rig_from_layers`, `measure_turn_reference`, `render_poses`, `probe_rig`, `render_rig_plan_ladder`, `view_illustration_grid`, `cut_layers_from_illustration`, `merge_generated_layer`, `lift_eye_set`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

The skills carry the hard-won part: the prompt patterns that get _clean
role-separated_ art out of an image model (an eyeless face base, an iris-free
white sclera), and how to act on the server's geometry checks — the ones that
catch the defects which cost real regeneration rounds to find by eye.

Iki's README opens on Stella and Kuro, each
[cut from one finished picture](https://github.com/zeikar/iki#cut-a-picture-you-already-have)
by `iki-import-illustration`.

## Install

### Claude Code

```
/plugin marketplace add zeikar/iki
/plugin install iki@iki
```

Then just ask for a character. The MCP server comes with the plugin — no
separate setup.

### Codex

```bash
codex plugin marketplace add zeikar/iki
codex plugin add iki@iki
```

Restart Codex or start a new session to load the four skills and the bundled
`iki` MCP server. Ask for a character or invoke `$iki:iki-character`,
`$iki:iki-character-loop` or `$iki:iki-import-illustration`.

In a checkout of this repo, `.agents/plugins/marketplace.json` exposes the
plugin and `.codex/config.toml` enables `iki@iki` for the trusted project;
install the local plugin from the repository root instead:

```bash
codex plugin marketplace add .
codex plugin add iki@iki
```

Both hosts share `skills/` and `.mcp.json`. Claude Code registers the three
agent files directly; the loop skill tells Codex to pass those same role
instructions to standard subagents, or run the roles sequentially when
subagents are unavailable. The loop's renders need no browser automation in either host.

The Codex manifest and repo marketplace follow the
[official OpenAI plugin packaging guide](https://developers.openai.com/plugins/build/plugins).

## Prerequisites

- **An image generator for new art.** The skills draw through the
  [Codex CLI](https://github.com/openai/codex)'s built-in image tool: install
  it and run `codex login` (a ChatGPT plan) once. Jobs run on `gpt-6-luna`,
  not your Codex default model; set `CODEX_IMAGE_MODEL` to use another one.
  Generation is billed and takes minutes. Without Codex, the skill writes out
  the prompts for you to run in any image tool that takes a reference image and
  returns transparent PNGs, then carries on from your files.
- **A `GEMINI_API_KEY`** with billing turned on, for a full body made from one
  picture; a bust can do without.
- **A Chromium-family browser** (Chrome, Edge or Chromium) and Node 22+ for the
  tool server and the renders; set `CHROME_PATH` for a non-standard install.

## What each step uses

| What                                                                   | Done by                                                                                                                                               | Needed?                                                                                                                    |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Runs the steps, reads the checks and the renders                       | Claude Code or Codex                                                                                                                                  | Yes                                                                                                                        |
| Draws the character, an open mouth, expression eyes, hidden hair       | The Codex CLI's image tool (`codex login` on a ChatGPT plan; billed per image)                                                                        | To draw. Without it, the plugin hands you the prompts                                                                      |
| Separates a finished picture into layers                               | Google Gemini's Nano Banana 3: your picture goes to Google, about US$0.40 a request on your own `GEMINI_API_KEY`, and one more for the eyes and brows | Optional, except for a full body. Without a key, use the Gemini web app (below) or have the picture cut from its landmarks |
| Rigs the parts: blink, gaze, a mouth that opens to talk, turn, physics | No AI: geometry measured from the layers                                                                                                              | —                                                                                                                          |

Set the key in your environment before you start Claude Code or Codex. Without one,
ask for the Gemini web app: you paste the plugin's prompts there yourself and
download what comes back, at no extra charge. First four prompts, one at a time,
with your picture; then six in one message, with a close-up of the face, for the
eyes and brows.

A character made from a description takes two to five images, a few minutes each,
and with a Gemini key two requests.

## A full body

A full body is made from one tall picture: the feet stay planted while the hips
and knees move, the elbows bend, and a skirt or a ribbon can swing. It needs a
Gemini key and takes longer, since the agent writes scripts for each character.
[Ember](https://zeikar.dev/iki/playground/?model=ember) is the only one made like
this so far, so yours may come out as a bust instead. For her, Nano Banana 3 split
the picture into layers, an image model painted the shirt behind the ribbon, and
Claude's scripts tidied the layers, cut the skirt out as a layer of its own,
painted the tops of the legs under it and shaped how the ribbon and the skirt
swing. The auto-rigger did the rest.

A hand that waves is one more part, drawn against the picture and put on the elbow.
A full body without a key is drawn part by part instead:
fifteen to twenty images, for a first draft to refine with `iki-character-loop`.
It never looks as much like one drawing. Twin, in the playground, is a bust that
was drawn part by part.

## What pictures work

The picture has to be front-facing, with a transparent or one-colour background,
both eyes uncovered, and the face at least about a quarter of the picture's width. A three-quarter view, a
hand or a prop over the face, or a busy background is turned away. Arms stay
painted on the body unless the Gemini request separates them, which it does
only when they are drawn apart (not touching or crossing, not behind the body,
no hand over the hair) and the picture has no tails or ponytails; each arm then
turns at the shoulder as one piece, with no elbow.

A full-body picture can be rigged whole, with elbows that bend, when both arms
hang clear of the body with empty hands, there is a gap between the legs, the hair
falls loose behind the shoulders, both eyes have a lower lash or lid line, and you
have a Gemini key. Crop any other to a bust first, and keep a little more below the chin
than there is from the eyes to the chin: a crop that ends just under the chin is
turned away too.

## Optional extras

By default a picture is cut and rigged without generating any images, with the
[built-in lip set](./skills/iki-import-illustration/assets) (from Twin):
the lips follow the drawn curve when it can be measured and open over teeth and a
tongue. Ask to keep the original mouth if you want its exact
appearance; it then stretches when the character talks.

Four extras draw what the picture never did. The plugin asks before each, unless
your request already says to draw it with your Gemini key or in the web app:

- **The hair and body that other parts hide**: Gemini's Nano Banana 3 separates the picture into layers in one request (the picture is sent to Google), or the Codex image tool draws them part
  by part. Either is used only where another layer covers it, except on a full body: there Gemini's layers can replace what shows too, close to your picture but not its pixels.
  On a picture that allows it (above), the Gemini request also separates the
  arms, so they move.
- **A custom lip set** drawn to match your character's style.
- **Expression eyes** for `squeeze` (`> <`), `laugh` and `surprised`, shown
  instead of the picture's eyes while that expression plays.
- **The eyes and brows as layers of their own**: one more Gemini request, on a close-up of the face (sent to Google, billed to your key), or six prompts you paste in the Gemini web app. The lashes then leave no flecks on the skin when the eyes shut, the lid crease is one clean line, and the brows stay whole under the bangs. If the answer does not line up with the picture, the plugin keeps the eyes and brows it cut itself. Both eyes must be open, each with a lower lid line or lower lashes drawn.

## Versioning

`.mcp.json` pins the server to a compatible `@ikijs/mcp` range. The skills
document that server's tool schema and role table, so when a tool schema or the
role set changes, the skill text changes in the same commit as the package. The
pin moves in a later commit, once npm serves the new release: the Release
workflow publishes only when its "chore: release packages" PR merges, and a pin
ahead of npm leaves the server unable to start.

Keep the versions in `.claude-plugin/plugin.json` and
`.codex-plugin/plugin.json` in sync when updating the shared plugin, and
`IKI_PLUGIN` in `.mcp.json` with them: the server writes that label (`iki@` and
the version) into each model it rigs, as `generator.plugin`, beside its own
version and the rigger's (`@ikijs/mcp` 0.39.0 on).

## Developing the plugin

- `plugin.json`'s `repository` must be a string; the validator rejects the
  object form. From the repo root, check the plugin with
  `claude plugin validate plugin` and the marketplace with
  `claude plugin validate .`.
- The repo root's `.claude/settings.json` registers the marketplace with
  `"path": "."`, resolved against the project root.
  `claude plugin marketplace add` writes an absolute path; edit it back.
- A running Claude Code session keeps the skills, agents and MCP server it
  started with. After changing `plugin/` or its pin, reconnect the server with
  Claude Code's `/mcp`; the skill and agent text refreshes in a new session, so
  until then have sub-agents read the files on disk.
- When a critic misses a defect, give it a better view (a crop, a sweep) before
  adding a rule for that defect to its prompt.

MIT © [Zeikar](https://github.com/zeikar)
