# Iki Import Illustration — the picture's layers, its ears and its arms

What Step 1b's yes adds to `SKILL.md`: the layers drawn by hand in the Gemini
web app or by one request to Google's Gemini API, what they change in the cut,
and the picture's arms as parts that move. Every step of `SKILL.md` still runs.
"Step N", "The checks", "Landmark reference" and "Pitfalls" without a file name
are `SKILL.md`'s.

**The ears come apart from the face** (`@ikijs/mcp` 0.68.0: the listed
`decomposition` description names `ears`), on both ways, whenever the picture
shows one: each is then a part of its own and the rig need not guess it from the
face's outline, where any other bump on a cheek can pass for one. Ask
for the ears' layer and the face without them, the forms marked 1 below. On an
older server, or where the hair hides both ears, ask for the face with its ears,
marked 2, and no ears' layer. A face drawn without its ears never goes to the cut
without the ears' layer. A face that kept them although asked not to is no fault:
pass that attempt without its `ears` entry, and the ears stay on the face.

## Getting the layers: the web app, by hand

The user attaches the picture at https://gemini.google.com, pastes the prompts as
one message and downloads the pictures. **They do this themselves: never drive the
site with a browser tool.** Google's terms forbid automated access where a site's
`robots.txt` disallows it, as this one's does for the app, and it is their account
that is at risk.

