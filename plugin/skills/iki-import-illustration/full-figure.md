# Iki Import Illustration — one picture from head to toe

A full-body picture rigged whole: the figure stands on planted feet while its
hips and knees move, its arms bend at the elbow, and a skirt or a ribbon swings
on its own. `SKILL.md` stays the path for the face; this file says what the rest
of the figure adds. "Step N" without a file name is `SKILL.md`'s.

**Made once, for one character (Ember, 2026-12-24)**, with the tools and with
scripts written for that one picture. The order and the reasons below hold for
any picture; the numbers are Ember's, on a canvas 1100 px wide, for scale and
not as limits. Tell the user before starting that this path is new, asks for
more than a bust and may end in one, and that an image model's redrawing may
stand in for the whole visible figure (section 3), where Step 1b's question says
the layers only fill hidden areas.

## When

The user did not ask for a bust, and the picture has all of this:

| the picture shows                                                                               | because                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the whole figure, crown to soles, backdrop all round, about three times as tall as wide or less | a taller one leaves no room to pad (section 5) under the limits on the canvas and on all layers together                                                              |
| a face that passes `SKILL.md`'s "A small face" (Ember's: about 390 px with the ears)            | on a whole figure the face is the first thing to come out too small                                                                                                   |
| both eyes open, each with a lower lid line or lower lashes drawn                                | Step 1c needs them, and section 3 cannot be done without its layers                                                                                                   |
| both arms hanging, clear of the torso and the skirt, close sleeves, empty hands                 | the rig finds the shoulder and the elbow of a hanging arm by itself; a raised one turns as one piece with no elbow (`layers.md`), crossed or cloaked ones do not part |
| backdrop between the legs from the hem down                                                     | the hips move over the feet only where the rig finds two legs                                                                                                         |
| loose hair, all of it behind the shoulders and the arms; no tails, ponytail or long braid       | hair cut as a part over the clothes rules the layers out (Step 1b); a tied part takes the arms' place in the request (`layers.md`)                                    |

Short of one of these, say which, and offer a bust crop through `SKILL.md`, or
the picture drawn again if you drew it. With no Gemini key, offer the bust first
too. For a user who wants the whole figure all the same, the **iki-character-loop** skill draws every part anew: a character like the picture, not the picture itself, and some fifteen to
twenty billed images. Say so before offering it.

**Needs.** `@ikijs/mcp` 0.60.0; `GEMINI_API_KEY`, since only the API request
draws the arms apart (the web app leaves them on the body, and was never tried
with a tall picture); an image tool for each thing worn on the body that is to
swing, a ribbon say (two images each; a skirt needs none). Ask for all of it at
once: one request for the layers (about US$0.40), the eyes and brows by either
way of Step 1c (without them there is no section 3), those images.

**A picture still to be drawn**: the **iki-create-image** skill's front
reference, with these sentences in place of its framing, pose and background:

> Full-body illustration, a portrait image three times as tall as it is wide,
> the whole figure from the crown to the soles inside it with background all
> round. Standing, perfectly front-facing and symmetrical, head level. BOTH ARMS
> hang in a relaxed A-pose, held clearly AWAY from the body with open background
> between each whole arm and the torso and skirt; hands open, holding nothing.
> Legs straight and slightly apart, with a clear gap of background between them
> from the hem to the shoes, feet flat. All long hair falls BEHIND the shoulders
> and arms. Close sleeves, no cape. ONE flat solid `<COLOUR>` background, no
> floor, no cast shadow.

## 1. The layers

`layers.md`'s prompt with the arms, with these changes; the rest word for word,
and no `--aspect`:

- add to the first paragraph: "Every layer is the same tall canvas as the
  picture, the whole figure from the top of the hair to the soles."
- back hair: add the torso and the arms to what it is filled in behind, name
  where its tips end on the figure ("beside the skirt"), and name an inner
  colour that shows beside the neck, to be carried on across the whole width
  behind it.
- body: "everything from the neck down to the shoes", the clothes behind each
  arm named (the jacket's side, the skirt's), and a worn part (a ribbon) "stays
  on it": it is lifted off later, where its edge can be seen.
- arms: add "No hair on or beside the arms."
- front hair: name thin locks beside the cheeks.

## 2. The cut, with its three rounds

Steps 2 to 6 with these layers and Step 1c's. Where it ends `CUT pass` and its
layers look right, use them, skip section 3 and go to 4. Nobody has got there on
a full body yet, so look hard.

Two fails to expect, both with an ordinary fix. `seeds`: a body seed on hair
that shows between the clothes and an arm (move it), or on clothes as dark as
the hair (a `bodyOnly` polygon over them, which counts for `seeds` with these
layers too). `opening`: grow the eye's box as the hint says.

