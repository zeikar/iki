# Iki Import Illustration — eyes drawn for the expressions

Step 11, after the user's yes: eyes an image model draws for `squeeze` (`> <`),
`laugh` (`^^`) and `surprised` (shocked, the iris small in a large white),
lifted off the redraw and rigged beside the normal eyes. "Step N", "The checks",
"Landmark reference" and "Pitfalls" without a file name are `SKILL.md`'s.

**The crop.** One `view_illustration_grid` call writes the face alone, with no
grid, labels or margins (`mkdir -p iki-char/eyes/gen` first):

```jsonc
// view_illustration_grid
{
  "imagePath": "iki-char/picture.png",
  "crop": { "x": 290, "y": 200, "w": 520, "h": 520 },
  "grid": false,
  "outputPath": "iki-char/eyes/crop.png",
}
```

Make it a **square** (the redraw must have the crop's aspect, and an image model
draws squares) of whole pixels, holding the whole face plate, both brows and
some hair around it: on twin's canvas, 520 px. The call clamps a crop to the
canvas and prints the one it used (`crop x,y WxH on the …`): that crop is what
`lift_eye_set` takes, not the one you asked for. Hand the file to the image
model as it is: resaved or resized, it is no longer what the lift compares the
redraw with.

**Draw.** One prompt per expression, `<EXPRESSION>` taken from the three below
and every other `<…>` filled in for this picture; keep the rest word for word,
as one line:

```text
Redraw this exact picture at EXACTLY the same framing, position, size and
square canvas as the reference, so it lines up with the original pixel for
pixel, changing ONLY the two eyes. <EXPRESSION> Keep EVERYTHING else exactly
unchanged: <KEEP>, the background and all colours.
```

`<EXPRESSION>`, for `squeeze`:

```text
Both eyes are squeezed tightly shut in the '(>_<)' expression: the
eye on the viewer's left becomes a '>' and the eye on the viewer's right a
'<', both pointing in toward the nose, as wide as the open eye was and
centred where the eye was. Draw each '>' and '<' the way this picture draws
its upper eyelash line: <LASH> stroke with soft clean edges, thickest at the
point where the two arms meet and tapering smoothly to fine points at the
outer ends, each arm gently curved, no round caps. No iris, no eye white, no
separate eyelashes, no tears, no extra lines. Where the open eyes were is now
plain smooth skin of exactly the face's <SKIN> colour, with no leftover
outline, shadow or lash of the old eye.
```

For `laugh`:

```text
Both eyes are shut in a happy smile, the '(^_^)' expression: each
eye becomes ONE upward arch, like a '^' with a rounded top, as wide as the
open eye was and centred where the eye was. Draw each arch the way this
picture draws its upper eyelash line: <LASH> stroke with soft clean edges,
thickest at the top of the arch and tapering smoothly to fine points at both
ends, no round caps. No iris, no eye white, no separate eyelashes, no tears,
no extra lines. Where the open eyes were is now plain smooth skin of exactly
the face's <SKIN> colour, with no leftover outline, shadow or lash of the old
eye.
```

For `surprised`:

```text
Both eyes are wide open in shock: each eye stays centred where it
was and as wide as it was, opened a little taller, with a large clean eye
white and the iris shrunk to a small round disc with a tiny pupil in the
middle of the white, in this picture's own <IRIS COLOUR> iris colour, no
large highlight. Draw the upper eyelash line the way this picture draws it,
<LASH COLOUR>, following the wider opening. No tears, no sweat drops, no
extra lines.
```

