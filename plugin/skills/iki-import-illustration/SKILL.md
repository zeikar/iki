---
name: iki-import-illustration
description: Rig ONE finished, front-facing character picture the user already has (a PNG, JPEG or WebP illustration, a commission, their own drawing; a bust, or a whole figure from head to toe) into an animated Iki character (`.iki`) with a bundled lip set for talking — read landmarks off it with the `view_illustration_grid` MCP tool, cut it into in-place role layers with `cut_layers_from_illustration`, rig them with `auto_rig_from_layers` (tails and ponytails as custom parts), and check the result with `render_poses`; optionally, after asking, with the picture's layers drawn by Google's Gemini, by the user's own hand in its web app or by one request to its API (billed to the user's own key), and, after asking, the eyes and brows as layers from a crop of the face, the same two ways, or, on a bust, drawn by the Codex image tool (experimental). Use when the user hands over one finished picture and asks to rig, animate or "make it move", or to turn it into an Iki/VTuber-style model. Not for making a character from nothing (iki-character) or for art already split into layers or a PSD (the editor's import).
---

# Iki Import Illustration (one finished picture → rigged `.iki`)

Turn one finished character picture into a rigged `.iki` that blinks, gazes,
opens its mouth to talk, turns and nods. Fit the bundled lip set to the picture by default.
It opens over teeth and a tongue and closes along the drawn mouth's curve
when the line can be measured.

```
picture → view_illustration_grid (survey, zoomed views) → landmarks.json → view_illustration_grid (landmarks drawn)
        → cut_layers_from_illustration → auto_rig_from_layers → render_poses
```

The default mouth uses local files and needs no image generation or upload.
The other layers are cut out of the picture, and
what a layer hides when the rig moves it (the forehead under the bangs, the hair
behind the face, the neck behind the chin, the skin under each feature) is
filled in from the paint around it. There is no automatic detection: the cut
finds every part from **landmarks you read off the picture**, and it reports
numeric checks that name the landmark to move. The work is reading coordinates
carefully; most of this file is how.

This file is the whole path on landmarks alone. Eight files beside it (resolve
them from the loaded skill directory) hold what only some pictures need. **Read
one when its row comes true, and not before:**

| file                 | what it adds                                                                                                  | read it when                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `custom-parts.md`    | tails, a ponytail, a long braid cut and rigged as parts of their own                                          | the survey (Step 1) shows one, or `hidden-paint.md` sends you there  |
| `layers.md`          | the picture's layers drawn by an image model, its ears and arms as parts                                      | the user said yes to Step 1b                                         |
| `face-features.md`   | the eyes and brows as layers drawn from a crop of the face, and what they change                              | the user said yes to Step 1c                                         |
| `codex-layers.md`    | the same layers from the Codex image tool, without Gemini (experimental, a bust)                              | the user chose it in Step 1b or 1c                                   |
| `full-figure.md`     | the whole figure rigged: hips and knees over planted feet, arms that bend, a skirt or a ribbon that swings    | the picture shows the whole figure, unless the user asked for a bust |
| `custom-mouth.md`    | a new lip set drawn to match this picture                                                                     | the user requests a custom mouth                                     |
| `hidden-paint.md`    | the fixes for what a tilt or a swing uncovers, an image model's drawing of hidden hair and clothes among them | Step 10 finds something, or the user wants the head to turn further  |
| `expression-eyes.md` | eyes drawn for `squeeze`, `laugh` and `surprised`                                                             | the user said yes to Step 11                                         |

What an image model draws is always asked for first: the layers (Step 1b), the
eyes and brows as layers (Step 1c), a custom mouth (Step 5), the hidden hair and
clothes (Step 10), the expression eyes (Step 11), the cloth behind a ribbon
(`full-figure.md`).

Steps 1b and 1c alone are not asked again where the user's own request names both
the drawing and the way: "use my `GEMINI_API_KEY`: have Nano Banana 3 draw its
layers, and the eyes and brows as layers too" is the yes to both, by the API; one
that names the layers alone is the yes to Step 1b only, and 1c is still asked; one
that names the eyes and brows alone by the Codex image tool is the yes to Step 1c,
and 1b is not asked. The way is their key, the API, the web app or the Codex image
tool, in their words. A key that is merely set,
or the model's name alone, is no yes: ask. Say in a sentence what each request
costs and that the picture goes to Google (to OpenAI with the Codex tool), and go
on. What either step checks
before it offers still holds: where a check fails, make no request and say why.
A second request for the same layers is always asked for.

## When to use

- The user has ONE finished, front-facing picture of a character and wants it
  rigged, animated, or turned into an Iki model.

## When NOT to use

- No art at all: "make me a character" → the **iki-character** skill, which draws
  the picture and then follows this one.
- Art already split into layers, or a layered PSD → the editor's "Import layer
  set" / PSD import (`examples/editor`), or `auto_rig_from_layers` directly
  with role-named PNGs.

Some pictures this cannot do well. Check the survey (Step 1) against this list
and, on a match, **stop and tell the user plainly** what is wrong and what
picture would work, before reading a single landmark:

- **Not front-facing**: a three-quarter or profile view. The rig turns a front
  view; it cannot un-turn one.
- **A covered face**: a hand, a cup, a mask or a prop over the face or the mouth.
- **Hair over an eye**: an eye must be whole to blink, and a strand lying on
  the lash in the lash's colour cannot be split from it (Landmark reference,
  `eyes`); bangs across the brows and locks beside the eyes are fine.
- **A busy backdrop**: the backdrop must be transparent or ONE flat colour. A
  gradient, a pattern, a scene or a textured paper ground is refused by the cut
  (`… backdrop is not one flat colour …`). The user can give the same picture
  with a transparent background.
