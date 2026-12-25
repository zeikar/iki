---
name: iki-create-image
description: Draw the images an Iki character is built from — the front reference, the role-separated part PNGs drawn against it, the 30° turned reference, and for a full body made of parts the full-body reference drawn from the front one and the waving reference drawn from that, and for a picture the user already has, the eye redraw of a face crop for an expression — with the Codex CLI's image tool on a model the plugin pins, or hand the user the prompts to run in another image tool when Codex is not set up; and, through Google's Gemini API instead of Codex, the layer decomposition of a picture the user already has. Used by the iki-character, iki-character-loop and iki-import-illustration skills; not for general image requests.
user-invocable: false
---

# Iki Create Image

The image leg of the Iki character pipeline. The **iki-character** skill owns
_what_ to draw — the part prompts, their filenames and their pitfalls. This
skill owns _how_ it gets drawn: the scripts, the model they run on, and what to
do when Codex is not there.

## The scripts

They sit beside this `SKILL.md`. Resolve their absolute paths from the loaded
skill's directory; Claude Code also exposes that directory as
`${CLAUDE_SKILL_DIR}`. Codex does not need that environment variable.

| Command                                                                   | Draws                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gen-images.sh --check`                                                   | nothing — runs the preflight alone and prints the model the jobs would use                                                                                                                                                                           |
| `gen-images.sh [--ref <png>] <work_dir> "<prompt>::<out.png>" ...`        | a batch, up to five jobs at once. Without `--ref`, from the prompt alone: the front reference. With it, every job sees it: the parts, or the face crop an expression's eyes are redrawn on                                                           |
| `gen-turn-reference.sh <reference.png> <work_dir>`                        | `<work_dir>/reference-30.png`: the same character with the head turned 30° (the **iki-character-loop**'s style check)                                                                                                                                |
| `gen-full-reference.sh <reference.png> <work_dir> [outfit]`               | `<work_dir>/reference-full.png`: the same character drawn full body, head to toe, from the bust — only for a full body made of parts; `[outfit]` names the bottoms, socks and shoes the bust cannot show                                             |
| `gen-wave-reference.sh <reference-full.png> <work_dir>`                   | `<work_dir>/reference-wave.png`: the full-body reference with the right hand raised in a wave — only for a full body that gets a pose forearm; what `forearm_pose.png` is drawn against                                                              |
| `decompose-layers.mjs --check`                                            | nothing — reports that `GEMINI_API_KEY` is set and prints the model the request would use                                                                                                                                                            |
| `decompose-layers.mjs <picture> <out_dir> <prompt_file> [--aspect <w:h>]` | `<out_dir>/layer_0.png`, `layer_1.png`, …: the picture (or, for the eyes and brows, a crop of its face) split into full-canvas layers by one Gemini request, and the attempt's record `<out_dir>/decomposition.json` (see "The layer decomposition") |

The four `gen-*.sh` scripts shell out to `codex exec` with Codex's built-in `image_generation`
tool, write into `<work_dir>` (which must already exist) and keep each job's
transcript in `<work_dir>/.gen-logs/`: `gen-images.sh` under the job's output
path (`.gen-logs/variants/face-b.png.stdout`), so two batches may run in one
workdir at once as long as their output paths differ, and each reference
script under its reference's name (`.gen-logs/reference-30.stdout`).
`gen-images.sh` outputs are names or sub-paths under `<work_dir>` and their
folder must exist: a path relative to the project (`iki-char/x/out.png`) or an
absolute one is refused before any job, with the path it would have resolved to.

**Billed, minutes per image** — confirm the user is OK spending before the
first job. Run them as background Bash jobs and let the completion notice say when a batch is done; do not sleep-poll.

## Before the first job

Run `gen-images.sh --check` using that absolute script path. It stops on the three things
that mean Codex cannot draw on this machine at all:

- `codex CLI not found in PATH`
- `codex not logged in — run: codex login`
- `codex image_generation feature is off — run: codex features enable image_generation`

On any of them, do not retry. Tell the user and offer the two ways on: set
Codex up (install the Codex CLI, `codex login` with a ChatGPT plan, the command
the message names) and run again, or the hand-off below. A generation script
stops with the same three messages before its first job; treat them the same
way there.

## The model

Jobs run on **`gpt-6-luna` at `model_reasoning_effort=low`**. The model only has
to call the image tool, so a bigger one buys nothing but cost — and left to
itself, Codex runs whatever `~/.codex/config.toml` names, usually a large
reasoning model. To use another one:

- one run: `CODEX_IMAGE_MODEL=<slug> gen-images.sh …`
- every run on a machine: export `CODEX_IMAGE_MODEL` from the shell profile, or
  set it under `"env"` in Claude Code's `settings.json`
- the plugin's own default: the one `CODEX_IMAGE_MODEL=` line in `codex.sh`

Models are account-gated: a slug the plan does not carry fails the job with a
`400` in its log, with no fallback to another model. That is when to override.

## The front reference

The character's first image. **iki-character** splits it into the model's layers,
so its pixels are the model; on that skill's `parts.md` route every part is drawn
against it instead, so the set reads as one character (parts drawn from a style
string alone drift: a photoreal iris on a flat cel-shaded face). Draw it
**without** `--ref`, into the workdir:

> Front-facing bust portrait of an ORIGINAL anime `<character>` (not any
> existing character), `<STYLE>`. The WHOLE head is inside the image: clear
> empty background above the crown, about a tenth of the image height, and the
> hair's full width inside the image with background on both sides; the face is
> large, about a third of the image's width; the image's bottom edge cuts the
> chest below the shoulders. Background: ONE flat solid soft grey-blue
> everywhere, no gradient, no texture, no shadow. Square image. Head perfectly
> front-facing and level, looking straight at the viewer, shoulders squared, all
> long hair behind the shoulders, none over the clothes. Hair:
> `<HAIRSTYLE AND COLOUR>`, bangs ending ABOVE the eyebrows so both eyes and
> brows are fully clear. `<EYE COLOUR>` eyes with a drawn lower lash line, gentle
> closed-mouth smile, small delicate anime nose. Visible neck. Simple outfit:
> `<OUTFIT>`. Single character, no text, no watermark.

Name a background colour the character does not wear. A hairstyle that must lie
in front of the shoulders, or is tied (tails, a ponytail), is drawn as the user
wants it: change that sentence. A full body to be split from this one picture:
change the framing, the pose and the background as the import skill's
`full-figure.md` says.

Draw it again if the head came out turned or tilted, the bangs cover an eye or a
brow, a lower lid has no line, or the neck is hidden: everything after inherits
it. A good picture whose crown or side the frame cuts off is repaired, not
replaced: a script pastes it at about 0.86 of its size at the bottom of a square
of its background colour (a full body: of a canvas of its own tall shape,
background left under the soles too), and one `--ref` job on that image
completes it ("the character is cut off along a straight line near the top; keep
everything EXACTLY as drawn, same position and size, and only paint the rounded
top of the hair and the strands the inner frame cut, on one flat background with
no inner frame"). Asked in words alone to step back, the model shrank the face
to a quarter of the width. A reference the user supplies replaces the draw.
Never use a licensed model's art as one (the **iki-character** pitfalls).

## The full-body reference

Only for a full body made of parts (the **iki-character** skill's `full-body.md`),
and drawn FROM the front reference once that one is final:
`gen-full-reference.sh <workdir>/reference.png <workdir>` writes
`<workdir>/reference-full.png`, the same character head to toe on a 1:3
portrait, arms hanging in a slight A-pose. A full body alone would not do:
drawn whole, the face is a fraction of the image, too small to draw the face
parts or score the face against. So the front reference stays the master,
and this one is drawn from it with it attached.

The optional third argument is one sentence naming what the bust cannot show:
the bottoms, socks and shoes. The bust has no lower body, and unnamed the
model invents it (a tee-only bust came back with a yellow skirt and loafers).
`full-body.md` Step 0 writes the sentence to `<workdir>/outfit.txt`; pass it
as `"$(cat <workdir>/outfit.txt)"`. The prompt also keeps the hair as drawn:
tied hair (a ponytail, a bun, a braid) keeps its length and place, and only
loose hair the bust's frame cuts off continues down.

Draw it again if the head, the outfit or the colours drifted from the front
reference, an arm touches the torso, the legs have no gap between them, or a
foot or the crown is cut by the image's edge: the body and the arm parts
inherit it.

It drives the body and arm parts, where the body is placed on the tall canvas,
and the critic's body score. The front reference stays the face's: the face
and hair parts, the face layout, the turned reference and the face score.

## The waving reference

Only for a full body that gets a pose forearm (`forearm_pose.png`, the
**iki-character** skill's `full-body.md`), and drawn FROM `reference-full.png`
once that one is final: `gen-wave-reference.sh <workdir>/reference-full.png
<workdir>` writes `<workdir>/reference-wave.png`, the same figure with its right
hand (on the viewer's left) raised in a wave. It is one more billed image, and
the pose forearm is drawn against it because it shows the raised forearm
itself — the sleeve's cuff, the skin, the line and the hand's pose at the
figure's proportions — where `arm.png`'s reference shows a hanging arm the
model tends to redraw hanging, and `reference-full.png` shows no raised
forearm at all. It is also the critic's target for the pose forearm.

Draw it again if the raised hand's thumb faces out (away from the body), the
upper arm left the torso, or the outfit drifted from `reference-full.png`.
When it does not come back usable, `reference-full.png` stands in as the
pose forearm's reference.

## The layer decomposition

For a picture the user already has: `decompose-layers.mjs` sends it with a
prompt file (the layout the import skill asks for) in ONE request and writes the
layers it gets back, which the import skill's cut reads as its `decomposition`.
Unlike every script above it calls **Google's Gemini API**, a different service
from the Codex jobs, with its own key: `GEMINI_API_KEY` is read from the
environment and sent as a header only. Never print it, write it to a file or
put it on a command line. Run `decompose-layers.mjs --check` first; it names the
variable when it is missing.

**Billed, and slow**: about US$0.40 and 2 to 3 minutes per request, as measured
2026-12-12. The picture leaves the machine for the second service, so make
the first request only on the user's yes (the import skill says when their own
request is one). Run it as a background Bash job with a
timeout of 600 s or more (the script waits up to 600 s).

A key the user keeps in an env file they name goes in like this (a key already in
the environment wins over the file's, so it is unset for the call):

```bash
env -u GEMINI_API_KEY node --env-file=<file> <skill-dir>/decompose-layers.mjs <picture> <out_dir> <prompt_file>
```

`refused (status 429)` with `limit: 0 … on Free Tier` says the key's project has
no billing: nothing was drawn, and only the user can change that or name another
key.

Each attempt takes a NEW, EMPTY directory you make beforehand (`mkdir` it; the
script refuses one that does not exist, or that holds an earlier attempt's
record or layers). The record `decomposition.json` is written before the request
is sent and stays whatever happens, so every attempt is counted. Its `outcome`,
also the last line printed:

- `returned`: the layers are written. Usable only once they are counted and
  viewed against what the prompt asked for; the script cannot know that count.
- `refused`: the service answered with an error (a 503 when it is overloaded);
  the message is in the record. It counts as an attempt, not as a request known to be billed.
- `unknown`: a timeout or a network error; whether the request was billed is not
  known.
- `incomplete`: a 200 with fewer than two images, or a layer that could not be
  written (the record's `message` says which); billed, what came is kept, and
  another request is another charge.

Nothing retries. Report a `refused`, `unknown` or `incomplete` attempt to the
user and let them decide on another; count attempts apart from the requests known
to be billed.

The same script serves the import skill's face crop (`face-features.md`, `@ikijs/mcp` 0.51.0): the
picture argument is the crop, `--aspect 1:1`, a new empty directory per attempt,
and the same key, cost and outcomes apply.

Without a key, or to avoid the charge, the user can draw the layers in the
Gemini web app by hand, one prompt per layer: the import skill's `layers.md`
and, for the eyes and brows, `face-features.md` have the prompts. Any other tool
that returns the picture as in-place transparent layers serves too, its files in
a directory of their own.

## Failed jobs and quota

**You cannot check quota up front.** `codex login status` reports
authentication only — identical output before and after the limit is hit — and
`--check` cannot see it either. A refused job exits non-zero with `You've hit
your usage limit` and a reset time in its log, so on a big set fire one job and
read it before firing the rest. Out of quota, report the reset time; the
hand-off below is the other way on.

The model is told not to save anything: the scripts take each image from where
the image tool stores it, `~/.codex/generated_images/<session>/`, and copy it to
its path (the job's log notes `[gen] collected …`) — the first one, when
the model drew more than once. A job that runs past ten minutes
(`CODEX_IMAGE_TIMEOUT`, in seconds) is stopped, on a machine that has
`timeout`; what it had drawn by then is still collected, and it is marked
`[fail]` only when that is nothing. Asked to save it itself,
`gpt-6-luna` answered with the path without copying, or wrote the image back
out as base64 chunks. A job marked `[fail]` leaves an older file at its path as
it was; read its log. When the log ends in `[gen] copy failed`, the image was
drawn and only the copy failed: copy it from the path that line names rather
than paying to draw it again. Otherwise the job drew nothing — retry that job
alone. The script exits non-zero when any job failed.

## Without Codex: the hand-off

Anything that returns transparent, role-separated PNGs works; the prompts are
the substance, the driver is not. When Codex cannot draw here, or the user would
rather use another tool, write `<workdir>/prompts.md` and stop:

- a header: draw the reference first (for a full body, then the full-body
  reference with it attached), then every part **with its reference
  attached** in a tool that takes one, asking for the same character in the
  same drawing style — in ChatGPT, the same conversation; ask for a transparent
  background (a part on plain white still composes, since the composer keys
  near-white to alpha, but a white highlight can be keyed out with it);
- for a character drawn as one picture (**iki-character**'s default), only that
  picture: the front reference's prompt (for a full body, as `full-figure.md`
  changes it) with no reference attached, its flat background as written, saved
  at `<workdir>/picture.png`; and where the import skill needs a drawing of
  hidden hair, that drawing's prompt with `picture.png` attached, at the path
  that skill names. The rest of this list is for parts;
- one entry per image: the exact path to save it at (the composer reads parts
  by filename), which reference to attach — none for the front reference,
  `reference.png` for the turned and full-body references and the face and hair
  parts, `reference-full.png` for a full body's `body.png` and `arm.png`, and
  `reference-wave.png` for its `forearm_pose.png` — and
  the prompt verbatim with `<STYLE>` filled in: for the turned reference, the
  prompt inside `gen-turn-reference.sh`; for the full-body reference, the one
  inside `gen-full-reference.sh`, with the outfit sentence in place of its
  default outfit line; for the waving reference, the one inside
  `gen-wave-reference.sh` (attach `reference-full.png`).

Tell the user where the file is and wait. When they say the images are in
place, check every path is there and a PNG (`file <path>`), then continue from
the step that needed them.