`<LASH>` is how the picture inks its upper lash line ("a hand-inked dark
brown-violet"), `<SKIN>` its skin ("pale pink"), `<LASH COLOUR>` and `<IRIS
COLOUR>` the colours alone. `<KEEP>` names everything else in the crop, one by
one ("the long lavender hair and bangs and the star hairclip, the faint
eyebrows, the nose, the closed gentle smile, the cheek blush, the ears, the neck
and collar"): an image model changes what it is not told to keep. A hair strand
or a lash tick at an eye's outer corner is easily lost: add a sentence for it
("Be careful at the outer corner of the eye on the viewer's right, beside the
ear: the small lilac hair strand and the thin dark lash tick there are part of
the picture and must stay exactly as drawn, pixel for pixel.").

Run the **iki-create-image** skill's `gen-images.sh` from the project root, with
the crop as `--ref`, two or three candidates per expression in one batch. List
only the expressions the user chose (all three shown here):

```bash
gen-images.sh --ref iki-char/eyes/crop.png iki-char/eyes/gen \
  "<squeeze prompt>::squeeze-1.png" "<squeeze prompt>::squeeze-2.png" \
  "<laugh prompt>::laugh-1.png" "<laugh prompt>::laugh-2.png" \
  "<surprised prompt>::surprised-1.png" "<surprised prompt>::surprised-2.png"
```

Pick each one by looking at it beside the crop (overlay or flip): the hair,
brows, nose and mouth have not moved; the new eyes sit where the old ones were
and are about as wide; a shut eye has no white, outline or lash of the old one
left, and its strokes are as heavy as the picture's lash line (a thin stroke
changes too little and is refused). A candidate that moved or redrew the face is
out.

**Lift.** One `lift_eye_set` call per picked redraw, `layersDir` the final cut
and every attempt in a new `outputDir` (`mkdir -p` it; the tool writes
`<outputDir>/eyes_<expression>/` and refuses one that exists):

```jsonc
// lift_eye_set
{
  "imagePath": "iki-char/picture.png",
  "layersDir": "iki-char/layers",
  "redrawPath": "iki-char/eyes/gen/squeeze-1.png",
  "crop": { "x": 290, "y": 200, "w": 520, "h": 520 }, // as the view returned it
  "expression": "squeeze",
  "outputDir": "iki-char/eyes/squeeze-a",
}
```

Read its report. A redraw that kept the framing prints `registration scale 1
shift (0, 0), correlation 0.98` to `0.99` and `changed outside the windows` a
few tenths of a percent (it warns over 1.3%); per side, `changed at the old eye`
was 17 to 21% of the window (the tool refuses under 5%: a thin-lined eye redrawn
as a thin stroke can fall there, or be refused as having drawn only skin, so ask
for heavier strokes) and `region on the window's edge` 0. A `WARN` refuses
nothing: look at the layers below for what it names, and redraw when they show
it: a high share `changed outside the windows` (the face was redrawn), a `region
on the window's edge` (the eye or its cover is cut off where the window ends:
the new eye is bigger than the old one's room), many `dropped` pixels (the
redraw moved more than the eyes) and a `cover edge step mean` over 4 (the cover
will show as a patch; its `max` reads 90 at a crease on a clean lift, so ignore
it). A refusal is a redraw too: one that cannot be registered, or an eye it
finds unchanged. Then look at the four layers (`view_illustration_grid` with a
layer as `imagePath`, the same `crop` and `"grid": false`; what is transparent
shows green): the eye layers hold the drawn eye and nothing else (no skin round
it, no hair or brow), the covers hold skin and nothing else (no eye, no crease,
no speck of lash). Redraw (a new batch, adding a sentence to the prompt that
names what went wrong, a new `outputDir`) at most twice per expression; an
expression that still does not lift clean is left out, and Step 12 says so.

**The rig's input.** `eyeSets` holds eyes an image model drew for an expression,
shown instead of the normal eyes while that expression plays. Each entry is `{
"expression", "eyes": { "L", "R" }, "covers": { "L", "R" } }`, every value a
path to a PNG the size of the layers holding that eye drawn alone on a
transparent ground, `L` and `R` the roles' sides (`eye_L`, `eye_R`).
`expression` is an expression the model has, each at most once; this step
draws `squeeze` (the `> <` face), `laugh` (the `^^` eyes) and `surprised`
(shocked eyes), and another expression needs @ikijs/mcp 0.53.0 (an older server
answers `INVALID: eyeSets[i].expression must be one of …`); `covers` is optional, both sides
or neither, the redraw's own skin over what the picture's face keeps around its
eyes. The rig gains the parameters `ParamEyeSetSqueeze`, `ParamEyeSetLaugh` and
`ParamEyeSetSurprised` for the sets given, which the expressions read, so a host
only plays the expression.

**Rig a candidate and look at it.** Rig again with Step 8's arguments as they
stand (the `customParts`, `bakes`, `closedMouth`, `detailLayers` and `drawnArms` of the final
rig included) plus `eyeSets`, the `entry` of every lift that passed (the JSON
after `EYESET` in its report, its paths as printed), and `"outputPath":
"iki-char/character-eyes.iki"`: a candidate of its own, so the
`iki-char/character.iki` you have checked is not replaced by a model nobody has
looked at. The rig prints one `EYESET <expression>:` line per set (its parameter
`ParamEyeSet<Expression>`, its parts, the eyes' boxes and how far the eye
lattice grew); a refusal (`INVALID: eyeSets[i]…`) names the entry. A new `FOLD`
line naming `eyes_<expression>_L`/`_R` is a finding to look at (Step 8). Then
render each set with its parameter at 1, at rest, at turn ±30 and nod ±30, in
the lift's crop (`mkdir -p iki-char/renders/eyes` first):

<!-- prettier-ignore -->
```jsonc
// render_poses
{
  "modelPath": "iki-char/character-eyes.iki",
  "outDir": "iki-char/renders/eyes",
  "poses": [
    { "name": "rest", "values": {}, "crop": { "x": 290, "y": 200, "w": 520, "h": 520 } },
    { "name": "squeeze-on", "values": { "ParamEyeSetSqueeze": 1 }, "crop": { "x": 290, "y": 200, "w": 520, "h": 520 } },
    { "name": "squeeze-turn-m30", "values": { "ParamEyeSetSqueeze": 1, "ParamAngleX": -30 }, "crop": { "x": 290, "y": 200, "w": 520, "h": 520 } },
    { "name": "squeeze-turn-p30", "values": { "ParamEyeSetSqueeze": 1, "ParamAngleX": 30 }, "crop": { "x": 290, "y": 200, "w": 520, "h": 520 } },
    { "name": "squeeze-nod-m30", "values": { "ParamEyeSetSqueeze": 1, "ParamAngleY": -30 }, "crop": { "x": 290, "y": 200, "w": 520, "h": 520 } },
    { "name": "squeeze-nod-p30", "values": { "ParamEyeSetSqueeze": 1, "ParamAngleY": 30 }, "crop": { "x": 290, "y": 200, "w": 520, "h": 520 } }
    // … the same five for each other set, with ParamEyeSetLaugh or ParamEyeSetSurprised
  ]
}
```

Look at each at full size for: **a leftover of the old eye** (a lash, a sliver
of white or an iris edge showing beside or under the new eye); **an eye cut off
along a straight edge**; **a rim or a pale or dark patch round the cover**,
where it meets the face (the eye rides the eye lattice and the cover the face
plate, which move apart on a turn and a nod, so a turn shows what rest hides);
**a stray piece beside the eye** (hair or a brow that came with it). `rest` is
unchanged from Step 9's. Only a candidate whose renders pass is the result Step 12
reports; a set that does not pass after its redraws is dropped from `eyeSets`
and the candidate rigged and looked at again without it, and with no set left
`iki-char/character.iki` stays the result. Fixes go into the redraws and the
rig's inputs; never edit the written `.iki`.

## What to add to the report (Step 12)

- That the model is `iki-char/character-eyes.iki`, naming the expressions it
  carries drawn eyes for; `character.iki` is then the same model without them.
- The eyes drawn for each expression, how many draws each took
  and its lift numbers (`changed at the old eye`, the `WARN` lines left), any
  expression left out and why.
- What the user should know of the drawn eyes: they do not blink
  or follow the gaze while shown, and only `squeeze`, `laugh` and `surprised`
  carry drawn eyes in this step.
