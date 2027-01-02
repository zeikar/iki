# Iki Import Illustration — layers from the Codex image tool (experimental)

For a user with no Gemini, or who would rather not use it: the Codex image tool
draws the eyes and brows, or those and the picture's layers, one image a layer.
A bust only. "Step N" without a file name is `SKILL.md`'s. Read `face-features.md`
too, and with all the layers `layers.md`: the prompts' wording, what the cut does
with the layers and how its lines read are theirs. This file says what differs.

**What it gives.** Seen on one picture (a bust with short loose hair, 2027-01-02),
against the cut on landmarks alone:

- **The eyes and brows, 6 images**: a cleaner blink, the crease coming down with
  the lid, once one or two layers were moved by some px.
- **Those and the five layers, 11 images**: as they came back, worse on a turn and a
  raised chin. With the face drawn to its place and the front hair clipped ("Fit the
  layers"), the ears turned whole, but a second pair of brows showed under the bangs
  and a line stood beside the ear. Cleaned further by scripts written for that
  picture, the best of all.

So offer the eyes and brows first. Offer all eleven only when you will do the
cleaning, and say that it is most of the work.

## Ask

Offer the eyes and brows only where Step 1c's conditions on the picture hold, and the
five layers only where Step 1b would not rule them out (hair cut as a part of its own
over the clothes). The five were tried on a square picture only, and the cut refuses a
layer whose aspect is over 1% off the picture's: for another shape, draw one, check its
size with `file`, and draw the rest only when it fits.

The pictures go to OpenAI and come out of the user's ChatGPT plan. In plain
words: "Without Gemini, I can have the Codex image tool draw the eyes and brows
as layers: six images on your ChatGPT plan, and your picture goes to OpenAI. I
move a layer that comes back a little off, and if they still do not fit I use my
own cut of the eyes and brows. It can also draw the hair, the face, the ears and
the body, five more images, but those need cleaning by hand-written scripts
before they look better than your picture cut as it is. This way is experimental.
Which do you want: the eyes and brows, all of it, or neither?"

A further image past those is asked for again. Tails, a ponytail, arms apart and
a whole figure are untried here: leave them to the other ways.

## Draw

Steps 2 to 4 first: the prompts need the landmarks. `gen-images.sh` is the
**iki-create-image** skill's, its preflight and its failed jobs too.

**The prompts** are the web app's, one per layer, the `<LAYER>` and `<COMPLETE>`
entries filled in: `face-features.md`'s six with the face crop as `--ref`, and
`layers.md`'s five with the whole picture. Add to the bare face's where it lies, in
per cent of the picture, read off the landmarks (the skull's sides and top, the chin):

```text
Measured from the top left of the picture, this layer's paint lies between <X0>% and <X1>% across and between <Y0>% and <Y1>% down: draw it exactly there, at that size, and leave the rest of the canvas transparent.
```

Without it the face came back over a third too wide, ears and all; with it, in place.
It did nothing for the front hair, and the brows came back further off in a run whose
prompts gave their places than in one whose did not: leave it out of the others.

Draw each set in one call, as a background Bash job:

```bash
mkdir -p iki-char/face/codex iki-char/decomp/codex
bash <plugin>/skills/iki-create-image/gen-images.sh --ref iki-char/face/crop.png \
  iki-char "<prompt>::face/codex/brows.png" "<prompt>::face/codex/whites.png" …
bash <plugin>/skills/iki-create-image/gen-images.sh --ref iki-char/picture.png \
  iki-char "<prompt>::decomp/codex/hair_back.png" "<prompt>::decomp/codex/body.png" …
```

Keep what came back as it is, and do all that follows on copies.

## Fit the layers

1. View each layer: the part it was asked for, alone, on real transparency. Ask
   before drawing one again.
2. The front hair comes back with the hair down both sides of the head. Pass a copy
   clipped to `frontHair`, as `layers.md`'s pitfall "A front hair layer that holds
   more than the bangs" says.
3. Cut (Step 5) with them as `faceFeatures`, and as `decomposition` when all were
   drawn. `CUT pass` does not say that the eye layers were used: read the
   `FACEFEATURES used` or `not used` line, and the check it names.
4. A part the check finds off, whole and well drawn, is moved, not redrawn: a
   short script shifts or stretches a copy onto the landmarks. The creases came
   back 10 to 16 canvas px low, the brows once 19 to 26 px. Cut again. Do not put such a
   part in `accept`: it is not where the picture has it.

With the eyes and brows alone, go on with `face-features.md`'s renders.

## Clean the five layers

Rig, and render at rest, both ends of the turn, the chin up and down, a tilt and
the eyes shut, zoomed on the face. The fold report reads the mesh, not the paint:
`FOLDS: none` came with every fault below. Look for:

- brows, lashes or a lock's line left on the face or the front hair, where the
  picture's own pixels were printed on a layer that now slides;
- an ear's outline left in the back hair, or a gap between an ear and the cheek;
- bright or broken edges where a side lock leaves the face;
- a second chin line, or another skin tone, on the neck;
- back hair in another tone than the picture's, above the ear on a turn.

Each is a script of your own on the cut's layers (Step 6), painting the place with
the drawn layer's paint brought to the picture's colour (the `colour offset` lines
say how far off it is). Run it again after a re-cut. When a few rounds do not make
the renders better than the landmark cut's, drop the `decomposition`, keep the eyes
and brows, and say so.

## What to add to the report (Step 12)

- That the layers came from the Codex image tool, how many images were drawn, and
  which the model uses. In the rig call `models.layers` is `codex image tool`.
- Each layer you moved or cleaned, and what still shows on a turn.
