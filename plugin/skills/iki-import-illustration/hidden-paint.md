# Iki Import Illustration — what the picture hides

Step 10 found something a tilt, a turn or a swing uncovers. It is
fixed by landmarks and a re-cut, or with an image model's drawing of the hidden
hair or clothes, merged into the layers only where a layer above covers them at
rest, so the visible layers stay in place. What breaks, what to draw and which parts to
cut are yours to judge on each picture; nothing here is automatic.

After a cut with Step 1b's layers (`layers.md`) the model already drew most of
what this step draws, so skip this unless a defect in Step 10's table still shows.
A drawing merged here with `merge_generated_layer` is recorded and replayed
after every later cut exactly as below ("Record and replay"),
`iki-char/merges.json` included. Its `bodyOnly` band is the landmark cut's (†,
Step 5): on a decomposed cut it moves nothing, so cut again without
`decomposition` to use it. So is "Hair over the body": the request covers custom
parts behind the body only, so when you choose that fix after a decomposed cut,
cut again without `decomposition` (and say why in Step 12).

"Step N", "The checks", "Landmark reference" and "Pitfalls" without a file name
are `SKILL.md`'s.

**Fixes**, each one your choice, made in this order (landmarks first, so the
merges are made on the final cut):

- **The sliver** → a `bodyOnly` polygon: a thin band along the shoulder's
  outline, from the hair's side of its dark line to 3 or 4 px inside the
  clothes, its points every 10 to 20 px along the outline, read off zoom 5
  views of `preview-labels.png` (the outline shows tinted as the tail). Check
  the band on a landmarks view (Step 4), re-cut, and look at
  `preview-labels.png` again: the whole outline tinted body, and no hair in
  the band.