Tried on two pictures: a square bust (2026-12-13, the four prompts one at a
time, 2048 px square back) and a whole figure at 1:3 (2026-12-26, five prompts
in one message, five pictures of 1152 x 3456 back; `full-figure.md` has what it
changes in the prompts). A bust's prompts in one message were not
tried yet, nor the ears apart on this way (say so). Every layer had real alpha
and lay in place, and no limit was met. For a bust, five layers only (four
without the ears'): the arms stay on the body, and tails behind the body stay in
the back hair's layer, where the cut splits them off by their `polygon` / `line`
(untried on this route: say so).

Save the prompts, each complete with the layer's two entries filled in, to
`iki-char/decomp/web-prompts.md`, each under a heading that names its file
(`## 1. hair_back.png`):

```text
Extract only <LAYER> of this character as one layer for an animation rig.
Keep the exact canvas size, position and scale of the original picture. Do not re-center, enlarge, crop or restyle.
<COMPLETE>
Output a PNG with a real transparent background.
```

| Save as          | `<LAYER>`                                                                | `<COMPLETE>`                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hair_back.png`  | the back hair                                                            | Paint the back hair complete, also where the face, neck and bangs hide it, and no longer than in the picture. Paint it as evenly lit hair with highlights from its outline inward until close to the middle of the head, with no dark hollow. No face, no body, no bangs.                                                                                                 |
| `body.png`       | the body (neck, shoulders and clothes)                                   | Paint the body complete, also where the hair hides it. Keep the visible neck as drawn. It does not stop at the jaw: draw it as a tall column that goes on up behind the face to eye height, both outlines unbroken and leaning gently outward to a flat top, all of it in the shade from under the chin. Only a neck: no cheeks, no jaw line, no notch. No head, no hair. |
| `ears.png`       | the two ears                                                             | Draw each ear as one closed shape with its inner lines, also where the hair hides it. Its root continues inward under the cheek as plain skin, a little further than the face's outline. No face, no hair, no jaw line.                                                                                                                                                   |
| `face.png` (1)   | the bare face without the ears                                           | Paint the skin complete, also the forehead and temples the bangs hide. Where an ear was attached, run the outline of the temple, the cheek and the jaw on as one smooth unbroken line, with nothing sticking out past it. Keep the cheek blush. No ears, no eyes, no eyebrows, no nose, no mouth, no hair, no neck.                                                       |
| `face.png` (2)   | the bare face with both ears                                             | Paint the skin complete, also the forehead and temples the bangs hide. Keep the cheek blush. No eyes, no eyebrows, no nose, no mouth, no hair, no neck.                                                                                                                                                                                                                   |
| `hair_front.png` | the front hair (the bangs and the strands in front of the face and ears) | Keep each strand from its root at the parting near the crown to its tip, and any hairpin on it, exactly as drawn. Leave the head outline to the back hair. No face or body.                                                                                                                                                                                               |

Give the user the picture's path and the prompts as one block to copy, and tell
them:

- a new chat, the picture attached, the whole block pasted as one message. When
  fewer pictures come back than there are prompts, paste the missing ones again;
- download each picture by itself, opened large;
- leave the files where the browser puts them, under the names they have, and say
  when all are there and in which folder, if it is not Downloads.

Then do the rest yourself. In that folder look only for
`Gemini_Generated_Image_*` pictures newer than the hand-over, and copy them,
leaving the originals. Neither their names nor their order says anything of the
layer: copy each to `iki-char/decomp/web/` under its name above after looking at
it, and check it as an attempt is checked (below). One that came back wrong
(white instead of clear, another framing, two layers as one) is asked for again
on its own, in a new chat with the picture attached; the cut refuses a layer
whose aspect is over 1% off the picture's, and that one is asked for with the
picture's width and height in the prompt; three rounds at most, then the
landmark cut (a whole figure, which has none: a bust crop, `full-figure.md`).
What the cut makes up for ("A further request", below: a hole in the back hair,
a face that kept its features) is not asked for again. All of them go to the cut
together, each `{ "path": …, "role": … }`. The app's mark, a small star at the
bottom right, is cleared by the cut where nothing of the layer touches it and
named in a `DECOMPOSITION mark cleared:` line. Do not edit it out yourself. On
the body it usually lies on the clothes, where the cut uses the picture's own
pixels.

## Getting the layers: one API request

**The layers asked for**, bottom to top: the background (flat backdrop only,
never passed to the cut), then at most six, since seven layers are the most a
request has been seen to return: **hair_back** (the back hair of the head), one
layer holding every custom part drawn behind the body when there are any (all
tails in one layer), **body**, **ears** (both, in one layer), **face** (the bare
face without them) and **hair_front**. That is six layers with the background,
seven with a custom-parts layer; one fewer where the face keeps its ears.

**With the arms** (`@ikijs/mcp` 0.45.0: the listed `landmarks` schema has an
`arms` key; on an older server ask for today's layers and tell the user the arms
stay on the body), the request also draws the arms apart from the body, so that
each arm turns about its shoulder as one piece (no elbow; `drawnArms`, below; a
full figure's hanging arms bend: `full-figure.md`).
Ask for them only when the survey shows the two arms apart from each other
(neither crossing the other, nor lying behind the body, nor a hand over the face
or the hair; a picture with one arm to separate takes today's layers), and no
custom part is declared: the arms layer takes the seventh place, so a picture
with custom parts (twin tails, say) asks for today's layers and its arms stay on
the body. The layers are then the background, **hair_back**, **body** (drawn
without the arms), **arms** (both, in one layer), **ears**, **face** and
**hair_front**: seven with the background, so `<N>` is 7 (6 where the face keeps
its ears).

**The prompt**, filled in for this picture, saved to
`iki-char/decomp/prompt.txt` (outside the attempt's directory). Keep the rest
word for word; drop the bracketed lines and `<…>` words that do not apply, and
set `<N>` to the layer count and `<N-1>` to the last layer's number:

```text
Decompose this character illustration into exactly <N> full-canvas layers for
an animation rig, in this order from bottom to top. Every layer keeps the
original position, scale and framing: do not re-center, enlarge, shrink, crop
or restyle anything, and keep the original line art and colours exactly where
a part is visible. Layers 1 to <N-1> are on a fully transparent background.
When the rig turns the head[ and rotates each arm about its shoulder], the
layers slide over each other and what a layer hides becomes visible, so every layer must be painted complete underneath the
layers above it.

Layer 0 - background: the flat backdrop only, with the character removed.
Layer 1 - back hair of the head: the hair on the back of the head[, WITHOUT
<THE CUSTOM PARTS> and without their <RIBBONS>]. This layer must be ONE SOLID
SHAPE WITH NO HOLE: the area where the face, the ears, the bangs, the neck and
the shoulders are in the picture is filled with hair too, as if the bangs had
been combed away: from the crown the strands sweep down over BOTH SIDES of the
skull, covering the temples and the ears, as fully painted, evenly lit hair with
the same highlights as the picture, painted continuously from the outer outline
INWARD until close to the vertical middle of the head; only a narrow soft strip
in the middle is a slightly deeper tone. NO dark hollow, NO helmet edge. It goes
from the top of the head down to <WHERE THE HEAD'S HAIR ENDS>. Do not cut the
face's, the neck's or the shoulders' silhouette out of it. Do not invent longer
or wider hair: nothing of this layer hangs below <WHERE THE HEAD'S
HAIR ENDS>, and its outer outline is the head's hair outline of the picture.
[Layer 2 - <CUSTOM PARTS>: <EACH PART>, each complete from its tie at the top
to its tips, with its <RIBBON>, and nothing else. Draw each complete,
including what the head's hair, the body and the shoulders hide.]
Layer <K> - body: the neck, shoulders and clothes, everything from the neck
down[, WITHOUT the two arms]. Draw it complete: also paint what the hair[ and
the <CUSTOM PARTS>] hide[, the clothes where an arm or a hand covers them in the
picture (the side of the body behind each arm, the chest under a hand)]. The head is not
in this layer, so the neck does NOT stop at the jaw's line: draw it as a TALL
COLUMN that goes on up, through where the face is in the picture, to EYE HEIGHT,
its two side outlines carried on up without a break in the same stroke width, its
skin in the shade under the chin all the way to the top, and its top edge flat.
Keep the collar and the visible neck exactly as drawn; where the face hides the
column, its two sides lean gently outward like the neck of a vase, so that its
top is about one and a half times as wide as the visible neck. It is only a neck:
NO cheeks, NO jaw line, NO chin outline on it, NO V-shaped notch, NO curve of the
jaw cut out of it.[ End each shoulder in a
smooth rounded edge where the sleeve was attached. No arms, no sleeves, no
hands.] No head, no hair.
[Layer <K+1> - arms: the two arms, each whole with its sleeve and its hand, as
one piece from the shoulder joint to the fingertips, in exactly the pose of the
picture, and nothing else. Each arm's upper end is a rounded shoulder cap that
continues a little under the body's shoulder line, so the arm can rotate about
the shoulder without opening a gap. Draw each complete, including what the
body, the hair or the other arm hide.]
[Layer <F-1> - ears: the two human ears, and nothing else. Each ear is one closed
shape drawn complete with its inner lines, also where the hair hides it, in
exactly the position and size of the picture. Its root continues inward under
the cheek as plain skin, a little further than the face's outline, so the face
can slide over it without opening a gap. No face, no hair, no jaw line.]
Layer <F> - bare face plate: the skin of the head <1: WITHOUT the ears, complete,
including the forehead and temples that the bangs hide. Where an ear was
attached, the outline of the temple, the cheek and the jaw runs on as one smooth
unbroken line in the same ink as the rest of the jaw, with nothing sticking out
past it. Keep the cheek blush. No ears, no eyes, no eyebrows, no nose, no mouth,
no hair, no neck.> <2: with both ears, complete, including the forehead and
temples that the bangs hide. Keep the cheek blush. No eyes, no eyebrows, no
nose, no mouth, no hair, no neck.>
Layer <N-1> - front hair: the bangs and the strands that fall in front of the
face and in front of the ears. Include their roots up to and including the
junction at the parting near the crown. Keep each strand and its highlights
whole. Leave the outer contour of the head to the back hair.[ No <CUSTOM PARTS>.]
```

`<K>` is 2, or 3 with a custom-parts layer; `<F>` is `<K>`+1, one more with the
ears' layer and one more with the arms' (a request holds no custom-parts layer
then). For the face keep `<1: …>` with the ears' layer and `<2: …>` without it.
For a picture that shows one ear write "the one human ear the picture shows".
`<WHERE THE HEAD'S HAIR ENDS>` is where the picture's own hair on the head ends ("the nape at about
chin level"; for hair that hangs behind the neck, say so): a request that was
not told invented a wig below the head. The sides are asked for lit because a
head on the default projected turn shows them beside the bangs (`SKILL.md`,
Step 8); asked for in the hair's shadow colour, as before, they came back dark.
The hidden neck is asked for as a column: "the whole neck up to behind the chin"
left a cut along the old jaw, and "curve both sides gently out to a wider, flat
top" came back once as the face's own shape with its jaw line, and twice in lit
skin above the shade. All four requests that asked for a column got it, whole
and shaded; only the last also asked for the lean, in the words above. A turn or
a raised chin bares the hidden neck.

**Send it.** Each attempt takes a NEW, EMPTY directory made first; the script
refuses a used one. Run the **iki-create-image** skill's `decompose-layers.mjs`
from the project root as a background Bash job with a timeout of 600 s or more,
and carry on with Steps 2 to 4 while it runs. A square picture passes `--aspect
1:1`; any other picture leaves `--aspect` out, and the service then returns the
picture's own aspect. A layer set whose aspect is off the picture's is refused
by the cut and counts as a faulty attempt:

```bash
mkdir -p iki-char/decomp/a
node <plugin>/skills/iki-create-image/decompose-layers.mjs iki-char/picture.png \
  iki-char/decomp/a iki-char/decomp/prompt.txt --aspect 1:1   # square picture only
```

**Check the attempt** before the cut is given it. Its last line and
`decomposition.json` say how it ended (`returned`, `refused`, `unknown`,
`incomplete`; the **iki-create-image** skill's "The layer decomposition"). Only
`returned` goes on: the number of `layer_*.png` is the number asked for (first
drop a file that is the same, byte for byte, as another: one request returned its
last layer twice, and that is no fault), and
each file, viewed, shows the role or the parts it was asked for rather than the
one its position suggests (a layer holding the face with its features, or two of
the asked layers drawn as one, is a fault). With the ears' layer: it shows the
ears alone, and the face layer shows none; when the face kept them, leave the
`ears` entry out. A bare face beside an ears' layer that lacks an ear the picture
shows does not go to the cut, which would not say so and would give that ear's
pixels to the back hair: a further request (below), or the landmark cut. With the arms layer: the arms layer
shows the arms alone, each whole from its cap to its fingertips and apart from
the other, and the body layer shows no arm, sleeve or hand; an attempt that
fails either is a faulty attempt (below). An attempt that is short of a layer,
has two asked layers drawn as one, or has an arm, sleeve or hand left in the
body layer (it would show as a ghost when the arm turns) is not passed to the
cut, with its `arms` entry or without (the way back, below): its files and
record stay, it counts toward the three, and it is reported. Layer 0 is the
background; the others go to the cut in Step 5 as `{ "path":
"iki-char/decomp/a/layer_1.png", "role": "hair_back" }` and so on, the
custom-parts layer as `{ "path": …, "parts": ["tail_R", "tail_L"] }`, the
ears' layer as `{ "path": …, "role": "ears" }` and the arms layer as `{ "path":
…, "role": "arms" }`.

**A further request.** The back hair is the layer that varies between requests:
of five requests it was whole once, had a hole twice, was a flat fill once and
was an invented wig once (readings seen, not limits). A hole in it, or hair
below `shellLower`, costs nothing: the cut's own fill or clip stands in and Step
5's checks say so. A request is worth repeating only for a fault the cut cannot
make up for (a layer missing, two drawn as one, the framing changed, a defect
still visible after the cut's composition, an ear the picture shows on neither
the ears' layer nor the face, with the arms layer the arms drawn joined or a hole in the body under an arm that shows). A face that kept its
features is not one: the cut fills the skin under them. Ask the user before each
further request, naming the fault, the cost and the time again, at most two more
(three layer requests in all for the import; Step 1c's face request is counted
on its own, `face-features.md`), each into its own new directory (`b`,
`c`). A `refused` or `unknown` attempt counts toward the three: tell the user
how it ended, as recorded, and let them decide. The cut takes ONE attempt's
layers, all of them (but an `ears` entry the face makes needless, above), never a
mix of two (each layer from the web app is
a picture of its own, so there a single one can be replaced).

**The way back from an arms request.** An attempt asked for with the arms goes
to the cut with its `arms` entry or not at all: its body was drawn without arms,
so the same layers without the entry leave each arm's pixels to whichever other
layer has paint there (the back hair, on a stored request), and the arm moves
with that. When the arms cannot be cut (drawn joined, a hole under them that
matters, a refusal no landmark fixes) the remedy is the cut without
`decomposition`: the landmark cut, the arms staying on the body, said so in Step
12; or, with the user's word, a further request under the rule above.

## Landmarks (Steps 2 to 4)

Every landmark is still read: the feature cut, the side locks and the pixels no
layer covers use them, and a custom part a layer supplies still needs its
`polygon` or `line` and its `tie`. With the arms layer `arms.L` and `arms.R`,
the two shoulders, are read too.

### `arms.L`, `arms.R` (only with the arms layer)

`{ "L": { "shoulder": [x, y] }, "R": { "shoulder": [x, y] } }`: a side per arm
the arms layer holds, both given (an `arms` entry with one side only is refused
as `decomposition.layers[k].role arms needs landmarks.arms.<side>.shoulder …`: a
picture with one arm to separate is not asked for with an arms layer in this
version, its arms stay on the body). `L` is the character's left, on the
viewer's right, so it has the LARGER x (the cut refuses shoulders the other way
round). It moves nothing without the `arms` entry in Step 5's `decomposition`,
and that entry is refused without it.

- `shoulder`: the centre of the shoulder's round, where the arm's rounded top
  meets the body's shoulder: the point the arm turns about, on the arm's own
  paint AND on the body's (both are checked). Not at the sleeve's edge, not on
  the body beside the arm. Read it on the picture at zoom 4, step 10, 30 px
  around the round (Step 2), draw it (Step 4), then once the attempt's layers are back view the arms layer and the
  body layer through `view_illustration_grid` (each as `imagePath`) at the same
  crop: the point lies on the arm's cap and on the body's shoulder. The attempt's
  layers are not yet registered to the picture (the cut searches a scale and a
  shift), so this view can be a few px off: judge finally on `arm_<side>.png`
  and `body.png` after the cut, the same way, and on the two shoulder checks.
- Off: a point outside its arm's box is refused
  (`landmarks.arms.<side>.shoulder … is outside the box of the composed
arm_<side> layer`): move it onto the shoulder. A point inside the box but off
  the arm's paint, or off the body's, passes and warns
  (`decomposition.arm_<side>.shoulder`): the arm turns about a point it does
  not cover, or a gap may open at the shoulder (the renders, below).

## The cut (Steps 5 and 6)

Step 5's call takes one attempt's layers, all of them (not the background,
`layer_0`, nor the ears' when the face kept its own), or the web app's files
(`iki-char/decomp/web/<role>.png`: a bust's five, `ears.png` with the role
`ears`, or a whole figure's five, `arms.png` with the role `arms` and
`landmarks.arms` beside it):

```jsonc
  "decomposition": {
    "layers": [
      { "path": "iki-char/decomp/a/layer_1.png", "role": "hair_back" },
      {
        "path": "iki-char/decomp/a/layer_2.png",
        "parts": ["tail_R", "tail_L"],
      },
      { "path": "iki-char/decomp/a/layer_3.png", "role": "body" },
      { "path": "iki-char/decomp/a/layer_4.png", "role": "ears" },
      { "path": "iki-char/decomp/a/layer_5.png", "role": "face" },
      { "path": "iki-char/decomp/a/layer_6.png", "role": "hair_front" },
    ],
  },
```

With the arms layer (no custom-parts layer then: layers 1 to 6 are hair_back,
body, arms, ears, face and hair_front) the `layers` list takes `{ "path":
"iki-char/decomp/a/layer_3.png", "role": "arms" }` after the body's entry and
before the ears', and `landmarks` has `arms`. The ears need no landmark.

`INVALID: decomposition.<path> …` is the layers: a role missing, doubled or
unknown, an unknown key or part id, a `parts` entry mixing parts behind the body
with parts cut `over: "body"`, a layer of another aspect than the picture's,
with no clear pixel (a background) or no paint, parts drawn joined (a part that
gets no piece), a piece of the ears' layer across the middle of the face (the
ears drawn joined, or something else with them), layers that cannot be registered to the picture, and for the
arms: an `arms` entry without both `landmarks.arms.L` and `landmarks.arms.R`
(`decomposition.layers[k].role arms needs landmarks.arms.<side>.shoulder …`,
naming each missing side), arms drawn joined (`decomposition.layers[k]:
arm_<side> gets no piece …`: they touch or cross in the layer, or a shoulder
lies nearer the other arm's paint) and an arm with no paint once composed. It
names the field; fix what it names, or call again without `decomposition` (the
landmark cut). A request is not repeated for it unless the rule above ("A
further request") allows one. The same `arm_<side> gets no piece` refusal also
comes when a shoulder lies nearer the OTHER arm's paint: first check in the arms
layer (Step 4's view) that each `arms.<side>.shoulder` lies on its own arm's
paint, move it if not and cut again; only when both do, the arms touch and no
landmark helps: the way back (above). A shoulder outside its arm layer's box is
refused as `INVALID: landmarks.arms.<side>.shoulder [x, y] is outside the box of
the composed arm_<side> layer …` before any write: move the point onto the
shoulder's round (`arms`, above).

**What the text result adds.** The lines `DECOMPOSITION registration scale <s>
shift (<dx>, <dy>), correlation <z>, uncovered <n>%` (where the layers were laid
on the picture) and, per layer, `DECOMPOSITION <role or part id>: picture <n>
px, generated <n> px, cut fill <n> px, colour offset (<r>, <g>, <b>)` (the
pixels the layer took from the picture, from the request and from the cut's own
fill, and the mean colour of the picture minus the request's over the pixels it
owns), and `DECOMPOSITION mark cleared: <layers>` when the Gemini web app's star
was taken off any, come before the last line, after the `MEASURE:` lines and any
`MOUTHLINE`, `CLOSEDMOUTH` and `DETAILLAYERS`. With an `arms` entry, `arm_L.png` and `arm_R.png`
follow `body.png` in the files, the `DECOMPOSITION arm_L:` and `arm_R:` lines
follow `body`'s and the parts cut over it, and after the `DECOMPOSITION` lines
comes `DRAWNARMS {"L":{"shoulder":[x,y]},"R":{…}}`: each shoulder as given, the
JSON the rig call takes as `drawnArms`, as it is. With an `ears` entry `ear_L.png`
and `ear_R.png` (one of them, where the picture shows one) come right before
`face.png`, and their `DECOMPOSITION` lines before `face`'s; the rig call takes
both files with the other layers and nothing else.

**Reading a cut with a `decomposition`, in this order.** (1) After an `INVALID:
…` of any kind, the files in `outputDir` are NOT this cut's: they are an earlier
cut's, or a mix of the two when the cut stopped part-way. Stop, fix what it
names or drop `decomposition`, and read no file there until a cut has run to its
`CUT pass` or `CUT FAIL` line. (2) Only a cut that ended `CUT pass` or `CUT
FAIL` and printed no `DECOMPOSITION` line had the key dropped, by a server older
than 0.44.0 that the schema gate missed: say so and treat it as the landmark cut
it is. (3) Otherwise read the `DECOMPOSITION` lines and the five
`decomposition.*` checks, with an `ears` entry one per ear and with an `arms`
entry the three of the arms (below).

**On a decomposed cut a layer decides who owns every pixel it covers** (the
topmost layer in the rig's draw order that has paint there): `bodyOnly`,
`frontHair`, the colour samples and the `polygon` / `line` of a part the
decomposition supplies do **not** move a tint among the back hair, the body, the
face, the front hair and those parts. They still steer the features, the side
locks, the matte's seeds, a part no entry names and the pixels no layer covers.
Marked **†** in Step 5's table, the rows that answer with `bodyOnly` or a colour
sample: on a decomposed cut they change nothing where a layer covers the pixel,
and act only on the pixels no layer covers (a part an entry names is likewise
not moved by its `line` or `polygon`, but adding a part no entry names works as
written). For a wrong owner that matters, look at that layer's file, then either
cut again without `decomposition` (the landmark cut, where those fixes work as
written; report it in Step 12) or, with the user's word, make a further request
under the rule above. Do not spend a fix round repeating an edit that changed
nothing.

**The arms own what their layer covers**, under the face and the hair: an arm
owns the picture's pixel where its layer is the topmost with paint there, its
rim (any figure pixel within 2 px of its own paint that no layer drawn after the
arms covers) and the matte's soft edge round it (up to 6 px beyond), so the
arm's outline does not stay behind on the body or the backdrop when it turns;
where the face or the hair hides an arm it holds its layer's pixel. Back hair
that lies over a shoulder in the picture is printed on whichever of the body and
the arm has paint there, since both are drawn over it, and moves with that
layer. Under the arms the body is the model's own pixel or nothing (nothing too
where the picture's own alpha is under 240, the figure's soft edge): nothing is
filled in there, so a hole in the body's layer under an arm stays a hole
(`decomposition.body.underArms`).

**Re-cuts (Step 6).** A re-cut passes the same `decomposition` again, its `arms`
entry included; it needs no new request and no replay of its own. A shoulder the
checks ask you to move is a round like any other: move
`landmarks.arms.<side>.shoulder` and cut again. Arms that cannot be cut within
the rounds (joined, a hole under them that matters, a refusal no landmark fixes)
take the way back (above), never the same layers without the `arms` entry. A fix
marked † in Step 5 does nothing on a decomposed cut: do not count it as a round.

## The checks of the layers

With a `decomposition`, five more checks follow `pockets`. All are warn only
(they never change `CUT pass`), and their limits are provisional (two pictures,
seven requests): readings seen, not limits to hold a layer to. Each hint names
what the cut did about it:

| id                              | measures                                                                                                                        | limit | on a warning                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `decomposition.registration`    | the flattened layers' luma correlation with the picture at the registration found; also warns when the search ended on its edge | 0.8   | the model reframed or restyled the picture: a further request (the rule above), or the landmark cut                                              |
| `decomposition.coverage`        | the share of the figure, outside the features and the side locks, that no layer covers                                          | 0.05  | those pixels keep the landmark cut's layer; look at the largest piece it names; a further request only if a role is plainly missing              |
| `decomposition.hair_back.hole`  | the share of what the head covers above `shellLower`, on opaque paint, where the back hair's layer is clear                     | 0.1   | nothing: the cut's own fill stands there; the back hair varies between requests                                                                  |
| `decomposition.hair_back.below` | the share of the back hair's layer under the head that lies below `shellLower` and was left out                                 | 0.1   | nothing, unless the picture's hair does hang there: then lower `shellLower`                                                                      |
| `decomposition.face.features`   | the share of the pixels the features take off the face where the face's layer is off the cut's skin by over 24 levels           | 0.1   | the face layer kept a feature: the cut's skin is used under it; look at `face.png` round the eyes, nose and mouth; do not ask again for it alone |

With an `ears` entry, one per ear follows those, warn only too, its limit
provisional (two requests of one picture read 0.01 and 0.19):
`decomposition.ear_<side>.root`, the share of the ear's paint the face's layer
lies over, over 0 and at most 0.8. At 0 the root stops short of the cheek: look
at that ear in the turned renders for a gap. Over 0.8 the face was drawn with its
ears, which hide the ear's layer: look at the attempt's face layer, and when it
shows them cut again without the `ears` entry.

With an `arms` entry, three more follow those, warn only too, their limits
provisional: the prompt was answered usably by two requests (one per picture),
and the readings come from the one of them that was cut:

| id                                  | measures                                                                                                                                                   | limit | on a warning                                                                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `decomposition.arm_<side>.shoulder` | how many of the two paints the shoulder's pixel should have, the arm's own and the body's, it misses (0, 1 or 2)                                           | 0     | off the arm's paint: move `landmarks.arms.<side>.shoulder` onto the shoulder's round; off the body's: look at that shoulder at the range's ends in the renders, and move the point only if a gap opens |
| `decomposition.body.underArms`      | the share of the arms' pixels where the body's layer is clear though its own paint encloses the pixel: a hole an arm's turn bares, with nothing to fill it | 0.1   | the hint reads "a further request for the layers, with the user's word, or cut again without decomposition (the arms then stay on the body)": the way back (above); it names the largest piece         |

Readings seen (a picture with one hand raised and one on the chest): both
shoulder checks 0, `underArms` 0.

Readings seen on four stored requests: registration 0.929 to 0.935, coverage
0.018 to 0.028, `hair_back.hole` 0 to 0.04 (0.906 once), `hair_back.below` 0.003
to 0.139. On a decomposed cut a fix marked † in Step 5 does not apply where a
layer covers the pixel. Of The checks' hints, only `frontHairWidth`'s hint
(narrow `frontHair`) is affected the same way: the front hair's layer decides
its width, and `frontHair` still fixes only the strand through a brow and the
pixels over a side lock's root; cut again without `decomposition` to use it. The
other hints still work: `seeds` is measured on the landmark labels whatever the
layers say, and each `fills.*` check counts only the fill pixels the composed
layer kept (where its layer drew nothing), which the samples, seeds and a part's
`line` or `polygon` still steer.

## The rig with the arms (Step 8)

```jsonc
    { "path": "iki-char/layers/arm_L.png" }, // after body.png, and arm_R.png
  // …
  // only with the cut's arms: the JSON of its DRAWNARMS line, as it is
  "drawnArms": {
    "L": { "shoulder": [740, 868] },
    "R": { "shoulder": [345, 900] },
  },
```

`drawnArms`: pass it exactly when the cut wrote arm layers (not for the hanging
arms of a full figure: `full-figure.md`), copied from the
cut's `DRAWNARMS {…}` line. Each side given rigs its `arm_<side>` as ONE rigid
part turning about the shoulder on `ParamArmL` / `ParamArmR` over -12 to 12 (a
degree a unit, positive turning the arm the way a hanging arm is raised (away
from the body below the shoulder, toward the head above it), default 0), with no
elbow parameter; the idle sways it. It needs `@ikijs/mcp` 0.45.0. Left out, the
layer is read as a hanging arm: the rig puts the shoulder and an elbow where a
hanging arm's would be, wrong for an arm drawn raised or bent, and reports no
fault for it.

**No `DRAWNARMS:` line after a cut with arm layers** means `drawnArms` was left
out (or `{}`): the arm layers were read as hanging arms, with an elbow and the
shoulder misplaced, and nothing refuses that. Unless it is a full figure, rig
again with the cut's `DRAWNARMS` JSON.

## The renders of the arms (Step 9)

**With arms**, render each arm at both ends of its range on a backdrop that does
not occur in the character (`"background": "#FF00FF"`: a gap shows
unmistakably), after `mkdir -p iki-char/renders/arms` (`render_poses` refuses an
`outDir` that is not there). Crop round both arms, from the cut's result (its
text lists only the files; the `layers` array of its `structuredContent` has
each layer's `box`): take the `box` of the `arm_L` and `arm_R` entries, `[x0,
y0, x1, y1]` canvas px, both corners inside, the extent of any painted pixel as
written (do not use `measure_layers` on them: it reads an imported arm as a
hanging one). Join the two boxes and grow the join by a quarter of the longest
side of either box on every side (a turn of 12 degrees moves a hand by about a
fifth of its arm's length), clamped to the canvas; the crop is `x0`, `y0`, and
`x1 - x0 + 1` by `y1 - y0 + 1` of the grown box. That takes in the raised hand's
fingertips, both shoulder caps and the torso between. Render the model the rig
wrote with `poses` inside the declared range: never a hand-edited copy with
wider ranges (the right arm's binding is mirrored, its `rotate` runs from max to
min, and an edit that overwrites it flips the sign). The crop below is
`wave-arms`' (the arms' boxes [481, 384, 793, 742] and [196, 259, 434, 681],
longest side 423, grown by 106 px):

<!-- prettier-ignore -->
```jsonc
// render_poses
{
  "modelPath": "iki-char/character.iki",
  "outDir": "iki-char/renders/arms",
  "background": "#FF00FF",
  "poses": [
    { "name": "rest", "values": {}, "crop": { "x": 90, "y": 153, "w": 810, "h": 696 } },
    { "name": "armL-m12", "values": { "ParamArmL": -12 }, "crop": { "x": 90, "y": 153, "w": 810, "h": 696 } },
    { "name": "armL-p12", "values": { "ParamArmL": 12 }, "crop": { "x": 90, "y": 153, "w": 810, "h": 696 } },
    { "name": "armR-m12", "values": { "ParamArmR": -12 }, "crop": { "x": 90, "y": 153, "w": 810, "h": 696 } },
    { "name": "armR-p12", "values": { "ParamArmR": 12 }, "crop": { "x": 90, "y": 153, "w": 810, "h": 696 } },
    { "name": "body-p10", "values": { "ParamBodyAngleX": 10 }, "crop": { "x": 90, "y": 153, "w": 810, "h": 696 } }
  ]
}
```

Look for, beside `rest`: **a gap or a step at a
shoulder** (the backdrop showing between the arm and the body); **a thin second
line along the top of a shoulder**, the body's own shoulder outline beside the
arm's, which begins at the range's upper end and is plain beyond it; **a wedge
of backdrop at the armpit under a raised arm**, from about +12, where the
torso's edge is the model's drawing and has no ink line; **the arm's own outline
left behind** where it was drawn, on the body or the backdrop, a faint ghost
hand (none should show; if one does, look at `body.png` alone on a dark or
saturated ground and report it with the pose); **the body where an arm used to
lie**, plain model drawing and no hole (an arm resting on the chest slides off
it turned up and its hand climbs toward the collar turned down); **a hand drawn
close to the head**, which nears the hair at the range's positive end; and in
`body-p10`, the arms riding the body with no split at the shoulders. The second
line and the armpit wedge come from the model's own drawing at the range's end:
report them, do not chase them. A gap or a step at a shoulder is what a shoulder
landmark off its round can open: check it again (`arms`, above).

## Pitfalls of the layers

- **The back hair varies between requests.** The same request twice gave a
  whole back hair once and one with a hole once; across five it was whole and
  well drawn once, had a hole twice, was a flat fill once and an invented wig
  once. It costs quality behind the head, not a failed cut: where a layer drew
  nothing the cut uses its own fill, and the hair it left out below
  `shellLower` is clipped. Look at `hair_back.png` before spending a further
  request on it.
- **A front hair layer that holds more than the bangs.** Hair that falls beside
  the face can come back in the front hair's layer with the crown (seen on one
  picture: the crown, both sides and their long strands), and all of it would
  slide with the bangs. Trace `frontHair` along the parting's arcs and the outer
  edge of the strands that ride the face, and pass a copy of the layer that keeps
  only what lies inside it, its edge softened by a pixel or two: the back hair's
  layer has the rest. Then look at the temples on `preview-labels.png`: a face
  plate drawn wider than the bangs takes the side hair's pixels there, so pass a
  copy of it kept about 3 px inside the same outline above the ears.
- **The neck's join under the jaw.** A neck can come back cut along the jaw's line.
  The cut then carries the neck up itself, and the join can show on a turn or a nod
  up: a step in the neck's side line under the jaw, a gap in it. No landmark mends
  it: a script on `body.png` (`SKILL.md`, Step 6) redraws the hidden part, carrying
  each clean side line from below the jaw out toward a wider top near eye
  height. Fill between the lines with the shade under the chin. Keep the
  original outline and colour wherever the neck shows at rest. A neck that came whole can still show two joins, for a script too:
  dots along the old jaw line (its soft edge): paint them over from the neck above
  and below; and a gap in the side line just under the jaw, where the cut gave that
  line to `hair_back.png`: put it back on `body.png`, join the wider top to it,
  and paint the hair's copy over with the hair beside it.
- **A neck too tall or too straight behind the face**, both for a script. The
  column can go on up past eye height (once to the forehead), and its side line
  then shows through the hair with the head turned and nodded down: clear
  `body.png` above eye height. A turn lifts the jaw's corner off the neck, and
  beside a nearly straight one the backdrop shows under the near ear's lobe. Judge
  it there, at full turn. Where it shows, redraw each side line from where the jaw
  meets it, leaning out by some 0.4 px a row and always 3 px or more inside the
  face's outline at rest, so that it ends behind the lobe.
- **A face layer that kept a feature** (a highlight on the nose, a brow) is not
  used under the features: the cut keeps its own skin there and
  `decomposition.face.features` warns. Report it; look at `face.png`.
- **A face drawn without its ears is not cut without the `ears` entry.** The
  ears' pixels would go to the back hair and move with it.
- **A cut with arms is not cut without them from the same layers.** The body
  was drawn without arms: drop the `arms` entry and each arm's pixels go to the
  hair where its layer has paint there, else stay on the body (and then move
  with whichever holds them). The way back is above.
- **Judge arm poses on the model the rig wrote, inside its declared range.** A
  hand-edited copy with widened ranges misleads: the right arm's binding is
  mirrored and an edit that overwrites it flips the sign. Render on a backdrop
  the character does not use (magenta) so that a gap cannot hide.
- **A hand drawn close to the head** is the one to watch at the range's
  positive end: it nears the hair. Report what shows.

## What to add to the report (Step 12)

- The way used (the Gemini web app by the user's hand, with the
  layers asked for again, or Google's Gemini API), for the API the attempts made and
  how each ended, how many are known to be billed (`returned`, `incomplete`) and
  how many are unknown (`unknown`; a `refused` is not known to be billed), which
  attempt the cut took, each `decomposition.*` line that warned, and any return
  to the landmark cut with its reason (a wrong owner, hair over the body).
- Whether the ears came as layers of their own, and each
  `decomposition.ear_<side>.root` line that warned.
- With the arms: say whether they move or stayed on the body, and why. Moving:
  the `DRAWNARMS:` line (each side's parameter and range), each
  `decomposition.arm_<side>.shoulder` or `decomposition.body.underArms` line
  that warned, and what the arm renders showed at the range's ends. On the body:
  no arms layer was asked for (the server is older than 0.45.0, a bust's layers
  came from the web app, a custom part was declared, the arms touch or cross, or
  the user declined) or the way back was taken, with its reason.
- What was generated: the regions of the layers the cut took from the
  decomposition (pixels the model generated, hidden parts of the artwork
  included).