Go to section 3 when the three rounds are spent, or when the cut passes and its
layers still look wrong. Ember's was given up after its first cut, which had
failed on both of the above, for how its layers looked: patches of another red
in the back hair, a piece of the lapel on each arm's top, the legs' outline left
in the back hair. One thing no landmark parts is a side lock as dark as the lash
that runs through the eye's box under the lash's wing: the cut takes it for lash
and turns Step 1c's layers down (`faceFeatures.lashes_upper`). For that alone,
take from section 3 the eyes, lashes, creases and brows, and the piece of each
side lock that lay in the eye's box: the cut lifted that piece with the lash, so
with other eyes the lock has a hole there (Ember's: 100 px, from the bangs' edge
down to the box's). `accept` for `lashes_upper` leaves the same hole. Then look
at `face.png` under the new eyes and brows.

## 3. Layers put together by a script of your own

Step 6 says a cut that ends `CUT FAIL` is not rigged, and that holds: nothing of
a failed cut is used here. The large layers come from the request, the eyes,
nose and mouth from a cut of their own that passes.

**The large layers from the request**, each scaled to the 1100 px wide canvas
first, then by the scale (about the canvas's centre) and the shift the cut
printed (`DECOMPOSITION registration`), one canvas-size PNG per role. The
request gives five, your script makes eight: `hair_back`, `body` and `face`; the
arms layer parted into `arm_L` (on the viewer's right) and `arm_R`; the front
hair trimmed to the bangs and the locks (`layers.md`, "A front hair layer that
holds more than the bangs"), then `hair_front` for the bangs and `hair_side_L`,
`hair_side_R` for the locks, each root running on some 30 px behind the bangs.
Look at each alone, enlarged, on a dark and on a light ground:

| look at                             | what Ember's had                                               | what mended it                                                                       |
| ----------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| the back hair behind the neck       | black, where the picture shows the inner colour                | the colour under it stretched up, smoothly, and none at the outer strands            |
| the back hair under the armpits     | two soft dark blots, bared when an arm lifts                   | the strands beside them copied over                                                  |
| the back hair along a sleeve        | bright hair read as a dotted line through the body's soft edge | darkened there, only where the body and the arm both hide it at rest                 |
| the front hair outside the bangs    | the back hair's outer strands a second time                    | taken out: they would move with the bangs                                            |
| the locks beside the cheeks         | drawn on down to the chest, longer than the picture's          | cut to a tip of their own, its new edge inked in the picture's line width            |
| the face under the eyes, nose, lips | nothing; a line left there shows beside the new one            | plain skin over it                                                                   |
| under the jaw                       | a stub of neck left on the face                                | taken off: the body has the whole neck                                               |
| the skin of the face and the neck   | faint vertical streaks                                         | blurred inside the lines, lit and shaded skin apart, less than would lose the blush  |
| an arm's top                        | paint over the shoulder's seam, a cut end below it             | a round about the shoulder above it; under the body the arm runs on, with an outline |

**The eyes, brows, nose and mouth from a cut of their own.** Put together a copy
of the picture where nothing touches a lash: on the picture's flat backdrop the
back hair, the arms and the body, then the request's bare face, Step 1c's six
layers laid in place on it, the picture's own nose and mouth, no hair in front,
and plain skin where the ears and the face's outline come near an eye. Cut that
copy into a folder of its own (a cut overwrites and removes role files): no
`decomposition`, the same `faceFeatures` and mouth options. Read its landmarks
again on the copy:

- no `sideHair`, no `arms`; `frontHair`, which is required, on the hair at the
  crown, clear of the forehead and the brows;
- hair samples and skin seeds only on hair and skin still there; body seeds off
  the hair, with a `bodyOnly` polygon over clothes as dark as it;
- each eye's box round the whole lash with its wing, clear of the brow.

It must end `CUT pass` with a `FACEFEATURES used` line. Where a part still reads
over its limit there, look at its layer beside the crop, and if it is right name
it in `accept` (`face-features.md`); Ember's whites and irises needed that. If
it still does not end so after three rounds, stop, tell the user the whole
figure did not work, and offer a bust crop through `SKILL.md`; ask before any
new request for it. When it does, take from it the brows, creases, eyes, irises,
lashes, nose, the lip set and the `CLOSEDMOUTH` line, and nothing else.

**Stack them all and compare with the picture before going on.** No check reads
what your script builds, so your look stands in for `stack`: list the places
over 24 levels off the picture and view each at full size, the face enlarged. A
misplaced edge or a missing piece is a fault whatever the share. Ember's stack
was that far off on 3 % of the figure's pixels, well over what `stack` allows,
nearly all of it redrawn line and shade. One piece was missing: the lash's
wings, which the picture draws over the side locks, ended behind them, as the
rig draws a side lock over the eye. Tell the user when theirs does the same.

## 4. Parts that swing by themselves

The cut lifts neither a ribbon nor a skirt off the body, so this comes after
section 2 and after section 3 alike.

**A thing worn on the body** (a ribbon, a brooch on a chain):

1. Crop the place from the body's layer, laid on the backdrop's colour, and have
   the image tool draw the same crop without the part, two images. Shift and
   scale the better one until the cloth round the part agrees.
2. Cut the part out of the body's layer along its outline, read at zoom 5 or
   more.
3. Give the body the drawing's cloth **over the whole panel the part swings
   across**, up to a seam or a fold, or faded out over some 35 px where the
   cloth is plain. A patch the shape of the ribbon left its painted shadow on
   the shirt, bare as soon as it swung.
4. Where the picture shows a line of its own there (a collar, a placket), keep
   that line and carry it on under the part. The drawing's is never quite in the
   same place, and both would show.

**A skirt that swings**: the **iki-character** skill's `skirt.md`, "Cut from a
finished body". A script paints what it hid.

## 5. Room, then the rig

A figure that leans and lifts its arms needs air: `skirt.md`, "Room". Pad last,
by one script, once every coordinate is read: `view_illustration_grid` draws any
image 1100 px wide, so on a padded layer its numbers are no longer the layer's.
Write the padded layers to a folder of their own. Step 11 takes the unpadded
ones, after section 3 with their stack in place of the picture (`lift_eye_set`
matches the face's layer to the picture it is given), and the same script pads
the eyes and covers it writes: `eyeSets` then names the padded files, not the
paths the lift printed. Of `skirt.md`'s limits, the one on all layers together
is met first: the padded canvas's pixels times the number of layers, custom
parts and Step 11's drawn eyes counted (up to four an expression). Ember's 1400
x 3420 holds 56 (her 28, a raised forearm, and every expression's eyes); before
`@ikijs/mcp` 0.62.0 it held 28 and not one more, and an older server says `total
decoded pixels exceed 134217728`. Pad what the renders need, and count before Step
11's question: offer no more expressions than still fit.

<!-- prettier-ignore -->
```jsonc
// auto_rig_from_layers, beside Step 8's own inputs
{
  "rigPlan": { "turn": { "angle": 28 }, "nod": { "angle": 18 }, "body": { "angle": 10 }, "legs": { "sway": 1 } },
  "armsBehind": ["L", "R"],
  "customParts": [
    { "id": "skirt", "path": "…", "anchor": "body", "tie": [698, 1250], "after": "body", "deformer": "bodyWarp" },
    { "id": "ribbon", "path": "…", "anchor": "body", "tie": [700, 790], "after": "body", "deformer": "bodyWarp" },
  ],
  // extraParameters, extraPhysics and bakes: the parts' own movement
}
```

- **Leave `drawnArms` out, also when the cut printed its `DRAWNARMS` line.**
  `layers.md` says to pass it, for arms drawn raised or bent. These hang, and
  without it each gets `ParamArm` and `ParamElbow`, which is what this path is
  for.
- `armsBehind` only where the picture draws the jacket over the sleeve
  (`full-body.md` Step 3 has what the arm's layer needs for it).
- `turn.angle` and `nod.angle` only where `hair_back.png` is lit, as Step 8
  says. What each field does and when to lower it: `rigPlan` in the
  **iki-character** skill's `rig-options.md`.
- The movement of a ribbon: the **iki-character** skill's `extra-channels.md`,
  "A part worn on the body"; of a skirt: `skirt.md`. Rig once without them and
  look at the figure first: a fault in a layer is easier to see on parts that
  hold still.

## 6. Look at it

Step 9's face, and then the figure, each at full size:

- **rest over the picture**, half and half, not side by side;
- **the head** at the nine corners of turn and nod, and rolled 30 both ways: the
  far ear, the locks, the neck's join;
- **the body** at ±10 on X, Y and Z, the whole canvas in the crop: feet still,
  knees not bent backwards, the waistband closed;
- **the arms** at -8 and 32, the elbows at 45 and 90: the armpit, the seam on a
  dark ground, what a lifted arm bares behind it;
- **each part of its own** at both ends, all together, and with the body
  leaning;
- **in motion**, where stiffness and a spring stuck at its limit show: the
  `turn`, `turn-nod` and `roll` sweeps with a `crop` of the whole canvas (the
  body takes a share of the head's turn), then the body leading, in the
  playground with Idle on, playing TurnAway, Bow and Swaying, by you or by the
  user.

Mend what shows in the layer's script and run everything after it again; never
in the written `.iki`.

## Reporting

Besides Step 12:

- that this path was made for one character before theirs;
- what is in the model and not in their picture, and who drew it. With section
  3's layers an image model redrew everything but the nose, which is the
  picture's, and the mouth, which is the set chosen in Step 5: close to the
  picture but not its pixels. Either way: what each layer hid, the cloth behind
  a ribbon (the image tool), what the skirt hid (your script);
- each script and what it is for, and the places where the stack differs from
  the picture;
- what the figure does not do: legs that walk; a hand that waves, unless the raised
  forearm was drawn (offer it: the **iki-character** skill's `parts.md`).
