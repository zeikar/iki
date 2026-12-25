# Iki Import Illustration — the eyes and brows as layers

What Step 1c's yes adds to `SKILL.md`: the brows, eye whites, irises, upper and
lower lashes and lid creases drawn as layers from an enlarged crop of the face,
by the user's own hand in the Gemini web app or by one request to Google's Gemini
API, and used by the cut in place of the eyes and brows it cuts from the
landmarks. Every step of `SKILL.md` still runs.
"Step N", "The checks", "Landmark reference" and "Pitfalls" without a file name
are `SKILL.md`'s; `layers.md`'s layers are a different request and a different
file, and may be asked for as well.

The tool makes no request of its own: the layers come from here, and the cut
reads them. They are used **all together or not at all**: when a check on any of
them does not pass, the cut is the landmark cut's own eyes and brows and says
so, at no further charge. The nose and the mouth stay the landmarks'. The full
spec, every limit and the order the cut works in are in `@ikijs/mcp`'s README
(`cut_layers_from_illustration`, `faceFeatures`).

Both ways take the crop below. Then follow the one the user chose: "The web app,
by hand", or "The prompt" and "The attempt" for the API.

## The crop

One `view_illustration_grid` call writes the face alone, enlarged from the
picture's own pixels, with no grid (`mkdir -p iki-char/face` first):

```jsonc
// view_illustration_grid
{
  "imagePath": "iki-char/picture.png",
  "crop": { "x": 325, "y": 235, "w": 450, "h": 450 },
  "grid": false,
  "outputWidth": 1440,
  "outputPath": "iki-char/face/crop.png",
}
```

1440 px is the size the measured requests were sent at. Make the crop a
**square** of whole canvas px (the request asks for a square, and the layers
must come back at the crop's aspect) holding both brows to their outer ends,
both eyes with their lash wings and the whole face plate: twin's was 450 px of
its 1100 px canvas. Take it from the survey's head view with room to spare. The
call prints the crop it used (`crop x,y WxH on the …`, clamped to the canvas):
that crop is `faceFeatures.crop`, not the one you asked for.

The cut refuses a crop that does not hold both landmark eye boxes and every
point of each brow's line (`INVALID: faceFeatures.crop …`), and a crop that
misses one cannot be repaired by the cut: its answer is a request spent. So the
request waits for the eyes and brows: from Step 2's zoomed views read both eye
boxes and each brow's line (Step 3's `eyes` and `brows`, in the order it fills
them in), and check that the crop holds every one of them. Widen the crop if it
does not. Only then make the request or hand over the prompts; the rest of Steps 2
to 4 runs meanwhile.

## The web app, by hand

The user attaches the crop at https://gemini.google.com, pastes the prompts and
downloads the pictures. **They do this themselves: never drive the site with a
browser tool** (`layers.md`, "the web app, by hand", says why).