- **Hair over the body** → a `customParts` entry per stretch of hair lying on
  the clothes (each shoulder's hair, as its own part), a `polygon` round the
  hair from where it leaves the shoulder's outline down to its tips, with
  `"over": "body"` and its `tie` on the hair at the part's top, where it joins
  the back hair (`custom-parts.md`). Re-cut. The cut's result
  gives each such part `after: "body"`; rig it with
  `"anchor": "hair_back"`, its `tie` and `"after": "body"`, baked as its
  "A part cut with `over: "body"`" says. The body has a hole under each such
  part until the BODY drawing is merged there (the table below): make
  this change only with that drawing, or the clothes show a hole when the hair
  sways off them.
- **Hidden hair or hidden clothes** → the drawings, below.

**Ask first.** The drawings send the user's picture to the image service: two
images, and it may cost money. Unless the user already answered for these
specific drawings, ask in plain words, naming what you saw, for example: "When the head
tilts, a gap shows in the hair behind the shoulders, because your picture never
shows that hair. I can have an image model draw the hidden hair and clothes to
match your picture: that sends your picture to the image service, two images,
and may cost money. Only hidden areas change. Or I leave it
and report it as a known limit. Which do you prefer?" If they decline or do not
answer, draw nothing: the `bodyOnly` fix needs no drawing, and where long hair
comes off the shoulder's line as it swings, `rigPlan.hair.sway` 0.3 keeps its
cut end under the body down to about half its length, and 0.15 all the way.

**Draw.** Two prompts, filled in for this picture: HAIR draws the hair behind
the face alone, BODY the body and clothes alone. Replace each `<…>` and keep the
rest word for word, as one line. HAIR:

```text
Redraw this exact picture with ONLY the character's <HAIR> left, at EXACTLY
the same framing, position, size and canvas as the reference, so it lines up
with the original pixel for pixel. Keep every outer edge, strand and curl of
the hair where the reference has it, the same <STYLE> and the same
<HAIR COLOURS>. Where the face, ears, neck and <CLOTHES> hid the hair,
continue it naturally: <CONTINUES>. <NO HAIR> REMOVE completely: the face,
ears, skin, neck, body, <CLOTHES AND ACCESSORIES>, the front
bangs<HAIR TO DROP>. Background: one flat solid <KEY> everywhere else, no
shadow, no gradient.
```

BODY:

```text
Redraw this exact picture with ONLY the character's body and clothes left and
NO hair at all, at EXACTLY the same framing, position, size and canvas as the
reference, so it lines up with the original pixel for pixel: the neck,
<GARMENTS>, in the same <STYLE>. Where the <HAIR OVER THE BODY> covered the
shoulders, <WHAT CONTINUES> continue cleanly and naturally out to the edges of
the shoulders and arms. REMOVE completely: the head, face and ALL hair — no
strands, no tails, no locks anywhere over or beside the body; the neck simply
ends flat under where the chin was. Background: one flat solid <KEY>
everywhere else, no shadow, no gradient.
```

- `<HAIR>`: the hair behind the face, as the picture has it: "long back hair
  — the whole lavender hair mass as it hangs behind her head, neck and
  shoulders"; "hair that grows behind her face — the back of her head and her
  two long pink twin tails".
- `<STYLE>`, `<HAIR COLOURS>`: the picture's own ("soft pastel cel-shaded
  style", "the same lavender-to-light-blue gradient towards the curly tips").
- `<CLOTHES>`: the garments that cover hair, named ("the sailor-uniform
  shoulders").
- `<CONTINUES>`: how the hidden hair goes on: "the darker inner side of the
  back hair behind the head and neck, and the long hair carrying on down
  behind and over both shoulders, one continuous mass"; for tails, "the back of
  the head as one rounded hair mass behind the face, and each tail carrying on
  behind the shoulder, its inner edge continuing down smoothly where the
  collar and sleeve covered it, as one continuous tail on each side".
- `<NO HAIR>`: where no hair hangs, say so, or the model fills it: "There is
  NO hair between the two tails below the head: behind the neck and between
  the tails stays background." Leave it out when there is no such place.
- `<CLOTHES AND ACCESSORIES>`: everything on the figure that is not the back
  hair, named ("the blouse, cardigan and ribbon"): an image model keeps what
  it is not told to drop. `<HAIR TO DROP>`: the other hair, each with a
  leading comma (", the two thin side locks beside the ears", ", the star hair
  clip", ", the two red hair ribbons (keep the hair under the ribbons)"), or
  nothing.
- `<GARMENTS>`: every garment with its colours ("the white sailor-uniform
  blouse, the navy sailor collar with its white stripes and the red neck
  ribbon"). `<HAIR OVER THE BODY>`: the hair that lay over them ("pink twin
  tails"). `<WHAT CONTINUES>`: what goes on under it ("the collar's corners,
  the shoulder line and the sleeves").
- `<KEY>`: `pure green #00FF00`, or `pure magenta #FF00FF` when the hair (for
  HAIR) or the outfit (for BODY) is green. That drawing's merges then take
  `"key": "green"` or `"key": "magenta"`.

**A third drawing, SIDES, for a fuller head turn.** `rigPlan: { "turn": {
"angle": 28 } }` (the **iki-character** skill's `rig-options.md`, its field table; `@ikijs/mcp` 0.54.0)
turns the head as a rotation: the far cheek narrows and the hair of the near side
comes into view. Offer it when the user wants the head to turn further than the
default rig does; a character the **iki-character** skill drew has it asked for
already. A picture never shows that hair, so the cut fills it dark and it
smears beside the temple: use the field only with this drawing merged, or with
`layers.md`'s back hair lit in to the middle, which needs no SIDES. It is one
more image, so name it in the question above:

```text
Redraw ONLY the character's hair from the reference, at EXACTLY the same
framing, position and size, in the same <STYLE> and <HAIR COLOURS>, with these
removed: the bangs<HAIR TO DROP>, face, ears, neck, <CLOTHES AND ACCESSORIES>.
What stays is the hair of the head itself, as if the bangs had been combed
away: from the crown the strands sweep down over BOTH SIDES of the skull,
covering the temples, as fully painted, lit hair, painted continuously from the
silhouette INWARD until close to the vertical middle of the head; only a narrow
gap in the middle shows the darker inside. NO bangs, NO face, NO skin, NO
hollow helmet edge, NO accessory. Background: one flat solid <KEY> everywhere
else, no shadow, no gradient.
```

Its `<HAIR TO DROP>` names the side locks and every tail cut as a custom part
(", the two thin side locks beside the ears, the two long twin tails"): a tail
left in is painted a second time into the back hair under the part. After its
merge, render the ±30 turn beside the one before: lit strands where the smear
was, and no step where the drawing meets the picture's own paint.

Then run the **iki-create-image** skill's `gen-images.sh` from the project root,
with the picture as `--ref`, one image of each, into `iki-char/gen/` (`mkdir -p
iki-char/gen` first). The outputs are named relative to that work dir
(`hair.png`, not `iki-char/gen/hair.png`, which is refused before any job):

```bash
gen-images.sh --ref iki-char/picture.png iki-char/gen \
  "<HAIR prompt>::hair.png" "<BODY prompt>::body.png"
```

(SIDES as `"<SIDES prompt>::sides.png"`; leave out a drawing you do not need.)
Look at each before merging: the picture's framing (overlay each on the
picture), the backdrop one flat colour round the top and the sides, no face,
bangs or clothes in a hair drawing and no hair in the body drawing. A redraw
is billed again: ask before it.

**Merge.** One `merge_generated_layer` call per target, each writing over the
target's own file. Pass Step 8's `layers` and `customParts` as they are (only a
part's `id`, `path`, `after` and `occlusion.by` are read, and a part with an
`occlusion` covers nothing where its `by` roles have paint; leave `customParts`
out with none):

<!-- prettier-ignore -->
```jsonc
// merge_generated_layer: the back hair of a picture with tails cut as custom parts
{
  "layers": [
    { "path": "iki-char/layers/hair_back.png" },
    // … every role layer, as Step 8 passes them
  ],
  "customParts": [
    { "id": "tail_R", "path": "iki-char/layers/custom/tail_R.png", "after": "hair_back" },
    { "id": "tail_L", "path": "iki-char/layers/custom/tail_L.png", "after": "hair_back" },
  ],
  "target": "hair_back",
  "generatedPath": "iki-char/gen/hair.png",
  "key": "green",
  "fitTo": ["hair_back", "hair_front", "tail_R", "tail_L"],
  "mode": "fill",
  "colour": "local",
  "outputPath": "iki-char/layers/hair_back.png"
}
```

| target                                                                         | drawing | `mode`                                                                                                                                                                                          | `colour` | `fitTo`                                                           | `region`                                                                                                                                                                           |
| ------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a tail cut as a custom part under the body (`iki-char/layers/custom/<id>.png`) | HAIR    | `replace`                                                                                                                                                                                       | `local`  | `hair_back`, `hair_front` and every custom part the drawing shows | that tail's side of the canvas from about the chin's row down: it keeps the other tail out, and keeps off the knot and the ribbon the drawing drops                                |
| `hair_back`                                                                    | HAIR    | `over`; `fill` when the drawing also shows tails cut as custom parts under the body (`over` would paint a second copy of each tail into the back hair under the part, left behind as it swings) | `local`  | as above                                                          | none                                                                                                                                                                               |
| `hair_back` for a projected turn, after HAIR's merge if there is one           | SIDES   | `over`                                                                                                                                                                                          | `local`  | `hair_back`, `hair_front` and the side locks                      | none                                                                                                                                                                               |
| `body` under side locks, the face or hair drawn after it (no hole)             | BODY    | `fill`                                                                                                                                                                                          | `local`  | leave out (`[target]`)                                            | the shoulders and below: from under the chin down, the neck's column left out down to the collar (the cut carries the neck up behind the chin; the drawing's neck ends flat there) |
| `body` with holes under hair cut with `over: "body"`                           | BODY    | `over` (`fill` only repaints paint the body has: it cannot fill a hole)                                                                                                                         | `global` | leave out                                                         | as above; the parts cut with `over` must be in `customParts`, with `"after": "body"`, or they cover nothing                                                                        |

Merge the hair targets first (the tails, then `hair_back`), then the body. The
first call of each drawing searches its registration; every later target of the
same drawing passes the first's as `registration` (`{ scale, dx, dy }`, from the
result's `registration` or the text's `MERGE <target>: registration scale <s>
shift (<dx>, <dy>), …` line), so they land in one place. Each call prints that
line and `MERGE <target>: mode <mode>, covered <n> px, painted <n> px, cleared
<n> px, …`. From `@ikijs/mcp` 0.40.1 a searched registration's line ends
`matched on paint (correlation <z>)`, the drawing laid where its shading agrees
with the picture's, or `matched on outline`, where the picture shows too little
of that paint or it is flat; 0.40.0 matches outlines only and prints neither.
`painted 0` means nothing changed: check `region` and `mode`. A `WARN
registration: …` line means the drawing is framed differently from the picture:
redraw it (ask first) rather than merge it. A refusal (`INVALID: <field> …`)
writes nothing; fix that field.

A HAIR merge into `hair_back` found necessary after SIDES is already in would
paint its darker inside over the lit sides: put it before the SIDES entry in
`iki-char/merges.json`, cut again and replay. Where the lit hair came with
`layers.md`'s back hair instead, give the HAIR merge a `region` from the jaw's row
down, or rig without `rigPlan.turn.angle`.

**Record and replay.** After each call, append its arguments to
`iki-char/merges.json` (a JSON array, in call order), with `registration` set to
the one its result reported. A cut overwrites the layer files, so every re-cut
(a Step 6 round, a change of lip set, a `bodyOnly` or `customParts` change made
here) is followed by replaying that file in the same order: each recorded call
as it is, its `registration` included, with `layers` and `customParts` taken
from the new cut (and from `fitTo`, any id the new cut no longer writes
dropped). A call whose target the new cut no longer writes is dropped from the
file, and said so in Step 12. Then run your layer scripts again (`SKILL.md`,
Step 6).

**Re-rig and re-check.** Before re-rigging, copy `iki-char/renders` to
`iki-char/renders-before`. Rig again (Step 8, the bake measured again on these
layers: a merge changes the tails' paint) and render again: Step 9's calls, and
this step's shoulders call. `rest.png` must not have changed: compare it with
`renders-before/rest.png` by overlay (Pitfalls). A merge edits only pixels a layer above covers, so a changed
rest is a palette shift (below), or a layer or a script left out of a replay. Then put the
`roll` sheet and the close-ups that showed each defect beside their
`renders-before` twins, and check each defect is gone and nothing new shows.

- **Colours.** `quantizeColors` fits one palette per atlas page, so the merged
  hidden paint takes palette entries and the visible colours can shift
  slightly. It also flips pixels along edges: an import measured downstream
  lost about 1 % of its hair pixels to it (the hair-pixel check in Pitfalls).
  Look at `rest.png` beside the picture at full size. Keep
  `quantizeColors: 256` (the model must load on a page) unless the difference
  shows (a band on the skin, a colour visibly off, a ragged hair edge); then
  rig without it and tell the user the model is bigger.
- **A seam in motion.** A registration `matched on outline` (every one on
  0.40.0) can sit a few px off on a redrawn body, whose outline is never
  quite the picture's. If a merged region shows a doubled or
  stepped line where the drawing meets the picture's paint, overlay the
  drawing on the picture at the reported registration (first scaled to the
  canvas width and set at its top, as the tool does, then scaled by `scale`
  about the canvas centre and shifted by `dx`, `dy`), find the shift that lines the outlines up,
  pass it as `registration`, and record that one.

**The rule.** Fixes go into the landmarks, the layers and the rig's inputs;
never edit the written `.iki`. A fix no tool covers (an ear's root showing under
a side lock as a square patch on a roll) is a script of your own (`SKILL.md`,
Step 6).

## What to add to the report (Step 12)

- The drawings made and the layers each was merged into
  (`iki-char/merges.json`), any merge dropped on a re-cut and why.
- If the user declined, or the server was older than 0.40.0: what still breaks,
  as a known limit.