- **Arms and a full body**: the cut writes a bust (head, hair, neck and torso as
  one `body`). Without Step 1b's arms layer the arms stay painted on the torso
  and never move, raised or in front of the body as they are. With it
  (`@ikijs/mcp` 0.45.0) each arm turns about its shoulder as one piece, with no
  elbow (a full figure's hanging arms bend: `full-figure.md`). Arms that touch
  or cross each other, an arm behind the body and a hand over the face or the
  hair (the face and the front hair are drawn over the arms) are not cut apart:
  that picture takes the layers without an arms layer, its arms stay on the
  body, and the user is told so. A full-body picture, unless the user asked for
  a bust: `full-figure.md` says which can be rigged whole. Any other is cropped
  to a bust, since the whole figure leaves the face small (next point).
- **A small face**: the picture is scaled to a canvas 1100 px wide. A face under
  about 250 px wide on that canvas gives each eye only a few pixels to cut, and
  the blink and the gaze come out as smudges.
- **A bust cropped too tight**: the rig sways the torso on a lattice that must
  fit between the chin and the bottom of the picture. Let `h` be the chin's
  row minus the eye row (the irises' centres): a picture whose bottom edge
  lies less than 1.2 `h` below the chin is refused at the rig
  (`INVALID: auto-rig: layer "body.png": the body is too short between its
hips … would fold …`), and nothing in the landmarks fixes it. Ask for a
  wider crop; never pad or stretch the picture yourself.

## Prerequisites

- **The tools**, from the `iki` MCP server the plugin bundles:
  `view_illustration_grid` and `cut_layers_from_illustration` (both need
  `@ikijs/mcp` **0.38.0** or later), `auto_rig_from_layers`, `probe_rig`,
  `render_poses`, and for Step 10 only `merge_generated_layer` (**0.40.0** or
  later; without it, skip Step 10's drawings and tell the user the plugin
  needs updating for them), and for Step 11 only `lift_eye_set` (**0.43.0** or
  later, which also brings `view_illustration_grid`'s `grid: false` and
  `auto_rig_from_layers`' `eyeSets`; without it, skip Step 11 and say so in
  Step 12). In Claude Code they are plugin-scoped
  (`mcp__plugin_iki_iki__cut_layers_from_illustration`, …); Codex may use other
  prefixes, so resolve them by tool name. Look before anything else. **If
  `view_illustration_grid` and `cut_layers_from_illustration` are not listed,
  the server is older than 0.38.0**: tell the user that this skill needs
  `@ikijs/mcp` 0.38.0 or later and the plugin's bundled server is older, so the
  plugin needs updating (or, in an Iki checkout, build the working tree with
  `pnpm --filter @ikijs/mcp build` and drive `packages/mcp/dist/cli.js` over
  stdio as the **iki-character** skill's `rig-options.md` shows). Do not try to cut
  the picture by other means.
- **A browser** (Chrome, Edge or Chromium) for `render_poses` (Step 9); set
  `CHROME_PATH` for a non-standard install.
- **A working directory of your choice under the project**, for example
  `iki-char/` (this file writes `iki-char/`; put yours in its place). The
  tools refuse to write outside the directory the MCP server runs in (the
  project), and every output folder must exist before the call:
  ```bash
  mkdir -p iki-char/grid iki-char/layers iki-char/renders iki-char/renders/close
  cp <the user's picture> iki-char/picture.png   # keep its own extension if JPEG or WebP
  ```
  Keep it out of version control (`iki-char/` is already gitignored in the
  `iki` repo; elsewhere add yours to `.gitignore` before the first run). The
  user's picture and everything cut from it are theirs: never commit them.

## The frame

Every coordinate in this skill, in the landmarks, on the grid views and in the
cut's and `probe_rig`'s output is **canvas px on a canvas 1100 px wide**: the
picture scaled to 1100 px wide, its height by its aspect. Origin top-left, x
right, y DOWN: x runs 0 to 1099 and y 0 to the height minus 1, so the canvas's
right edge is x 1099, not 1100 (a point past it is refused). A coordinate
names one pixel; on the grid view, a line labelled `v` runs along the left
(top) edge of pixel `v`, so the pixel just right of (below) the line labelled
450 is 450.
Boxes are `[x0, y0, x1, y1]`, both corners inside the box.

**`L` and `R` are the CHARACTER's left and right.** `eyes.L` is the eye on the
VIEWER's right, so it has the larger x; the same goes for `brows.L` and for a
part you name `tail_L`. Two keys are in the viewer's frame instead:
`mouth.cornerL` is the viewer's LEFT end of the mouth line (the smaller x), and
a custom part's `side: "left"` takes the hair at smaller x.

> Sanity rule: every `L` key has the LARGER x of its pair, except
> `mouth.cornerL`, which has the smaller. The cut refuses a swapped eye pair
> (`INVALID: landmarks.eyes.L.box centre x … is not right of …`) but cannot
> catch swapped brows.

## Procedure

### Step 1 — Survey

```jsonc
// view_illustration_grid
{ "imagePath": "iki-char/picture.png", "outputPath": "iki-char/grid/whole.png" }
```

Defaults: the whole canvas, zoom 1, step 50. The text result's second line
gives the canvas size (`… on the 1100x1320 canvas …`): note the height. Open
`whole.png` and check the "cannot do well" list above, the crop's depth below
the chin included (read the eye row and the chin's row off a zoom 2 view of
the head). Then note, roughly, the
boxes to zoom into: the head, each eye, each brow, the nose, the mouth, each
lock hanging in front of an ear, and the root of every tail or ponytail.
Decide which locks are side locks (Landmark reference, `sideHair`) and which
parts are custom parts (Landmark reference, `customParts`); with any custom
part, read `custom-parts.md` before Step 3.

### Step 1b — Offer the picture's layers (optional, only after asking)

An image model can split the picture into full-canvas layers and draw what each
one hides (the hair behind the head, the clothes under the hair), where the cut
otherwise fills it in from the paint around it. The decomposition only supplies hidden paint. Two ways, each open only when its needs are met:

| way                                            | needs                                                                                                                                                                                                                         | costs                                                                                     | gives                                                                                                                                                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **the Gemini web app**, by the user's own hand | `cut_layers_from_illustration`'s listed `landmarks` schema has an `arms` key (`@ikijs/mcp` **0.45.0** or later)                                                                                                               | nothing more, within their account's limits; five prompts to paste as one message         | back hair, body, a bust's ears (from 0.68.0; before it four prompts, the ears on the face), face, front hair; a bust's arms stay on the body, a whole figure's come apart (`full-figure.md`); tails untried |
| **one request to Google's Gemini API**         | its input schema has a `decomposition` property (**0.44.0** or later), and `GEMINI_API_KEY` is set (the **iki-create-image** skill's `decompose-layers.mjs --check` says so; never print the key or put it on a command line) | about US$0.40 on their own key (measured 2026-12-12), 2 to 3 minutes, beside Steps 2 to 4 | the same, plus a custom-parts layer or, from 0.45.0, the two arms apart so that each moves                                                                                                                  |

**Without Gemini**, when neither way is open or the user has or wants none of it,
a bust's layers and its eyes and brows can come from the Codex image tool
(`gen-images.sh --check` passes): experimental, six to eleven images, and work of
your own to fit them. Ask for both steps at once, as `codex-layers.md` says, and
on a yes follow it; it needs the tool versions this step and Step 1c name.

Offer nothing, and go on to Step 1c, when none of these is open (say the option
exists, and that the plugin's server needs updating when that is why), or when
the survey shows hair lying over the clothes that you will cut as a part of its
own (Step 10's table): the layers cover parts behind the body only.

With both open, name both and recommend the API request: one request in place of
five pictures downloaded by hand, and it alone draws a bust's arms or the
custom parts apart. To a user who would rather not pay Google, recommend the web
app. Arms can be asked for when the survey
shows both, apart from each other, neither behind the body, no hand over the
face or the hair, and no custom part is declared.

Ask in plain words, and for a bust, where `gen-images.sh --check` passes, end with: "If you have no Gemini or would rather
not use it, the Codex image tool can draw the layers instead, which is experimental."
For the web app: "You can have Gemini draw what your
picture's layers hide, at no extra charge within your account's limits: I give
you five prompts, you paste them into Gemini as one message with your picture,
and download the five pictures one by one; I find them in your Downloads folder
and sort them. Your picture goes to Google under your own account. The arms stay
still, painted on the body. Or I cut it from the landmarks alone." (For a whole
figure the arms move. A bust whose ears stay on the face takes four.) For the API: "I can have an image
model split your picture into layers, which draws what the layers hide. That
sends your picture to Google's Gemini API, a second service besides the image
tool, with your own key: one request costs about US$0.40 and takes 2 to 3
minutes. The extra layers only fill hidden areas. Or I cut it from the landmarks
alone, which is free. If a request comes back faulty I will ask before each
further one, three at most. Shall I make the request?" (With the arms, add that
the same request draws them apart, so that each moves about its shoulder.)

**On a yes, read `layers.md`** and follow it: it has the prompts, and what the
layers change in every later step; then come to Step 1c. If they decline or do
not answer, go on to Step 1c: everything below is the cut on landmarks alone.

### Step 1c — Offer the eyes and brows as layers (optional, only after asking)

A cut from the picture alone leaves dotted bits of the lid crease and flecks of
lash on the skin when an eye shuts, a jagged lash half shut, and brows broken
where the bangs cross them. An image model can draw the brows, eye whites,
irises, lashes and lid creases as layers from an enlarged crop of the face, and
the cut then uses them in place of its own eyes and brows, over the face's own
skin. It does not depend on Step 1b's answer, and has the same two ways:

- **one more request to Google's Gemini API**, with `GEMINI_API_KEY` set (the
  **iki-create-image** skill's `decompose-layers.mjs --check` says so; never print
  the key or put it on a command line): about US$0.40, 2 to 3 minutes;
- **the Gemini web app**, by the user's own hand: nothing more, within their
  account's limits; six prompts pasted as one message, six downloads. It needs
  `@ikijs/mcp` **0.61.0** (`faceFeatures`' description then says that the web
  app's star is cleared).

The Codex image tool is the way without Gemini (`codex-layers.md`). An answer to
its question in Step 1b, a no included, settles this step too. Where Step 1b was not
offered, end this step's question on a bust with Step 1b's sentence about it.

Step 1c applies only when one of these three is open and these hold:

- `cut_layers_from_illustration`'s listed schema has a `faceFeatures` property
  and `view_illustration_grid`'s has `outputWidth` (`@ikijs/mcp` **0.51.0**).
  Without them, do not offer it, make no request, and say that the plugin's
  server needs updating.
- Both eyes are drawn open, each with a lower lid line or lower lashes drawn,
  read off one zoomed view of the eyes taken for this question (`view_illustration_grid`
  on the eyes' rows, zoom 3 to 4, step 10). The cut needs lower-lash paint on both
  sides, so a picture without it would be billed, or drawn by hand, and then fall
  back: do not offer it, and say why.

When it does not apply, or the user declines or does not answer, go on with
Step 2.

With both Gemini ways open recommend the API, and the web app to a user who chose it in
Step 1b or would rather not pay Google.

Ask on its own, after Step 1b's answer (a full figure: in one message with it,
`full-figure.md`), in plain words: "I can also have the eyes and brows drawn as
layers, which a cut from the picture alone does not do as cleanly: it leaves
dotted bits of the lid crease and flecks of lash on the skin when an eye shuts,
a jagged lash half shut, and brows broken where the bangs cross them. With the
layers the crease is one line that follows the lid." Then for the API: "That
sends the face of your picture to Google's Gemini API, a second service besides
the image tool, with your own key: one more request, which costs about US$0.40
(as measured 2026-12-17) and takes 2 to 3 minutes. If the answer is faulty I use
my own cut of the eyes and brows instead and tell you, at no further charge. I
ask again before any further request, two more at most. Shall I make the
request?" For the web app: "I give you a close-up of the face and six prompts to
paste into Gemini as one message, and you download the six pictures one by one;
I find them in your Downloads folder and sort them. It costs nothing more within
your account's limits, and the close-up goes to Google under your own account.
If they do not line up with your picture I use my own cut of the eyes and brows.
Shall I prepare it?"

**On a yes, read `face-features.md`** and follow it: it has the crop (the
request waits for the eyes' and brows' landmarks from Steps 2 and 3), the
prompts for each way, the checks and what the layers change in the later steps.

### Step 2 — One zoomed view per part

**Never read a coordinate off the whole-canvas view.** One canvas px is one
output px there, and a 1 px error is a missed eyelash. Every landmark comes from
a zoomed view of its own part:

| Part                         | `zoom` | `step`  | `crop` (canvas px)                    |
| ---------------------------- | ------ | ------- | ------------------------------------- |
| the head, hair and shoulders | 2 to 3 | 20      | the whole head with its hair          |
| each eye                     | 4 to 6 | 10      | the eye with 20 to 30 px around it    |
| each brow                    | 4      | 10      | the brow with 15 px around it         |
| the nose, the mouth          | 6      | 5 or 10 | the feature with 15 to 20 px around   |
| each lock in front of an ear | 3 to 4 | 10      | the lock from the bangs to its tip    |
| each tail or ponytail root   | 3 to 4 | 10      | the knot or ribbon and the hair round |
| the neck and the clothes     | 2      | 20      | the chin down to the canvas's bottom  |

```jsonc
// view_illustration_grid
{
  "imagePath": "iki-char/picture.png",
  "outputPath": "iki-char/grid/eye-L.png",
  "crop": { "x": 580, "y": 400, "w": 120, "h": 100 },
  "zoom": 6,
  "step": 10,
}
```

Keep each view under about 1500 px a side (`w` × `zoom`, `h` × `zoom`; split a
bigger crop into two views): a bigger image is shrunk when you look at it,
which undoes the zoom. The labels along the top and left edges are canvas px;
count from the nearest labelled line.

### Step 3 — Write `iki-char/landmarks.json`

Fill it in this order, each key from its zoomed view, by the **Landmark
reference** below. The skeleton has every key the cut needs, in that order;
**every number in it is a placeholder** for the shape of the value, not a
default — replace each one with what you read off the grid.

```json
{
  "samples": {
    "hair": {
      "base": [
        [550, 200],
        [420, 260],
        [690, 260]
      ],
      "shadow": [[380, 420]],
      "highlight": [[520, 170]]
    },
    "skin": {
      "base": [
        [470, 540],
        [630, 540],
        [550, 360]
      ],
      "shadow": [[550, 690]]
    }
  },
  "eyes": {
    "L": {
      "box": [590, 410, 690, 490],
      "iris": { "cx": 635, "cy": 455, "rx": 22, "ry": 28 }
    },
    "R": {
      "box": [410, 410, 510, 490],
      "iris": { "cx": 465, "cy": 455, "rx": 22, "ry": 28 }
    }
  },
  "brows": {
    "L": {
      "line": [
        [700, 392],
        [665, 380],
        [630, 377],
        [600, 382]
      ]
    },
    "R": {
      "line": [
        [400, 392],
        [435, 380],
        [470, 377],
        [500, 382]
      ]
    }
  },
  "nose": { "box": [540, 510, 562, 540] },
  "mouth": {
    "box": [510, 568, 590, 592],
    "cornerL": [518, 580],
    "cornerR": [582, 580]
  },
  "frontHair": [
    [550, 140],
    [450, 170],
    [380, 240],
    [350, 330],
    [360, 400],
    [740, 400],
    [750, 330],
    [720, 240],
    [650, 170]
  ],
  "sideHair": {
    "L": [
      [735, 330],
      [760, 330],
      [770, 420],
      [765, 520],
      [745, 525],
      [740, 420]
    ],
    "R": [
      [365, 330],
      [340, 330],
      [330, 420],
      [335, 520],
      [355, 525],
      [360, 420]
    ]
  },
  "skull": [
    [355, 470],
    [350, 360],
    [380, 260],
    [450, 195],
    [550, 175],
    [650, 195],
    [720, 260],
    [750, 360],
    [745, 470]
  ],
  "shellLower": [
    [330, 470],
    [360, 560],
    [450, 620],
    [550, 635],
    [650, 620],
    [740, 560],
    [770, 470]
  ],
  "skinSeeds": [
    [470, 540],
    [630, 540],
    [550, 380],
    [345, 500],
    [755, 500]
  ],
  "bodySeeds": [
    [550, 700],
    [550, 900]
  ],
  "neckTopY": 455,
  "customParts": []
}
```

Optional keys: `brows` (each side optional), `nose`, `sideHair` (each side
optional; drop it when there is no side lock), `customParts` (leave `[]` or
drop it when there is none), and `backgroundSeeds`, `paintSeeds` and
`bodyOnly`, which you add only when a check asks for them (Step 6), and `arms`,
which you add only with Step 1b's arms layer (`layers.md`). Any other key is refused.

### Step 4 — Check the landmarks drawn over the picture, before cutting

```jsonc
// view_illustration_grid, with the landmarks.json contents as `landmarks`
{
  "imagePath": "iki-char/picture.png",
  "outputPath": "iki-char/grid/check-eye-L.png",
  "crop": { "x": 580, "y": 400, "w": 120, "h": 100 },
  "zoom": 6,
  "step": 10,
  "landmarks": { "…": "the whole landmarks object" },
}
```

Each shape is drawn in its key's colour between a dark and a light stroke, so it
reads over any paint, and labelled with its key (`eyes.L.iris`, `skinSeeds[2]`).
Go part by part at the same zooms as Step 2: does each eye box hold the whole
eye with its lash wings and lower lashes, does each iris ellipse sit on the
disc, does each brow line run along its brow's middle, are the mouth corners
on the line's ends, does `frontHair` run along the parting and the strands'
own edges, does each `sideHair` polygon hug its lock from inside `frontHair`
down to its tip, does `skull` stay inside the ears, does every seed
and sample sit on flat paint of its class? Then one whole-head view (zoom 2,
step 20) for the polygons. Fix what is off now: this costs nothing and catches
most errors before a cut.

### Step 5 — Cut

**Use the bundled lip set, unless the user chose another mouth.** Before the
first cut tell them in a sentence, without waiting for an answer: the mouth gets
a ready-made lip set that opens over teeth and a tongue, and they can have their
original mouth kept instead (exact at rest, stretched when it talks) or a set
drawn in their picture's style (sent to the image service, may cost money). Every
re-cut keeps the mouth last chosen. Replace
`<skill-dir>` with the absolute directory of this loaded `SKILL.md`. Read
both PNGs directly from there. No image service or confirmation is needed
for this mouth. Keep any `decomposition` from Step 1b and any `faceFeatures` from Step 1c.

- For a mouth already open, omit `keepDrawnLine` and tell the user the set
  supplies the closed line.
- If the user wants the exact original mouth, omit all three mouth options.
  Keep the `mouth` landmarks. A single `mouth` layer stretches on
  `ParamMouthOpenY`, so a thin line cannot reveal an interior.
- For a custom drawing, follow `custom-mouth.md` before cutting. Use the
  bundled pair unless the user approves generation or supplies their own pair.

```jsonc
// cut_layers_from_illustration
{
  "imagePath": "iki-char/picture.png",
  "outputDir": "iki-char/layers",
  "mouthKeyed": "<skill-dir>/assets/mouth_keyed.png",
  "mouthInterior": "<skill-dir>/assets/mouth_interior.png",
  "keepDrawnLine": true,
  "landmarks": { "…": "the whole landmarks object" },
}
```

`INVALID: landmarks.<path> …` means the landmarks broke a rule (a missing key,
a point off the canvas, `cornerL` not left of `cornerR`, a swapped eye pair):
the message names the field. Fix it and call again. A refusal writes nothing.

- `INVALID: keepDrawnLine: …` (too pale or too open to fit a line): retry
  with both PNGs and without `keepDrawnLine`. Use the set's closed line.
- If the cut reports a minimum corner distance, check both ends at zoom 6.
  Use the outer edges of the strokes within `mouth.box` if that is enough
  (Wave needed 47 px instead of 44). If the mouth is still too small or the
  set runs off the canvas, keep the drawn mouth by omitting all three options
  and report the limit. Never widen the face or invent corners.
- **`rim.green` and `rim.pale`** (a transparent picture only, `@ikijs/mcp`
  0.50.0): what a background remover left of the old ground on the edge, a
  pixel or two wide. It shows on the user's page and hardly in a render: agents
  who only looked called a rimmed edge clean. Believe a `WARN` over your eye and
  act on it before rigging; a pass on white hair proves nothing for a pale rim.
  If both warn, do `rim.green` first and read `rim.pale` again.
  - `rim.green`: cut again with `"keyedFrom": "green"`. If the character has
    thin green lines, a green rim light or grainy pale green paint, which it
    softens, use a script of your own instead.
  - `rim.pale`: a script of your own (Step 6) on a copy of the picture, at its
    own size (the hint's point is in canvas px: times the picture's width over
    the canvas's), then cut the copy. The pixels within two of a clear one
    (alpha 0), faint ones included, are the old ground mixed into the paint. For
    each, take the up to 3 pixels straight in from its clear side, stopping at a
    clear one, every colour read from the script's input, never from a pixel it
    has already changed. Where the darkest of them is darker than the pixel by
    over 10 levels, give the pixel that one's colour and keep its alpha. Not a
    colour from deeper in and not a blurred average: both pull skin out over the
    outline, and a blur leaves white, red or black dots on thin strands. A
    strand with nothing inside stays as it is. Do not delete the outer pixels,
    which eats thin strands.

    Before cutting the copy, put it beside the picture on a dark ground,
    enlarged 4 times or more, at thin strands and at an outline over skin, and
    look for new dots. If the new cut still warns and the copy still shows the
    rim, run the script again on the same input, recolouring the pixels within
    three of a clear one instead of two. Leave the rim only where the edge is
    drawn light, in the paint's own hue.

  The new cut prints both again, and they should be under the limit. Where one
  is not, because the edge is drawn that way or the rounds are spent, say so.
  Give both values in Step 12.

- For a missing bundled file, check the loaded skill path and installation.
  Report a broken bundle. Never generate a replacement without permission.

The text result lists the written files (role layers, then `custom/<id>.png`
per custom part, then `drawn/mouth_ink.png` with `keepDrawnLine` (Step 7),
then `preview-labels.png` and `preview-landmarks.png`), then one line per
check, `CHECK <id>: pass|WARN|FAIL <value> (limit <limit>) <hint>`, then the
`MEASURE:` lines, then with `keepDrawnLine` two more: `MOUTHLINE: <n> dark
columns x <a>..<b>, fit residual mean <r> px` (the drawn mouth's line: the
columns it was fitted to and how far the fit lies from them on average; the
`mouthLine` check warns over 1 px) and `CLOSEDMOUTH {"line":[…],"inkPath":"…"}` (what
Step 7 takes Step 8's `closedMouth` from), then with a lip set `DETAILLAYERS
[{"role":"…","path":"…"},…]` (Step 8's `detailLayers`; `@ikijs/mcp` 0.65.0), and last
`CUT pass` or `CUT FAIL: <failed check ids>`.

Every round, do all three:

1. **Read every `CHECK` line and the last line** (The checks, below). Every hint
   names the landmark to move, often with the numbers.
2. **Read `iki-char/layers/preview-labels.png`**: each label tinted over the
   picture at 60 %: peach = face, red = front hair, orange = a side lock,
   purple = back hair, blue = body, light grey = an arm (both alike), brown = an ear on a layer of its own (Step 1b), green = the features lifted off the face (eyes, brows, nose, mouth),
   and the custom parts in order cyan, green, yellow, magenta (a second custom
   part's green is close to the features': tell them apart by where they are).
   Untinted means keyed as backdrop, in no layer. It is canvas-sized, so look
   at it once whole, then through `view_illustration_grid` (its `imagePath`,
   the same canvas px) at zoom 3 to 4 on the places that go wrong: each ear,
   each eye's corners, both shoulders, and every place the hair meets the
   neck or the clothes. Every painted pixel takes some label (paint no flood
   reached takes its nearest one), so look for paint under the wrong colour:

   | you see                                                                                      | it means                                                                                                      | do                                                                                                                   |
   | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
   | a shoulder's or a garment's edge tinted hair †                                               | its outline touches the hair and went with it: it rides the head and shows as a ghost line on a turn          | a `bodyOnly` polygon round that stretch of outline, clear of the hair                                                |
   | a whole garment tinted hair †                                                                | its colour is nearer the hair samples                                                                         | a `bodyOnly` polygon over the garment                                                                                |
   | hair tips beside the neck tinted body †                                                      | a tone no hair sample covers, or a thin tip lying on the clothes read as their outline: it will not move      | a `samples.hair` point on the tip (a piece holding a hair sample is never read as an outline); no `bodyOnly` over it |
   | an ear, or an ear lobe, tinted hair (purple, or orange inside a side lock's polygon) or body | no skin seed reaches it (a line or a lock cuts it off from the face)                                          | a `skinSeeds` point on it, one per piece; `skull` stays off the ear                                                  |
   | a lock in front of an ear tinted purple                                                      | it is not in a `sideHair` polygon: on a turn the face slides over it and the ear behind it reads as an island | a `sideHair` polygon round it (Landmark reference)                                                                   |
   | back hair beside a lock tinted orange                                                        | the `sideHair` polygon is wider than the lock: that hair will ride the face                                   | trace the polygon closer to the lock                                                                                 |
   | skin tinted hair, or hair tinted face †                                                      | a sample on a line or on the other class's paint, or a tone no sample covers                                  | move that sample onto flat paint (`seeds` may name it), or add one on the tone                                       |
   | a tail or ponytail tinted purple                                                             | it is not cut out as a custom part, or its `line` / `polygon` misses it                                       | a `customParts` entry, or move its line                                                                              |
   | backdrop tinted anything                                                                     | backdrop the figure encloses (between the neck and a tail, under an arm), which the border's flood missed     | its point (`pockets` names it, or lists it as a likely gap or among the other regions left) in `backgroundSeeds`     |
   | figure paint left untinted                                                                   | paint keyed as a gap between strands                                                                          | a point inside it, or on the paint within a few px of it, in `paintSeeds` (`pockets` lists the keyed pockets)        |

   † does nothing where one of Step 1b's layers covers the pixel (`layers.md`).

3. **Look at the eye layers** as Landmark reference, `eyes`, "Checking the
   eye layers" says: every round, and after any change to an eye landmark.

### Step 6 — Fix and re-cut: at most three rounds

Move the landmarks the hints name, add the optional keys a check asks for, view
the changed landmarks (Step 4), and cut again into the same `outputDir` (files
are overwritten; a role this cut no longer writes is removed). Once Step 10 has
merged drawings into the layers, every cut is followed by replaying
`iki-char/merges.json` (`hidden-paint.md`, "Record and replay").

**A hint can chase the wrong thing.** It reads paint, not intent: a hair wisp
or a crease touching an eye box, a hair outline along a brow. Before obeying a
hint, view the place it names (its x and y) at zoom 6 or 8 and check that what
it describes is the part. If you followed the same hint twice and it asks
again, stop following it: look at the layer and the preview, decide, and say
in Step 12 which hint you left and why.

**At most three fix rounds after the first cut.** Then stop fixing, keep the
best cut that ends `CUT pass`, and report what still warns or fails rather than
looping. A cut that still ends `CUT FAIL` after three rounds is not rigged
(a full figure has one other way: `full-figure.md`, section 3):
report the failing lines and the preview to the user.

`CUT pass` with `WARN` lines is normal (The checks, below).

**What no landmark and no tool option fixes, fix with a script of your own.**
The tools hold what is true of every character; what is peculiar to this one
(a coloured rim, stray specks, a patch under one lock) is yours to write for it,
at this step or any later one. Do not report "the tool cannot do it" before
trying one, except for the limits this file says to report. It fixes how a
passing cut looks: the cut's checks never see a layer script's work, so it does
not turn a `CUT FAIL` into a cut to rig, and a re-cut for a cleaned picture or a
`keyedFrom` is one of the three rounds (with none left, run a script on the
layers).

- Work on a copy of the picture before the cut, or on the layer PNGs after it.
  Never edit the written `.iki`, nor the user's own file. A cleaned copy keeps
  the picture's size and framing, and stands for the picture in every later call
  (`imagePath`, a drawing's `--ref`).
- Keep what the next tool reads: each PNG's name and pixel size, its paint where
  it was, real transparency (no flattening onto a colour).
- Change only the place at fault, and take its colours from the picture's own
  paint. Then look: rig, render the pose that showed it on a dark page, before
  beside after, and view the rest pose too. Drop a script that does not plainly
  help.
- Keep it in `iki-char/scripts/`, its inputs and numbers in it. A cut writes the
  layers anew, so run the layer scripts again after every cut, after
  `iki-char/merges.json` is replayed if there is one, and look at the spot again:
  a script written before the merges now runs on merged paint.

### Step 7 — The mouth

Check the **latest successful cut**. With a lip set, expect `mouth_inner`,
`lip_lower` and `lip_upper` in place of `mouth`, plus `mouth_teeth` and
`mouth_tongue` for the bundled pair. Check the `MEASURE: lips: opening …`
line and inspect the corners. If only `mouth` is listed, verify that Step 5
actually called for the drawn mouth before proceeding.

For the bundled set, pass **only the `line`** from `CLOSEDMOUTH` as Step 8's
`closedMouth`. This keeps the curve without doubling the bundled tips with
the original corner ink. For a custom set see `custom-mouth.md`. Without
`CLOSEDMOUTH` omit `closedMouth`. If the server skipped `keepDrawnLine`
(it needs `@ikijs/mcp` 0.40.0), report that the set supplies the closed line.

### Step 8 — Rig

```jsonc
// auto_rig_from_layers
{
  "layers": [
    { "path": "iki-char/layers/hair_back.png" },
    { "path": "iki-char/layers/body.png" },
    { "path": "iki-char/layers/face.png" },
    // … every role PNG the cut listed, nothing under custom/, drawn/ or detail/, no preview*.png
    { "path": "iki-char/layers/hair_front.png" },
  ],
  "outputPath": "iki-char/character.iki",
  // The record of what made it: the iki-character skill's rig-options.md,
  // "What the result says". Leave out what you do not know, and a step no AI
  // model did: an artist's picture, a cut without a split.
  "name": "<the character's name>",
  "models": {
    "picture": "<the AI model that drew it>",
    "layers": "<the AI model that split it>",
    "agent": "<your model id>",
  },
  "quantizeColors": 256,
  // custom parts: "customParts" and "bakes", as custom-parts.md says
  // Only when the latest cut returned CLOSEDMOUTH (Step 7).
  "closedMouth": {
    "line": [
      [506, 641.5],
      [510, 642.8],
      // …
      [602, 640.1],
    ],
  },
  // Only when the latest cut returned DETAILLAYERS: its JSON as it is.
  "detailLayers": [
    { "role": "mouth_inner", "path": "iki-char/layers/detail/mouth_inner.png" },
    // …
  ],
}
```

Pass exactly the role layers the latest cut listed, the side locks
(`hair_side_L`, `hair_side_R`) among them: a feature that was not found writes
no layer, and passing a stale file is refused or wrong. `detailLayers` are the lip
set's crops at twice the pixels, shown in the layers' place: where a script of
yours painted on a lip layer, leave that role's entry out. Leave `turnTargets` and
`patches` out. The default head turn and nod are projected. Leave their
plan fields out for the first rig (full figure settings in `full-figure.md`).
Check `hair_back.png` first. Its sides should be lit hair in past the temples,
from Step 1b's layers or `hidden-paint.md`'s SIDES drawing. Check the neck
extends behind the jaw and inspect both upper corners on the nod. If the
paint runs out, repair the layer or reduce `nod.angle` and measure the bakes
again.

`customParts` with their
`bakes` (`custom-parts.md`), `drawnArms` (`layers.md`) and `eyeSets`
(`expression-eyes.md`) are left out too unless that file says to pass them.
**Without custom parts there is no bake**: one rig call is this step.

Keep `quantizeColors: 256` (the model must load on a page) unless the render at
full size shows its palette (a band on the skin, a colour visibly off, a ragged
hair edge); then rig without it and tell the user the model is bigger. **Never
edit the written `.iki`**: a fix goes into the landmarks, the layers or the
rig's inputs.

The model's expressions, motions and loops are the rig's defaults plus the
ones kept in `iki-char/animations.json`. When that file exists (an earlier
run's), read it first and pass its `extraExpressions`, `extraMotions` and
`extraLoops` on every rig of this run, a key left out when the file lacks it.
An expression, a motion or a loop that suits this picture (ears that droop
when sad, a pout), on your judgement or the user's request, is added to that
file and passed on this rig and every later one (Step 10's, Step 11's
candidate); an `INVALID: extraExpressions…`, `extraMotions…` or
`extraLoops…` is your own input to correct before rigging again. The
judgement and the file are the **iki-character** skill's
`extra-animations.md`, beside that skill's `SKILL.md`. It needs
`@ikijs/mcp` 0.53.0, checked on the tool's input schema: with an entry in the
file or an animation being added (the user's or your own), and no
`extraExpressions` field, stop before rigging and tell the user the version
it needs.

When you pass `closedMouth`, check for the rig's `CLOSEDMOUTH:` line.
If it is absent, the server ignored the curve. Report this in Step 12.

**What the text result shows**, in order: the `.iki` path; the `RIGPLAN:`
line; with `drawnArms`, `DRAWNARMS: L shoulder <x>,<y> turns on ParamArmL over
-12..12, R …` (the parameter and range each side was rigged with); with
`closedMouth`, the `CLOSEDMOUTH:` line (how far the corners moved
onto the drawn line and the curve, eased out by `ParamMouthOpenY` 0.3) and, with its `inkPath`, the `MOUTHINK: painted <n>
texels, <c> of <w> ink px covered` line (how much of the drawn corners' ink
the upper lip carries); with `eyeSets`, one `EYESET <expression>:` line per
set (its parameter, parts, boxes and how far the eye lattice grew); the fold report (`FOLD …` lines or `FOLDS: none
over N poses`, then `FOLDS expected: …`); the `PHYSICS` lines; with side locks and a nose, the
`HAIRSIDE` lines; with custom parts, the `CUSTOM`, `BAKE` and gate lines.
`HAIRSIDE cover <role>` says how far the lock's outer edge lies outside the
head's edge at the turn and at rest (negative: the turn bares cheek the lock
hides at rest), and `HAIRSIDE tail <role>` how far the eye and its lash lie
from the lock's face-side edge on the turn (negative: under the lock, as
intended). They are report-only: quote them in Step 12 and look at the ears
in the close-ups. It does **not** print the head's width or the turn the
rig settled on (`turn.achieved`, `turn.clamped`): those are only in the
structured result. What tells you the turn is cut down or the head mis-measured:

- before rigging, `frontHairWidth` passing, and no tail or side hair beside
  the head left purple on `preview-labels.png` (both widen the head the turn
  is fitted to);
- on the `RIGPLAN:` line, `turn.amount=<v> (requested 1, clamped at <v>)`: the
  art left the far eye too little room and the turn was cut down. Report it.
  With no `nose` layer no turn is fitted at all;
- after Step 9, the `SWEEP turn` lines and `turn/sheet.png`.

**`MOUTHINK`** appears only with `inkPath` and is report-only. A low covered share (`<c>` well under `<w>`;
mint's prototype covered 75 of 85) means some of the drawn ink lies where
`lip_upper` does not land at rest: the line or the ink is off the drawn mouth.
Look at the closed mouth in Step 9's close-up; if a corner lacks its ink,
check the cut's `MOUTHLINE` residual and the mouth landmarks, re-cut, and
rig again; if it still falls short, report the share to the user.

**`FOLD` lines** are report-only and never refuse the rig. `FOLDS expected:`
lists the closures the rig draws on purpose (an eye shut, a mouth
shut, pursed or half open, a forearm while another drawing of it shows): not findings (from `@ikijs/mcp` 0.39.3 on, a part turned inside out there is still
a `FOLD` line). A `FOLD flip …` or `FOLD collapse …` line names the part, its
`pose [<settings>]` and where it rests in model px (canvas px). One whose only
pose is the stress pose (`ParamAngleX`, `ParamAngleY` and `ParamAngleZ` all at
-30, the mouth open, the brows apart) is the extremes stacked: report it to
the user, do not chase it. Any other: render that pose with a crop round the
point it names (Step 9) and report what shows.

### Step 9 — Render

```jsonc
// render_poses
{
  "modelPath": "iki-char/character.iki",
  "outDir": "iki-char/renders",
  "sweep": { "name": "turn", "preset": "turn" },
  "sweeps": [
    { "name": "turn-nod", "preset": "turn-nod" },
    // With custom parts also add { "name": "roll", "preset": "roll" }
  ],
}
```

An `INVALID` saying no browser was found: tell the user to install Chrome,
Edge or Chromium or set `CHROME_PATH`, and report without renders. The
standard shots are 560 px on a transparent ground (most viewers show it
white). Look at `rest.png` beside the picture (allow for the fitted mouth),
`turn-m30.png` and `turn-p30.png` (no tear, no hole, the hair and any tails
staying on), `mouth-open-1-form-0.png` (the mouth open) and `turn/sheet.png`
(the turn in motion; `turn/index.html` is the flipbook). The `SWEEP turn`
lines give each eye's and the nose's travel in face widths (`fw`): there is
no pass mark; for scale, a cut bust with no custom parts read eyes 0.23, nose
0.34, plate 0.14. `SWEEP nod` gives, at a turn of -30, 0 and +30, how much
the gap between the eyes (and the mouth's width) changes over a full nod;
`SWEEP corner` how far each eye and the nose land at the four turn-and-nod
corners from where the turn and the nod alone would add up to. Report a nonzero gap or width range and check for sideways drift in
the frames. Eye residuals alone are expected when the eyes tilt vertically
on a diagonal. A picture
whose hair touches its top edge is cut off there in
every frame: that is the picture, not a defect.

To look at the model on a dark page, add `"background": "#101014"`. Do it on
every picture before calling it done, in crops of about 200 canvas px (`poses`
with a `crop`, below) where hair ends against the ground on each side and along
a shoulder: what is left of the old ground is a pixel or two wide, and the
560 px shots do not show it. Never report a clean edge from a look alone; say
what `rim.green` and `rim.pale` gave if the picture is transparent (Step 5).
Then:

- a gap that shows the old ground, on a picture cut from a flat backdrop: each
  one the `pockets` hint lists goes in `backgroundSeeds`, as Step 5 says (seeds
  do nothing on a transparent picture);
- a rim on a transparent picture: Step 5's `rim.*`;
- any other rim or speck: a script of your own (Step 6).

560 px is too small to judge a brow, a blink's leftovers or the neck's edge,
so render close-ups too: `poses` (which replaces the standard set) with a
`crop` in canvas px round the head, drawn 720 px wide. Take the crop from the
`skull` box with 20 to 40 px around it and down past the chin:

<!-- prettier-ignore -->
```jsonc
// render_poses
{
  "modelPath": "iki-char/character.iki",
  "outDir": "iki-char/renders/close",
  "poses": [
    { "name": "rest", "values": {}, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "turn-m30", "values": { "ParamAngleX": -30 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "turn-p30", "values": { "ParamAngleX": 30 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "nod-m30", "values": { "ParamAngleY": -30 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "nod-p30", "values": { "ParamAngleY": 30 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "eyes-shut", "values": { "ParamEyeLOpen": 0, "ParamEyeROpen": 0 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "brows-up", "values": { "ParamBrowLY": 1, "ParamBrowRY": 1 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "mouth-open", "values": { "ParamMouthOpenY": 1 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    // with closedMouth, the line handing over to the open mouth:
    { "name": "mouth-0.1", "values": { "ParamMouthOpenY": 0.1 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "mouth-0.2", "values": { "ParamMouthOpenY": 0.2 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "mouth-0.3", "values": { "ParamMouthOpenY": 0.3 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } },
    { "name": "gaze", "values": { "ParamEyeBallX": 1, "ParamEyeBallY": 1 }, "crop": { "x": 330, "y": 150, "w": 440, "h": 560 } }
  ]
}
```

Look for, in each: **turns and nods**, a gap or an edge where the chin meets
the neck (the neck's top showing: move `neckTopY` up), a line left behind on
the shoulders (Step 5's table), hair coming apart from the head; at each ear
with a side lock, the near ear whole with the lock riding over it, and on the
far side the part of the ear the lock covered at rest filled in without the
ear's drawn lines (a known limit: report it, no landmark fixes it; an ear on a
layer of its own, Step 1b, has them); **eyes shut**, the lid folded down onto a line that curves down at its middle, with no white, iris
colour or lash left above or below it; **brows up**, the brow moved whole,
with no trace of it left on the skin or in the hair where it was; **mouth
open**, the mouth opening without a smear round it; with `closedMouth`,
**rest and mouth 0.1 to 0.3**, the shut line on the drawn mouth's curve,
the curve easing into the open mouth by 0.3 and the corners keeping their height
(the mouth is a little narrower there than shut) without doubled tips; with the bundled set, **the mouth beside the rest of the
face**: where its line weight or colours clash with the picture's style, say so
in Step 12 and offer the other two mouths (Step 5); **gaze**, the iris moving
inside the white with no ring of its old edge and no white showing at its
old place. Crop tighter (an eye, the chin) on anything that looks off.

**Check the near temple** as the bangs move away, on the viewer's left
at `ParamAngleX` +30 and right at −30. Look for bare skin, smeared paint
or a dark strip in `turn-nod/index.html`, including both raised corners.
Offer to fill the missing hair on `hair_back` with `hidden-paint.md`'s SIDES
drawing. If the user skips it or the drawing still runs out, lower
`rigPlan.turn.angle` from 34° (try 28°
first) and keep the widest clean turn. A positive angle keeps projection.
Use 0 for parallax if even a smaller turn exposes the gap. After a change,
measure the ties again, rebuild the bakes and repeat the sweep.

### Step 10 — Find what the picture hides (on every picture)

The cut fills what each layer hides from the paint around it. Where a move
uncovers far more than that fill can make up (the hair behind the shoulders on
a tilt, a tail's inner edge as it swings, the clothes under hair lying on
them), it shows. This step finds those places. The fixes, some by landmarks alone, the rest with an image model's drawing of the hidden hair or
clothes, merged into the layers only where a layer above covers them at rest,
so the visible layers stay in place, are in `hidden-paint.md`.

**Find what breaks.** Render the `roll` sweep and close-ups round the
shoulders and the neck: two crops, each a little over half the canvas wide
(the viewer's left half, then the right), from about 60 px above
`mouth.box`'s top down to the canvas's bottom. On twin's 1100 × 1100 canvas
they were `{ "x": 0, "y": 480, "w": 560, "h": 620 }` and
`{ "x": 540, "y": 480, "w": 560, "h": 620 }`
(`mkdir -p iki-char/renders/shoulders` first):

<!-- prettier-ignore -->
```jsonc
// render_poses
{
  "modelPath": "iki-char/character.iki",
  "outDir": "iki-char/renders/shoulders",
  "sweeps": [{ "name": "roll", "preset": "roll" }],
  "poses": [
    { "name": "left-rest", "values": {}, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-roll-m20", "values": { "ParamAngleZ": -20 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-roll-p20", "values": { "ParamAngleZ": 20 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-turn-m30", "values": { "ParamAngleX": -30 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-turn-p30", "values": { "ParamAngleX": 30 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-nod-m30", "values": { "ParamAngleY": -30 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-nod-p30", "values": { "ParamAngleY": 30 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-body-m10", "values": { "ParamBodyAngleX": -10 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-body-p10", "values": { "ParamBodyAngleX": 10 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-sway-m8", "values": { "ParamHairBackSway": -8 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    { "name": "left-sway-p8", "values": { "ParamHairBackSway": 8 }, "crop": { "x": 0, "y": 480, "w": 560, "h": 620 } },
    // … the same eleven again with the right crop, named "right-…"
  ]
}
```

Look at `roll/sheet.png` (`roll/index.html` plays it) and every close-up at
full size, and name each defect you see:

| you see                                                                                                                     | it is                                                                                                                                  | the fix (`hidden-paint.md`)                                                             |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| a body-shaped hole in the back hair that turns with the head on a tilt: backdrop where the shoulders' outline was (Stella)  | the hair behind the shoulders was never drawn: the back hair ends at the body's outline, and the hole rolls off the body with the head | hidden hair: the HAIR drawing merged into `hair_back`                                   |
| a tail under the body carrying a thin line of sleeve or collar off the shoulder as it swings (twin)                         | the shoulder's outline touches the tail and was cut with it                                                                            | a `bodyOnly` band along that outline, and a re-cut                                      |
| a tail running out of paint as it swings: its inner edge cut off along the shoulder's line (twin)                           | the cut carries a tail only 16 px under the body's edge                                                                                | hidden hair: the HAIR drawing merged into that tail                                     |
| pale streaks or empty spots on the clothes where hair lies over them, on a turn or a nod (mint)                             | hair lying over the shoulders is back hair, drawn behind the body, and the body has no paint under it                                  | the hair cut as custom parts with `over: "body"`, a re-cut, and the BODY drawing merged |
| the clothes under a side lock or beside the neck smeared or blotched on a turn, where the cut filled them in under the hair | the cut's fill under hair drawn after the body                                                                                         | hidden clothes: the BODY drawing merged into `body`                                     |

Nothing in that list on the sweep and the close-ups: this step is done.
Look at the same places on every picture: a defect not named here is still
yours to report in Step 12.

**One of them shows: read `hidden-paint.md` and follow it.** It has the fixes
and the question to ask before a drawing, whose merge needs
`merge_generated_layer` (Prerequisites).

### Step 11 — Draw expression eyes (optional, only after asking)

A picture draws its eyes open. Without more, `laugh` bends them shut into a
smile, `surprised` raises the brows and opens the mouth, and `squeeze` (the
`> <` face) does not exist. An image model can draw the eyes of these three
instead, and the rig shows them in place of the normal eyes while the
expression plays. Offer it last, on the final cut, after Steps 9 and 10
have passed. It needs `lift_eye_set` (Prerequisites).

**Ask first.** The crop of the user's picture goes to the image service, two or
three images per expression, billed, and up to two more batches for an
expression whose first do not lift clean. Ask in plain words, for example: "I
can also have eyes drawn for three expressions: squeezed shut (`> <`), laughing
(`^^`) and shocked. That sends the face of your picture to the image service,
two or three tries per expression, and up to two more batches of those for
an expression that does not lift clean, so it may cost money; your resting eyes
stay exactly as drawn. The drawn eyes show while that expression plays and do
not blink or follow the gaze. Which of the three do you want, if any?" If they
decline or do not answer, go to Step 12. On a yes, read `expression-eyes.md`
and follow it.

### Step 12 — Report to the user

- Where the `.iki` is (`iki-char/character.iki`), and that it plays
  in the Iki playground (https://zeikar.dev/iki/playground/, Model picker →
  "Load a .iki file…").
- Which mouth was used (bundled, custom or original), whether it follows the
  drawn curve and any fallback. Say what came from their picture and what
  `layers.md`, `codex-layers.md`, `hidden-paint.md` and `expression-eyes.md` added.
- Each option skipped, and why: Step 1b, Step 1c, Step 10's drawings or Step 11 declined, not open here, or
  its tool older than it needs.
- The three or four landmarks you are least sure of (a soft-edged brow, an iris
  half under the lash, a tail's knot), with the coordinates, so they know where
  to look.
- With `closedMouth`, the cut's `MOUTHLINE` residual. Only with `inkPath`,
  include the rig's `MOUTHINK` cover (`<c> of <w>` ink px).
- With Step 1c's layers: what `face-features.md` says to report.
- Each script of your own: what it fixed, and that a new cut needs it run again.
- For a transparent picture, `rim.green` and `rim.pale` from the last cut.
- What still warns (the `WARN` lines left, any hint you chose not to follow and
  why, a clamped `turn.amount`, a `FOLD` line, the `HAIRSIDE` lines, an
  `EXPOSED` gate line) and what
  shows in the renders: a soft face edge on a big turn, a stretched mouth.

## Landmark reference

In filling order. "Off" says what goes wrong when it is placed wrong.

### `samples`

`{ "hair": { "base", "shadow"?, "highlight"? }, "skin": { "base", "shadow"? } }`,
each a list of `[x, y]` points (base: 1 or more; at most 32 points per class). A
pixel is hair or skin by which set its colour is nearer, so these decide the
whole cut. Each point reads a 5 × 5 px patch: keep it 3 px or more from any line.

- `hair.base`: two or three points on flat mid-tone hair, spread over the head,
  away from lines and strand edges.
- `hair.shadow`: on the darkest flat shading of the hair.
- `hair.highlight`: on the sheen, if the hair has one. A pale sheen can lie
  near a pale garment's colour and pull its shading into the hair (cloth
  shading tinted hair on `preview-labels.png`): drop or move the highlight
  point, and put a `bodyOnly` polygon over the cloth.
- `skin.base`: a cheek and the forehead, away from the blush.
- `skin.shadow`: the shade under the bangs, or under the chin on the neck.

Never on a line, never on a blush. To check a point, view it at zoom 8, step
5: its 5 × 5 patch is one grid cell and must be one flat colour. `seeds` is
the test the cut runs: a bad point fails it as `<path> [x, y] reads as <class>
to the other samples: …` or `… is on the backdrop …`. Off: a wrong sample is
the commonest cause of hair and skin swapping, across the whole picture.

### `eyes.L`, `eyes.R`

`{ "box": [x0, y0, x1, y1], "iris": { "cx", "cy", "rx", "ry" } }`.

- `box`: the whole eye drawing with 2 to 4 px to spare on every side: the lash
  wing's tip, the lower lashes, the lower lid line. Not the brow, not hair.
  The boxes `opening`'s hints suggest leave the same 2 to 4 px. Off: a box that
  clips the eye leaves the clipped paint on the face and tears the lash on a
  blink (`opening` fails and says how far to grow it); a loose box takes the
  shading round the eye into it (`opening` warns).

  **Strands at the box's edge.** A hair wisp or a line that crosses into the
  box without touching the eye's ink is left out of the eye by itself: never
  grow a box along one. One that touches the eye's ink (a strand lying on the
  lash wing) is not: it is cut into the eye layers and folds with the lash on
  a blink, and no check says so. Where the hair is as dark as the lash, the
  tool cannot tell them apart at all: everything in the box that is not skin
  is the eye's. It shows as hair-shaped pieces in the eye layers (below).
  Pulling the box in off
  such a strand clips the eye (the strand now counts as eye), so `opening`
  turns from WARN to FAIL and asks for the box back: keep the box that passes
  and report the strand. When `opening` warns that an edge cuts a stroke it
  cannot tell from the eye, look: hair or a line, leave that edge; the eye's
  own lash wing, grow as the hint says.

- `iris`: the full coloured disc as an ellipse, INCLUDING the part hidden under
  the upper lash. Place it by eye on the disc first. `cy` is the disc's widest
  row; `rx` is half that row's width; `ry` runs from `cy` down to the disc's
  bottom edge, not to the lower lid line, which must stay outside the ellipse.
  Its centre must lie inside `box`. A disc drawn squarer than an ellipse gives
  its corners to the iris by itself (iris-coloured paint up to a quarter of the
  radius past the ellipse): do not enlarge the ellipse to catch them. `iris`'s
  hint (the disc's x span, how far down it reaches, which way to move) is a
  suggestion to verify, not an order: it can chase the lash, and the check can
  then pass on a worse cut. Off: an ellipse wider than the disc or up in the
  lash pulls white or lash into the iris; one off the disc can make an open eye
  read as drawn closed (`iris` and `eye` warn).

**Checking the eye layers.** The checks passing is not proof. View
`eye_<side>.png`, `iris_<side>.png`, `lash_<side>.png` and
`lash_lower_<side>.png` with `view_illustration_grid`, one call per PNG at the
same crop and zoom as the eye's view (they are canvas-sized, so the
coordinates match). The sclera should be the eye's whole shape, filled white
under the iris; the iris a full disc; the lash the upper lid's dark ink only;
the lower lash the lower lid's ink. A bad iris fit shows as a dark,
lash-coloured band across the top of the iris layer, or as iris-coloured paint
left in the white or the lower lash: move the ellipse back by eye, and revert a
change that makes the layers worse even if the number improves. Hair-shaped
pieces in any of them are a strand at the box's edge (above). A dark ring line
drawn inside the iris along its bottom can land in the lower lash, and no
landmark fixes it: it shows on the gaze close-up as a dark arc left where the
iris was; report it.

### `brows.L`, `brows.R` (optional, each side)

`{ "line": [[x, y], …], "halfWidth"?, "tailHalfWidth"? }`. `line` runs along
the brow's middle, 2 or more points, **tail first** (the outer end, toward the
face's edge). `halfWidth` (default 8) is the half-width of the band the brow is
cut from; `tailHalfWidth` (default 5) the same at the tail, narrowing to it
over the first third of the line. Set both from the brow's own thickness,
read at zoom: `halfWidth` half its thickest part plus 1 px, `tailHalfWidth`
half the tail's plus 1 px (the cut takes a 2 px soft rim past the ink by
itself). A thin brow of 3 to 4 px wants `halfWidth` 3 and `tailHalfWidth` 2:
the defaults' 17 px band is far too wide for it. A brow mostly hidden behind
the bangs is cut as the short pieces that show between the strands; raised,
they go under the strands and mostly vanish: a limit to report. A brow drawn
in the hair's own colour where it meets the bangs cannot be told from them:
put the line on what shows, read `brow` and `browBand` there as less reliable,
look at `brow_<side>.png`, and report it. Off: a line
off the brow leaves it on the face (`brow` warns when the band holds none,
`browBand` when some of its ink lies past the band, saying where and how far
to move the line or widen the band); a band too wide takes hair or lash, and
where a strand crosses the brow, refills the strand far from its own hair
(`fills.hair_front.strands`). A brow left out stays painted on the face and
never moves.

### `nose` (optional)

`{ "box": [x0, y0, x1, y1] }` round the drawn nose marks with a few px to spare.
Off: a box that clips the nose leaves paint on the face. Left out, the nose
stays painted on the face, `MEASURE: nose: missing …` follows, and the head
turn loses its strongest depth cue.

### `mouth`

`{ "box": [x0, y0, x1, y1], "cornerL": [x, y], "cornerR": [x, y] }`. `box`: the
whole drawn mouth with a few px to spare. `cornerL` / `cornerR`: the two ends
of the mouth line, `cornerL` the VIEWER's left (smaller x); both inside `box`.
Off: a box that clips the mouth leaves paint on the face; a box on bare skin
fails `mouth`; with a lip set, a corner off the line's end skews the mouth.

### `frontHair`

Trace whole bangs from their roots to their tips with a polygon of at least
three points. Follow the strands up toward the crown. Where they meet at a
parting, take the top edge above the junction so the roots and their streaks
move together on a nod. Leave the outer contour to the back hair where the
drawing allows it. Extending the roots need not widen the cut at the temples.

Every hair pixel inside the polygon goes to `hair_front`. The rest of the
head's hair goes to the back hair, except what a `sideHair` polygon takes.
Follow the parting and the strands' own edges. A cut across a continuous
strand opens as a seam on a turn. Check the root strokes on the turned,
looking-down poses in the sweep.

Hair hanging in front of an ear is a side lock (`sideHair`);
hair beside and behind the head is back hair (`customParts` says what that
means for long hair). A small clip or pin lying on the hair goes with the hair
round it (paint no flood claims takes its nearest label): keep it inside
`frontHair` if it sits on the bangs. It stretches with the hair on a turn: a big
hard one is worth a part of its own (`full-figure.md`, section 4). Off:
`frontHairWidth` warns and the turn is clamped (The checks say what it
compares): move a side edge in to the next strand's edge. Narrower than the
bangs leaves their edge in the back hair.

### `sideHair.L`, `sideHair.R` (optional, each side)

A polygon (3 or more points) round a side lock: a lock that hangs from under
the bangs in FRONT of the ear and the cheek's edge (a bob's front locks), and
that is **distinct along its whole length**, with its own edges on both sides
down to its tip or to where it joins the hair below the ear. `L` is the
character's left, on the viewer's right. Its hair is `hair_side_<side>`, drawn
over the face and under `hair_front`, and it rides the face on a turn; left in
the back hair, it stays behind as the face slides, and the ear behind it reads
as a detached island. Hair that is part of a continuous mass beside the face
(wavy hair whose locks merge into the hair below) is back hair: a polygon edge
drawn through a mass shows as a straight tear on a turn, with the ear in
pieces round it. When in doubt, leave it in the back hair and report the ear
as a known limit. Placing it, in this order of priority:

1. Follow the lock's own edges, never a ruler line through hair: close round
   it (every hair pixel inside rides the face), down to where it really ends
   or joins the hair below, never sliced at a convenient row.
2. Start it up inside `frontHair` so the two overlap (the front hair keeps
   what both claim): the lock's top row needs the front hair right above it,
   and its root is then carried up to 12 px under the bangs. If its top lies
   outside `frontHair`, add a small wedge to `frontHair` over it.
3. Keep it off the eye's outer corner at rest (the rig slides that corner
   under the lock on a turn). If only an edge through the lock would do that,
   rule 1 wins: leave the lock in the back hair.
4. Lower `shellLower` on that side to where the lock ends, so there is back
   hair behind its lower end.

Thin wisps over an ear are not a side lock. One lying wholly on the ear is
taken into the face and stays painted on the ear; one crossing the ear's edge
stays in the back hair, and the ear shows its gap on a turn: report it.
Under the lock, skin is filled only inside `skull` and where the lock crosses
the face's own paint (the ear on one side, the cheek on the other): the ear
joins the face there by itself, but still needs its own `skinSeeds` point.
Off: `sideHair.<side>` warns (The checks).

### `skull`

A polygon (3 or more points): the head's skin as if bald, WITHOUT the ears.
Follow the face's own edge inside the ears, then continue it up under the
hair to a rounded top. It is where hidden skin is filled in: under the bangs,
and under a side lock where the lock lies on the cheek. Never draw it out over
an ear: that lays skin under a lock where the picture has hair behind it, and
shows as a pale patch on a turn (the ear joins the face under a lock by
itself, `sideHair`). Off: too small shows hair through the forehead on a
turn; far past the head's outline makes the fill up far from any skin
(`fills.face.forehead`).

### `shellLower`

A line, left to right (x strictly ascending, 2 or more points): where the back
of the head's hair ends behind the face. Hair is filled in behind the face and
the bangs down to it. Around the ear lobes for tied-up hair; lower, behind the
neck, for hair that hangs down; on a side with a side lock, down to where the
lock ends. Off: too high shows a gap under the jaw on a
turn.

### `skinSeeds`

Points (1 or more) on the face's skin: each cheek, the forehead, and **each
ear** (an ear is cut off from the face by the hair in front of it, and the
face is a flood from these points that lines stop). Skin no seed reaches is
left out of the face and takes the nearest other label. Off: a seed on hair, a line or the backdrop fails
`seeds`; a missing ear seed leaves the ear out of the face (look at
`preview-labels.png`).

### `bodySeeds`

Points (1 or more) on the neck and the clothes. The body is a flood from them
over every solid paint that is not hair-coloured (by the samples) and not the
face: it **crosses drawn lines**, trims and thin stripes, so one seed takes a
uniform of many panels joined through such paint, and seams need no seed of
their own. It stops at hair-coloured paint (a dark jacket, and with
near-black hair, the lines inked in the same black) and at the face: put one
seed in each piece such paint walls off, and a `bodyOnly` polygon over a
garment that is itself hair-coloured. A thin hair-coloured stripe or outline
on the clothes is given back to the body by itself; a wider band (a dark tie,
a belt) is not: `bodyOnly`. A seed reads one pixel: put it on flat cloth or
skin, a few px from any line. Off: paint no seed reaches stays out of the
body and takes the nearest other label, so it moves with the head or the hair
(Step 5's table).

### `neckTopY`

Start the top of the hidden neck near the eye line (the mean of the two
irises' `cy`). The cut continues the neck’s side lines, curving them outward
behind the face and front hair. It takes the skin colour from under the jaw.
Keep the collar and the visible neck as drawn. Check the hidden part of
`body.png` for the chin's shade, a smooth join and a wide top. The chin
uncovers this paint on a nod. Check both raised diagonals tilted both ways
(Step 9's close-ups). Lower the value of `neckTopY` if the top edge shows.

### `customParts` (optional)

Anything tied off at one point that hangs from the head and would widen it:
twin tails, a ponytail, big ribbons, a long braid. **Left in the back hair
they make the rig measure the head far wider than it is (one pair of twin tails:
1.6 times), and the turn goes wrong.** Their entries, their place in the rig
call and their bake are in `custom-parts.md`. Long loose hair that hangs
from the whole head, behind the shoulders or in front of them, is not a
custom part: it is back hair, and `shellLower` sits lower, behind the neck.
Back hair is drawn behind the body, and the body has no paint under hair
lying over it: hair drawn over the shoulders or a collar slides under the
body's edge when it sways or the head turns, leaving pale streaks or empty
spots on the body. Step 10 fixes it; without its drawings, it is a known limit:
report it.

### `backgroundSeeds`, `paintSeeds`, `bodyOnly` (only when a check asks)

- `backgroundSeeds`: points in backdrop the figure encloses (a gap between the
  neck and a tail, a gap the hair closes in), which the border's flood cannot
  reach. Add the points the `pockets` hint names for `backgroundSeeds` when
  they are backdrop showing through; the cut accepts every one. The hint lists
  the likely gaps (under 200 px, beside clear backdrop, ringed by hair, showing
  the backdrop's own colour, clear of the face, not within the key's reach of a
  point you declared on paint), each at a point: they stay in the layers until
  seeded, so look at the layers on a dark ground and give the point of each
  that is backdrop; one that is paint (a highlight of the backdrop's colour)
  needs nothing. It also lists the other regions it left beside clear backdrop
  (too large, near the face, not ringed by hair or showing no backdrop of its
  own): one that is backdrop takes its listed point here. Seed only the points
  the hint tells you to seed. A region it lists as within the key's reach of a
  declared paint point (`paintSeeds`, a skin or body seed, a colour sample) has
  no point to seed: a seed there would reach that paint and can soften it, so
  it stays as cut and is listed for a look (a pocket of 200 px or more is held
  the same way). Regions
  narrower than a canvas pixel are named about a pixel with no point; nothing
  to seed. A region the hint calls pale paint near the backdrop's colour is
  paint and needs nothing.
- `paintSeeds`: points in backdrop-coloured paint inside the hair that is paint,
  not backdrop (a pale clip between two locks). Add one when `pockets` lists a
  pocket it keyed by itself that is really paint: its listed point, or any point
  on the backdrop-coloured paint inside it read off `view_illustration_grid` (a
  point lying anywhere in the picture region the key would flood stops that
  key). A point declared on paint (this, a skin or body seed, a colour sample)
  also holds back the regions within its reach: they are listed without a point
  to seed.
- `bodyOnly`: polygons (3 or more points each) where paint the samples call hair
  belongs to the body: a dark jacket under near-black hair, a hair-coloured bow
  on the chest. Add one when `seeds` says a body seed reads as hair, or when
  `preview-labels.png` shows clothes tinted as hair.

## The checks

In about the order they print (each eye's `opening`, `eye` and `iris` lines
print together, `L` first, then each brow's `brow` and `browBand`; a custom
part's fill follows the fill it belongs with; each `sideHair` check follows
`frontHairWidth`). Levels: a `fail`-level check that does not pass makes
the cut `CUT FAIL`; a `warn`-level one prints `WARN` and the cut still passes.
A limit of `none` means the check only reports.

- `stack` (fail; limit 0.003): the layers stacked in role order against the picture: the share of canvas px off by more than 24 levels outside the mouth's box (the box's own share is printed apart, as the mouth is replaced). Fix: find the paint no layer took (untinted on `preview-labels.png`) or a fill drawn over paint, and move the seed or outline that left it out.
- `seeds` (fail; limit 0): seeds and samples on the backdrop or on the wrong class, counted. Fix: the hint names each point: move it onto flat paint of its class, add a `samples.*.shadow` point on that tone, or a `bodyOnly` polygon.
- `opening.L`, `opening.R` (fail (box clips the eye); warn (box loose, or an edge cuts a stroke it cannot tell from the eye); limit 1 (margin); 0.2 (loose)): clipped: the eye's least margin inside its box, px; loose: the share of the box the eye covers. Fix: as the hint says, after a look; a strand at the box's edge: Landmark reference, `eyes`.
- `eye.L`, `eye.R` (warn; limit 0.06): the eye's share of white. Fix: under it the eye is cut either open (a tinted white: look at `eye_<side>.png`) or as drawn closed (for an open eye, `eyes.<side>.iris` is off the disc: move it).
- `iris.L`, `iris.R` (warn; limit 0.7): the iris ellipse against the disc found by its own colour: overlap (intersection over union) and centre offset. Fix: the hint's move is a suggestion: make it only if the eye layers then look right (Landmark reference, `eyes`).
- `brow.L`, `brow.R` (warn; limit 1): brow px found in the band. Fix: the line is off the brow: put it along the brow's middle, tail first.
- `browBand.L`, `browBand.R` (warn; limit 0.05): the share of the brow's ink left on the face past its band. Fix: as the hint says (move the line's points over the x span it names, widen the band, or extend an end); a hair outline or a crease along the brow can warn falsely: zoom first.
- `mouth` (fail; limit 1): px of drawn mouth in `mouth.box`. Fix: move the box onto the drawn mouth; a picture with no mouth drawn needs a lip set.
- `mouthLine` (warn (only with `keepDrawnLine`); limit 1): the drawn mouth's line: its fit's mean distance from the columns it was read off, px. Fix: paint besides the line (a mark, a shade) read as it: view the mouth at zoom 6, check `mouth.cornerL`/`cornerR` sit on the line's ends, tighten `mouth.box` round the line.
- `fills.face.features` (warn; limit none): the skin under the features, filled by construction.
- `fills.face.forehead` (warn; limit 0.25): the share of the skin under the bangs made up over 40 px from any skin. Fix: pull `skull` in to the head's outline; add a `skinSeeds` point on forehead skin between strands.
- `fills.face.sideHair` (warn; limit 0.25): the share of the skin under the side locks made up over 40 px from any skin. Fix: a `skinSeeds` point on the cheek and on the ear beside each lock; `skull` off the ears.
- `fills.hair_back.shell` (warn; limit none): the hair behind the face and the bangs, filled by construction.
- `fills.hair_back.sideHair` (warn; limit none): the back hair behind the side locks down to `shellLower`, filled by construction.
- `fills.custom.<id>.root` (warn; limit 0.25): the head's hair under the part's root made up far from any back hair. Fix: move that part's `line` or `polygon` to where the part leaves the head's hair.
- `fills.hair_back.underBody` (warn; limit 0.25): the back hair carried under the body's edge, made up far from any back hair. Fix: check on `preview-labels.png` that the hair above the shoulders is tinted as hair; add `samples.hair` points on its tones.
- `fills.custom.<id>.underBody` (warn; limit 0.25): the same for a custom part; not written for a part cut with `over: "body"`. Fix: make the part's cut take its hair down to the shoulder.
- `fills.body.neck` (warn; limit none): the shaded neck carried out and up to `neckTopY`, filled by construction.
- `fills.hair_front.strands` (warn; limit 0.25): the share of a strand refilled through a brow's band made up over 40 px from its own hair. Fix: narrow `brows.<side>.halfWidth` to the brow.
- `fills.hair_side_<side>.root` (warn; limit 0.25): the share of the lock's root, carried up under the bangs, made up over 40 px from the lock's own hair (a lock of strands thinner than about 5 px has none clear of its lines). Fix: it never shows at rest; check on `preview-labels.png` that the polygon holds the lock.
- `frontHairWidth` (warn; limit 1): `hair_front`'s whole width (its widest extent on any row) over the width of the face with its ears on the eye row (the irises' mean `cy`); side locks not counted. Fix: move a side edge of `frontHair` in to the next strand's edge; with no value, put `skinSeeds` on the cheeks.
- `sideHair.L`, `sideHair.R` (warn (one per polygon given); limit 0): the number of problems with the lock. Fix: a polygon holding no hair: move it onto the lock, or add `samples.hair` points on the lock's tones if the preview shows it not as hair; a top row with no front hair right above it (the root shows at rest): move the polygon's top up into `frontHair`, or bring `frontHair` down over it; the lock over its eye's outer corner at rest: move the polygon's inner edge outward and widen `frontHair` over the hair it leaves.
- `pockets` (warn; limit 0): the pockets it keyed as backdrop by itself, the backdrop-coloured regions the border's flood cannot reach, the likely gaps under 200 px (each at a point for `backgroundSeeds`), the other regions it left beside clear backdrop, the regions held by a declared paint point (no point to seed) and the regions too thin to seed, all counted; pale paint near the backdrop's colour is named, not counted. Fix: a region named for `backgroundSeeds`, a likely gap or a region listed as left, that is backdrop: its point there; a keyed point that is really paint: `paintSeeds`; pale paint: nothing.
- `rim.green`, `rim.pale` (warn (a transparent picture only); limit 0.2): the share of the silhouette's edge px greener, or paler, than the paint just inside them, with their median colour and the place they are thickest. Fix: Step 5.

With a `faceFeatures`, `faceFeatures.registration`, one `faceFeatures.<part>` per
part and `faceFeatures.stack` follow, all warn only: `face-features.md` describes
them.

**The last line.** `CUT pass` means no fail-level check failed; `CUT FAIL:
<ids>` lists the ones that did. `CUT pass` with `WARN` lines is normal. On most
pictures expect:

- `fills.face.forehead` under heavy bangs: the forehead is mostly hidden, so
  little skin is there to fill from. Check `skull` and the forehead seeds once;
  if it still warns, it is the picture.
- `pockets` whenever it keyed pockets between strands by itself, or listed a
  likely gap or another region left beside clear backdrop (it warns then, on
  most flat-backdrop pictures with hair): look at each listed point on a dark
  ground or on `preview-labels.png`, and act only when a keyed pocket is really
  paint (`paintSeeds`) or a gap or region listed with a point is really
  backdrop (`backgroundSeeds`); a held or a thin region is only looked at.
- `eye.L` / `eye.R` on a tinted or heavily shaded eye white, when the eye layer
  looks right.

Every other `WARN` deserves one look and, usually, the fix in the list.

**`MEASURE:` lines** are the layer-geometry checks a cut can act on, after the
checks. `MEASURE: all geometry checks passed` when there is nothing to say.
Otherwise:

- `nose: missing — …`, `hair_back: missing — …`, `body: missing — …`: that
  role was not written. Add the `nose` box (or accept a turn with no nose
  lead); a missing `hair_back` or `body` means the samples or seeds missed it.
- `lips: opening W px wide, H px tall at its centre under a L px line — …`
  (with a lip set): the opening the rig reads. Report it.
- With side locks, one line per problem, each naming the landmark to move:
  `hair_side_<side>: needs hair_front …`, a root showing past the bangs and
  the lock over its eye's outer corner (fix as for `sideHair.<side>`), and
  `… the lock leans inward about N px and leaves bare pixels …` (nothing is
  painted behind the lock there on a turn: lower `shellLower` under it).
- Anything else (a lip set the rig would refuse, a lash whose top row is off
  its sclera's, `the written layers could not be measured`) is a fault in the
  cut, not in your landmarks: report it verbatim and do not rig on it.

## Pitfalls

- **Judge every result at full size.** `preview-labels.png`, the stack and the
  renders shrunk to fit a screen hide a green fringe on the lips, a hair-tinted
  collar or a seam. Read them at full size, or as full-size crops of the place
  in question.
- **Compare with the picture by overlay, not by eye.** Scale the render so its
  chin and the face's centre land on the picture's, then overlay the two (half
  each, or flip between them) and read the differences off the overlay. Put
  three panels side by side at that one size: the picture, the render, the
  blend. A head too large, arms too low or hair off the picture show at once.
- **Count the hair pixels the render gets wrong.** For a number to hold a
  change to (a re-cut, `quantizeColors`), mask the hair-coloured pixels of a
  `rest` pose rendered with a `crop` 720 canvas px wide (a crop is drawn 720 px
  wide, so this one is 1:1 with the canvas) and of the picture scaled to the
  1100-px canvas over the same crop, leaving the eyes out. A pixel in one mask and not the other is a miss only when the other mask
  has no pixel within 2 px of it, so an edge one pixel off does not count.
  Report the misses as a share of the hair pixels, and the largest connected
  patch of them with its place: a patch is a defect to look at, scattered
  single pixels are not. No tool does this; it is a short script over the two
  images.
- **A brow drawn through the bangs** is fine: the strand over it is refilled
  and the brow passes under it. Keep the band no wider than the brow.
- **Never pad, stretch or repaint the picture** to get past a refusal: tell
  the user what the picture needs. (Cleaning a rim or a speck off a copy, Step
  6, is not that.)
- **A brow drawn past the face's paint shows over the side hair on a wide
  turn.** The rig clips a brow that lies on the face to the face
  (`@ikijs/mcp` 0.38.2 on), so the end of a brow drawn right out to the face's
  edge no longer shows there. A brow whose paint runs out past the face (over
  the hair at the temple) is left whole, so that the rest pose keeps it, and
  on a wide turn its end shows in the `turn-m30` / `turn-p30` close-ups as a
  patch at the temple. Report it to the user, and do not move the brow line
  for it (that only leaves the tail on the face).
- **Ghosts the rig leaves**, known limits to report, not chase: the chin's line
  can leave a ghost on the neck when the head nods up, and an ear's outline a
  dotted ghost on the back hair on a turn.
- **The face has no outline where hair hid it.** Where side strands covered
  the face's edge, the cut fills skin under them but has no line to draw, so on
  a big turn that edge shows soft. Report it; do not chase it.
- **A picture drawn with the mouth open** has no closed mouth: the drawn route
  rests open. Tell the user before cutting.
- **Never use art the user has no right to use.** A picture of someone else's
  character or someone else's drawing is theirs, not the user's: ask whose it
  is when unsure, and never send it to the image service without that answer.