Tried on one picture (twin's, 2026-12-25): the upper lashes' prompt alone, then
the other five in one message, which came back as five pictures. All six had
real alpha, lay in place (five at 2048 px square, the brows at 1024 px, out of
the app's zip) and passed every check, and the rig blinked as cleanly as from
the API's layers.

Fill in the four marked words (listed under "The prompt") and save the six
prompts to `iki-char/face/web-prompts.txt`, a blank line between them:

```text
Extract only <LAYER> of this character as one layer for an animation rig.
Keep the exact canvas size, position and scale of the original picture. Do not re-center, enlarge, crop or restyle.
<COMPLETE>
Output a PNG with a real transparent background.
```

| part           | `<LAYER>`                  | `<COMPLETE>`                                                                                                                                                                                                                             |
| -------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lashes_upper` | the upper eyelashes        | For each eye, the dark upper lash line as one complete shape, from its inner end to the <WING> at the outer corner, with the lashes that flick up from it. No eyelid crease, no iris, no white of the eye, no eyebrow, no skin, no hair. |
| `whites`       | the whites of the two eyes | For each eye, the complete white with its soft grey shading, one solid almond shape with no hole, also painted where the iris and the lashes cover it. No iris, no lashes, no skin, no hair.                                             |
| `irises`       | the two irises             | For each eye, the complete <IRIS> iris with its pupil and highlights, one whole oval shape, including the top and the bottom that the eyelids hide. No white of the eye, no lashes, no skin, no hair.                                    |
| `lashes_lower` | the lower eyelashes        | For each eye, only the thin lower lash line and the small lower lashes. No upper lashes, no iris, no white of the eye, no skin, no hair.                                                                                                 |
| `creases`      | the eyelid creases         | For each eye, only the <CREASE> above the upper lashes. No lashes, no eyebrow, no eye, no skin, no hair.                                                                                                                                 |
| `brows`        | the two eyebrows           | Each <BROWS> eyebrow as one complete unbroken stroke from its inner end to its tapered outer end, including the stretches the bangs cover. No hair, no lashes, no eyelid crease, no eye, no skin.                                        |

Give the user the crop's path and the six prompts as one block to copy, and tell
them:

- a new chat, the crop attached, the whole block pasted as one message. When fewer
  than six pictures come back, paste the missing ones' prompts again;
- download each picture by itself, opened large. The app's download of them all
  was a zip with only one of the five in it, at half the size;
- leave the files where the browser puts them, under the names they have, and say
  when all six are there and in which folder, if it is not Downloads.

Then do the rest yourself. In that folder look only for pictures named
`Gemini_Generated_Image_*` that are newer than the hand-over (a `Gemini_*.zip`
of that age, unpacked into an empty folder of its own, when they took one: what
is in it is stamped in UTC and can look hours older), and copy them to
`iki-char/face/web/`, leaving the originals. The names and the order say nothing
of the part, and one may end in `.jpeg` and be a PNG: view each and name the
copy by what it shows (`lashes_upper.png`, …). The same drawing at two sizes:
take the larger; one found only in the zip is good enough to cut with. Two
drawings of one part: ask which to take, or take the later and say so.

Check them as "The attempt" lists for layers 1 to 6, real transparency included.
One that came back wrong is asked for again by its own prompt, in a new chat with
the crop attached; three rounds at most, then the cut without `faceFeatures`. The
app's mark, a small star at the bottom right, is cleared by the cut and named on a
`FACEFEATURES mark cleared:` line (`@ikijs/mcp` 0.61.0): do not edit it out
yourself. In "The cut" below the paths are then `iki-char/face/web/<part>.png`.

## The prompt

For the API request.

Save it to `iki-char/face/prompt.txt`, as one piece of text. The wording is what
two requests answered well (a brown-eyed and a teal-eyed character); keep it word
for word and fill in only the four marked words for this picture:

```text
Decompose this close-up of a character's face into exactly 7 full-canvas layers for an animation rig, in this order from bottom to top. Every layer keeps the original position, scale and framing to the pixel: do not re-center, enlarge, shrink, crop, straighten or restyle anything[ (the head is tilted a little, keep it tilted)], and keep the original line art and colours exactly where a part is visible. Layers 1 to 6 are on a fully transparent background with clean, smooth edges, and no layer may carry a piece of another one: no skin, no hair and no shadow in any of them. The rig moves the irises inside the eyes and closes the eyelids, so every part must be painted complete underneath the parts above it.

Layer 0 - everything else: the whole picture with the eyebrows, the eyes, the eyelashes, the eyelid creases and the mouth removed, clean smooth skin and hair in their place. Keep the cheek blush and the nose.
Layer 1 - eyebrows: the two <BROWS> eyebrows, each ONE complete unbroken stroke from its inner end to its tapered outer end, including the stretches the bangs cover in the picture. Nothing else.
Layer 2 - eye whites: for each eye the complete white of the eye with its soft grey shading, one solid almond shape with no hole, also where the iris covers it, its edge lying under the lash lines. No iris, no lashes.
Layer 3 - irises: for each eye the complete <IRIS> iris with its pupil and highlights, one whole oval shape, including the top and the bottom that the eyelids hide. No eye white, no lashes.
Layer 4 - lower lashes: for each eye the thin lower lash line and the small lower lashes. Nothing else.
Layer 5 - upper lashes: for each eye the dark upper lash line as one complete shape, from its inner end to the <WING> at the outer corner, with the lashes that flick up from it. Nothing else: no eyelid crease.
Layer 6 - eyelid creases: for each eye the <CREASE> above the upper lashes. Nothing else.
```

- `<BROWS>`: the brows' thickness and colour ("thin brown", "thin dark green").
- `<IRIS>`: the iris's colours ("amber and brown", "teal and green").
- `<WING>`: the upper lash's outer wing ("pointed reddish-brown wing", "pointed
  dark wing").
- `<CREASE>`: the lid crease's line ("thin reddish crease line", "thin crease
  line").
- The bracketed sentence about the tilt stays only for a head that is tilted in
  the picture; leave it out, brackets and all, otherwise.

Layer 0 is for the model to hold the rest of the face still; it is not passed to
the cut (the six register without it).

## The attempt

Also for the API request, down to the check. Each attempt takes a NEW, EMPTY
directory made first; the script refuses a used one. Run the
**iki-create-image** skill's `decompose-layers.mjs` from the project root, once
the crop holds the eyes and brows (above), as a background Bash job with a
timeout of 600 s or more, and carry on with the rest of Steps 2 to 4 while it
runs. The crop is square, so `--aspect 1:1`:

```bash
mkdir -p iki-char/face/a
node <plugin>/skills/iki-create-image/decompose-layers.mjs iki-char/face/crop.png \
  iki-char/face/a iki-char/face/prompt.txt --aspect 1:1
```

The key is read from the environment and never printed or put on a command line
(the **iki-create-image** skill's "The layer decomposition"). A face request is
one request: when it comes back faulty, a further one is made only on the user's
word, naming the fault and the cost again, into its own new directory (`b`,
`c`), two more at most. It is counted apart from `layers.md`'s requests, and
a `refused` or `unknown` attempt counts here as it does there.

**Check the attempt** before the cut is given it. Only an outcome of `returned`
goes on, with seven `layer_*.png`. View each of layers 1 to 6 beside
`iki-char/face/crop.png` and look for the part it was asked for, where the
picture has it:

- layer 1: each brow one unbroken stroke;
- layer 2: each white one solid shape, with no iris in it;
- layer 3: each iris whole up under the upper lash; a bottom that ends flat along
  the lower lid, as the picture shows it, is fine;
- layer 4: each lower lid line, and the lower lashes there are;
- layer 5: the upper lashes with their wings, no crease and no lid line;
- layer 6: each crease a thin line above the upper lash;
- in all six, real transparency round the paint and no stray mark.

A layer that shows another part is a faulty attempt: do not pass it with its
parts renamed to hide it. A faulty attempt's files and record stay and it is
reported (Step 12).

## The lash corner

Give `lashCorner` when the picture draws an upper lash with a wing whose lower
outer corner hangs below the lid's outer end, as twin's and mint's do. Left in the
upper lash that corner rides the lid down when the eye shuts, and on a shut
eye the wing folds. With a box per side the upper-lash paint inside it is written
in `lash_lower_<side>` instead, which follows the lower lid's fold, not the
upper lash's. A picture with no such wing
takes no `lashCorner`.

A box is read off the eye's zoomed grid view of the picture (Step 2's eye view,
canvas px, `[x0, y0, x1, y1]`, `L` on the viewer's right) and lies inside the crop:

- its top is the row where the wing leaves the lash's lower edge at the lid's
  outer end;
- its inner edge lies toward the face's middle past the wing's innermost paint,
  not at the lid end's column: the wing's tail can run back under the eye
  (twin's to x 715 and 387, the boxes' edges at 700 and 400), and a box that
  cuts it leaves a loose sliver in the upper lash;
- it reaches outward and down past the wing's last paint. Only upper-lash paint
  inside the box moves, so room to spare there costs nothing.

Twin's boxes, as a reading of the shape: `L` `[700, 420, 770, 480]`, `R`
`[330, 420, 400, 480]` (the corpus entry `twin-features` keeps them); the wing
left the lash at rows 413 to 416, and a top a few rows under that looked the same.

After the cut and the rig, look at: the `FACEFEATURES lash corner` line (pixels
moved to the lower lash and pixels left, per side, or that the box was not
applied because it would leave no upper lash); `lash_<side>.png` and
`lash_lower_<side>.png` at zoom; the renders of the eyes shut, half shut and
laughing (below), where the wing's tail should neither ride the lid nor hang
toward the cheek; and a seam at the box's top edge at rest and half shut. On
twin, six boxes were compared: a top between 416 and 420 looked the same, a top
10 px lower left a short tail of the wing in the upper lash. The fold report's
`lash_smile_<side>` line read from `collapse` 0.025 to `ok` 0.15 across those
boxes and `collapse` 0.08 with none, at the stress pose, in no order by the box's row: it
is a reading to report, not a number to tune the box by. Judge a box by the
renders. A box that does not plainly help is dropped.

## The cut

Add `faceFeatures` to Step 5's call, beside `decomposition` if there is one (it
works with or without), and keep it on every re-cut of Step 6. Layers 1 to 6 by
part, layer 0 left out:

```jsonc
  "faceFeatures": {
    "crop": { "x": 325, "y": 235, "w": 450, "h": 450 }, // as the view returned it
    "layers": [
      { "path": "iki-char/face/a/layer_1.png", "part": "brows" },
      { "path": "iki-char/face/a/layer_2.png", "part": "whites" },
      { "path": "iki-char/face/a/layer_3.png", "part": "irises" },
      { "path": "iki-char/face/a/layer_4.png", "part": "lashes_lower" },
      { "path": "iki-char/face/a/layer_5.png", "part": "lashes_upper" },
      { "path": "iki-char/face/a/layer_6.png", "part": "creases" },
    ],
    // only when the picture's wing hangs below the lid's end (above); canvas px
    "lashCorner": { "L": [700, 420, 770, 480], "R": [330, 420, 400, 480] },
  },
```

`INVALID: faceFeatures.<path> …` names the field and writes nothing: fix what it
names, or drop the key and cut without it. After `CUT pass` or `CUT FAIL` with
no `FACEFEATURES` line at all, the server is older than 0.51.0 and dropped the
key: say so, and treat the cut as the landmark cut it is.

**What the text result adds**, before the last line and after any
`DECOMPOSITION` lines:

- `FACEFEATURES registration scale <s> shift (<dx>, <dy>), correlation <z>`
  (where the six layers were laid on the picture), or `registration: none found`;
- one of `FACEFEATURES used`, `FACEFEATURES used on the caller's word, although:
<check> (<rule>), …` or `FACEFEATURES not used, the landmark cut's eyes and
brows stand: <checks>` (with `; accept cannot overturn <checks>` when `accept`
  named one it cannot);
- `FACEFEATURES accept not needed: <parts>` for a named part whose check passed;
- when used, `FACEFEATURES white shift L (<r>, <g>, <b>) R (…)` (the tone the
  whites took from the picture, `none` for a side with nothing to sample) and,
  with `lashCorner`, `FACEFEATURES lash corner …` (above);
- `FACEFEATURES mark cleared: <parts>` when the Gemini web app's star was taken
  off any layer.

**The checks**, all warn level (none changes `CUT pass`; together they decide
whether the layers are used):

| id                          | measures                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `faceFeatures.registration` | the six layers' luma correlation with the picture where they were laid; also not passing when the search ended on its edge                                                               |
| `faceFeatures.whites`       | the share of the white's paint outside the landmark cut's eye; the iris left drawn in the white; the landmark cut's visible white the opaque whites (alpha 128 and over) and lashes miss |
| `faceFeatures.irises`       | the share outside the eye; the iris's centre off the landmark iris's; paint outside the white (its alpha 128 and over); a layer with no paint at alpha 128 and over                      |
| `faceFeatures.lashes_lower` | the share outside the eye or well inside its edge; a layer with no paint at alpha 128 and over                                                                                           |
| `faceFeatures.lashes_upper` | the share away from the landmark cut's lash; the lash the layer misses (at alpha 128 and over); the lid line drawn into it as well as the lower layer                                    |
| `faceFeatures.creases`      | the share on or under the upper lash's top edge or far from the landmark cut's lash                                                                                                      |
| `faceFeatures.brows`        | the share off the landmark brow line; the landmark cut's brow the layer misses (at alpha 128 and over)                                                                                   |
| `faceFeatures.stack`        | the share of the pixels under the layers where the layers stacked over the filled skin differ from the picture; recorded with no limit, so it never warns                                |

A part's check also does not pass for a side with no paint, paint on the
column between the eyes, or a mark standing clear of its part as a piece of its
own, however few its pixels. The numbers, with each rule, are in the tool's README.

**On `FACEFEATURES not used`** there is nothing to fix by landmarks: the cut
already stands on its own eyes and brows, and the import goes on with them. View
the layer the check names beside the crop sent and tell the user which part was
off (and say so in Step 12). For a piece standing out of place the check's hint
gives its pixel count, its box on the canvas (to find the place on the picture
or on a written layer) and an approximate locator in the layer file's own pixels
(to find it in `layer_*.png`): where to look, not the paint's exact edge. Neither
is worked out from the other by hand.

Readings seen on two pictures through the API (2026-12-17), in place, not limits
(twin's from the web app were close, with a correlation of 0.988): registration
at scale 1 and shift (0, 0), correlation 0.961 and 0.964; the six checks all
passing, `creases` 0.093 and 0.118 (limit 0.3), `whites` 0 and 0 (0.05),
`irises` 0 and 0 (0.05), `lashes_lower` 0 and 0 (0.1), `lashes_upper` 0.008 and
0 (0.03), `brows` 0.091 and 0.065 (0.2). A layer changed on purpose kept the
set back in every case tried (a part 10 or 20 px off, the lid line drawn into
the upper-lash layer, the iris left in the white, a stray patch on the cheek)
except a crease laid 10 px higher, which still passed.

## `accept`

The limits come from two pictures, so a layer that is right may read over one.
`accept` is your word, by part name, that a part is right although its check
read over a limit: `"accept": ["brows"]`, inside `faceFeatures`. The check still
reads `WARN` with its value; the cut uses the set and names what it used on your
word. Put a part in it only after its layer has been viewed beside the crop sent
and found to be that part, whole and where the picture has it. Never to get
past a check unread, never for a part you have not looked at. It cannot
overturn `faceFeatures.registration` or a side with no paint, and the text says
when it could not.

Then cut again (one of Step 6's rounds, as a `keyedFrom` re-cut is), rig, render,
and look at the eyes at rest, shut and half shut and at the brows raised
(below). If the part looks wrong there, take it out of `accept` again and go on
with the landmark cut's. A further request is the other way: only on the user's
word (above), into a new directory, counted.

## A script of your own

Step 6's text on a script of your own applies as written. The one thing particular
here: for a stray mark or a speck in an answer's layer (the check names one
standing clear of its part as a piece; its hint's approximate locator in the
layer file's own pixels says where to look, never the canvas box, and the script
reads the mark's own paint in the file there rather than clearing the locator's
rectangle), the script works on a copy of that layer's file, and the copy is
passed as that part's `path`. The request's files stay as returned, the copy keeps
the pixel size and real transparency. The cut's checks then read the copy, so
it needs no second run after a re-cut.

The upper lash can come back in another colour than the picture's (near black for
a brown lash, once): on such a copy, give each lash pixel the picture's own colour
at that place (the crop, scaled to the layer's size and moved by the
registration's shift), and the nearest such colour where the picture shows none.

## The renders (Step 9) and the rig

The layers are rigged as any cut's: pass `crease_<side>`, `eye_<side>`,
`iris_<side>`, `lash_<side>`, `lash_lower_<side>` and `brow_<side>` as the cut listed
them (`SKILL.md`'s Step 8). No `crease_<side>` is listed when none was drawn on that
side, or on a server older than 0.60.0, which painted the creases on the face.
Step 11's expression eyes are lifted from these layers as from any cut.

Render a crop round the eyes (the `faceFeatures.crop` serves) at rest, shut, half
shut, laughing and with the brows raised:

<!-- prettier-ignore -->
```jsonc
// render_poses
{
  "modelPath": "iki-char/character.iki",
  "outDir": "iki-char/renders/face",
  "poses": [
    { "name": "rest", "values": {}, "crop": { "x": 325, "y": 235, "w": 450, "h": 450 } },
    { "name": "half-shut", "values": { "ParamEyeLOpen": 0.5, "ParamEyeROpen": 0.5 }, "crop": { "x": 325, "y": 235, "w": 450, "h": 450 } },
    { "name": "eyes-shut", "values": { "ParamEyeLOpen": 0, "ParamEyeROpen": 0 }, "crop": { "x": 325, "y": 235, "w": 450, "h": 450 } },
    { "name": "laugh-shut", "values": { "ParamEyeLOpen": 0, "ParamEyeROpen": 0, "ParamEyeLSmile": 1, "ParamEyeRSmile": 1 }, "crop": { "x": 325, "y": 235, "w": 450, "h": 450 } },
    { "name": "brows-up", "values": { "ParamBrowLY": 1, "ParamBrowRY": 1 }, "crop": { "x": 325, "y": 235, "w": 450, "h": 450 } }
  ]
}
```

(`mkdir -p iki-char/renders/face` first.) Seen on two pictures, against the landmark
cut alone: no dotted crease remnants and no lash flecks on the skin with the eyes
shut or half shut; the crease one thin lid line at rest that comes down with the
upper lash and lies along it, paler, on a shut eye (from 0.60.0; a crease painted
on the face stays where it is); the brows whole under
the bangs; no doubled nose highlight; no seam where the filled skin meets the
face. Look for each, and report what shows. The fold report's `lash_smile_<side>`
line is a finding to report, as `FOLD` lines are.

## Pitfalls

- **The set is used whole or not at all.** A cut that says `not used` is the
  landmark cut's eyes and brows; nothing here is half applied.
- **What it draws is the model's, not the picture's pixels.** The eyes and brows
  are a drawing of them; the skin under them is the cut's own fill, never a
  generated face.
- **`accept` is not a way past a check.** See above.
- **The crop goes to Google**, either way. Step 1c says so before the request;
  make none the user has not agreed to.
- **A request that comes back faulty is not repeated on your own.** Ask, count it.

## What to add to the report (Step 12)

- The way: the Gemini web app by the user's hand, with the layers asked for
  again; or Google's Gemini API and every attempt made, each with its outcome
  (`returned`, `refused`, `unknown`, `incomplete`) and which the cut took.
- Whether the layers were used or the cut fell back, and the check that decided
  it.
- Each part used on `accept`, and what you saw that justified it.
- The `lashCorner` boxes and what the renders showed.
- What was generated: the eyes and brows are the model's drawing, not the
  picture's pixels.
