# Iki Import Illustration — one picture from head to toe

A full-body picture rigged whole: the figure stands on planted feet while its
hips and knees move, its arms bend at the elbow, and a skirt or a ribbon swings
on its own. `SKILL.md` stays the path for the face; this file says what the rest
of the figure adds. "Step N" without a file name is `SKILL.md`'s.

**Made for three characters**, with the tools and with scripts written for each
picture: Ember (2026-12-24; long hair, a skirt, a ribbon), and by this file Volt
(2026-12-26; shoulder-length hair, a track jacket, shorts, both requests by the
API) and Ash (2026-12-31; short hair, bare ears, a jacket and long trousers, both
requests by the API). The order and the reasons below hold for any picture; the
numbers are Ember's unless they say otherwise, on a canvas 1100 px wide, for
scale and not as limits. Tell the user before starting that this path is new,
asks for more than a bust and may end in one, and that an image model's
redrawing may stand in for the whole visible figure (section 3), where Step 1b's
question says the layers only fill hidden areas.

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
the picture drawn again if you drew it. To a user
who wants no picture sent to Google offer the bust too: this path cannot do without
the layers.

**Needs.** `@ikijs/mcp` 0.60.0; the picture's layers from Gemini, by either way
of Step 1b (`GEMINI_API_KEY`, or the user's own hand in the web app); an image
tool for each thing worn on the body that is to swing, a ribbon say (two images
each; a skirt needs none). Ask for all of it at once: the layers (one request,
about US$0.40, or five pictures downloaded by hand), the eyes and brows by
either way of Step 1c (without them there is no section 3; by hand in the web
app they were tried on a bust only), those images.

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

**By the API request**: `layers.md`'s prompt with the arms, with these changes; the
rest word for word, and no `--aspect`:

- add to the first paragraph: "Every layer is the same tall canvas as the
  picture, the whole figure from the top of the hair to the soles."
- back hair: add the torso and the arms to what it is filled in behind, name
  where its tips end on the figure ("beside the skirt"), and name an inner
  colour that shows beside the neck, to be carried on across the whole width
  behind it.
- body: "everything from the neck down to the shoes", the clothes behind each
  arm named (the jacket's side, the skirt's), and a worn part (a ribbon) "stays
  on it": it is lifted off later, where its edge can be seen.
- arms: add "No hair on or beside the arms." Where the sleeve and the shoulder
  are one cloth or its panels run on to the collar, name the drawn line the arm
  is to start at, in the same words here and in the body's layer.
- front hair: name thin locks beside the cheeks.
- ears: where the picture shows them, a layer of their own as `layers.md` has it,
  with an earring named as part of it. Ash's came back at about 65 x 96 px each,
  whole but for their roots (section 3). Hidden by the hair, they stay on the face.

**By the user's hand in the web app** (`layers.md`, "the web app, by hand"): the same
pattern with five layers, all in one message. Ember's came back whole and in place,
the front hair with less of the back hair in it than the request's; the ears apart
were not tried this way. The second line of every prompt becomes:

> Keep the exact canvas size, position and scale of the original picture: a tall `<1:3>` portrait, `<724 x 2172>`. Everything outside this layer is empty, transparent canvas. Do not re-center, enlarge, crop or restyle.

and the layers are:

| Save as          | `<LAYER>`                                                                                                            | `<COMPLETE>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hair_back.png`  | the back hair of this character                                                                                      | Paint the back hair complete, as one solid shape with no hole, also where the face, neck, bangs, torso and arms hide it, and no longer or wider than in the picture. Paint the `<COLOUR>` hair as evenly lit hair with highlights from its outline inward until close to the middle of the head, with no dark hollow. `<Below the ears the inside of the hair is INNER COLOUR: carry the INNER COLOUR strands on across the whole width behind the neck, torso and arms, down to the tips beside the skirt.>` No face, no body, no arms, no bangs.                                     |
| `body.png`       | the body of this character without the two arms (neck, shoulders, clothes, legs and shoes)                           | Paint the body complete, also where the hair and the arms hide it: `<the sides of the jacket and the skirt>` behind each arm. End each shoulder in a smooth rounded edge where the sleeve was attached. `<The red ribbon stays on.>` Keep the visible neck as drawn. It does not stop at the jaw: draw it as a tall column that goes on up behind the face to eye height, both outlines unbroken and leaning gently outward to a flat top, all of it in the shade from under the chin. Only a neck: no cheeks, no jaw line, no notch. No arms, no sleeves, no hands, no head, no hair. |
| `arms.png`       | the two arms of this character, both together                                                                        | Each arm is whole with its sleeve and its hand, one piece from the shoulder joint to the fingertips, in exactly the pose and place of the picture. End the top of each arm in a rounded shoulder cap that goes on a little under the body's shoulder. Paint each arm complete, also where the hair or the body hides it. No torso, no head, no hair on or beside the arms.                                                                                                                                                                                                             |
| `face.png`       | the bare face of this character with both ears                                                                       | Paint the skin complete, also the forehead and temples the bangs hide. Keep the cheek blush. The face stays small and in its place near the top of the tall canvas. No eyes, no eyebrows, no nose, no mouth, no hair, no neck.                                                                                                                                                                                                                                                                                                                                                         |
| `hair_front.png` | the front hair of this character (the bangs`<, and the long thin locks in front of the ears and beside the cheeks>`) | Keep each strand from its root at the parting near the crown to its tip exactly as drawn. The hair stays small and in its place near the top of the tall canvas. Leave the head outline to the back hair. No face or body.                                                                                                                                                                                                                                                                                                                                                             |

## 2. The cut, with its three rounds

Steps 2 to 6 with these layers and Step 1c's. Where it ends `CUT pass` and its
layers look right, use them, skip section 3 and go to 4. No full body has got
there yet, so look hard, on a dark ground too: the second figure's second cut
passed, and its large layers still had the backdrop's yellow along every edge, a
forehead in two skin tones, and the cut's own lines across the back hair.

Two fails to expect, both with an ordinary fix. `seeds`: a body seed on hair
that shows between the clothes and an arm (move it), or on clothes as dark as
the hair (a `bodyOnly` polygon over them, which counts for `seeds` with these
layers too). `opening`: grow the eye's box as the hint says.

Go to section 3 when the three rounds are spent, or when the cut passes and its
layers still look wrong.

A cut that passes may still save half of section 3. Where it passes with
`FACEFEATURES not used`, look at the layers its checks name beside the crop, and
if they are right name them in `accept` and cut again, as one of the rounds (the
second figure's whites). Where it passes with `FACEFEATURES used`, look at the
eyes, brows, nose and mouth by themselves: if they are right, only the large
layers come from section 3, and not its cut of a copy.

Ember's was given up after its first cut, which had failed on `seeds` and
`opening`, for how its layers looked: patches of another red in the back hair, a
piece of the lapel on each arm's top, the legs' outline left in the back hair.
One thing no landmark parts is a side lock as dark as the lash that runs through
the eye's box under the lash's wing: the cut takes it for lash and turns Step
1c's layers down (`faceFeatures.lashes_upper`). For that alone, take from
section 3 the eyes, lashes, creases and brows, and the piece of each side lock
that lay in the eye's box: the cut lifted that piece with the lash, so with
other eyes the lock has a hole there (Ember's: 100 px, from the bangs' edge down
to the box's). `accept` for `lashes_upper` leaves the same hole. Then look at
`face.png` under the new eyes and brows.

## 3. Layers put together by a script of your own

Step 6 says a cut that ends `CUT FAIL` is not rigged, and that holds: nothing of
a failed cut is used here. The large layers come from section 1, the eyes,
nose and mouth from section 2's cut if it passed and they are right in it, else
from a cut of their own that passes.

**The large layers from section 1**, each scaled to the 1100 px wide canvas
first, then by the scale (about the canvas's centre) and the shift the cut
printed (`DECOMPOSITION registration`), one canvas-size PNG per role (from the web
app's, clear the star at the bottom right first): `hair_back`, `body` and `face`;
the arms layer parted into `arm_L` (on the viewer's right) and `arm_R`, and the
ears' into `ear_L` and `ear_R` the same way; the front hair trimmed to the bangs
and the locks (`layers.md`, "A front hair layer that holds more than the
bangs"), then `hair_front` for the bangs and `hair_side_L`, `hair_side_R` for
the locks, each root running on some 30 px behind the bangs. Look at each alone,
enlarged, on a dark and on a light ground:

| look at                                            | what they had                                                                                                  | what mended it                                                                                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the back hair behind the neck                      | black, where the picture shows the inner colour                                                                | the colour under it stretched up, smoothly, and none at the outer strands                                                                                               |
| the back hair under the armpits                    | two soft dark blots, bared when an arm lifts                                                                   | the strands beside them copied over                                                                                                                                     |
| the back hair along a sleeve                       | bright hair read as a dotted line through the body's soft edge                                                 | darkened there, only where the body and the arm both hide it at rest                                                                                                    |
| the front hair outside the bangs                   | the back hair's outer strands a second time                                                                    | taken out: they would move with the bangs                                                                                                                               |
| the locks beside the cheeks                        | drawn on down to the chest, longer than the picture's                                                          | cut to a tip of their own, its new edge inked in the picture's line width                                                                                               |
| the face under the eyes, nose, lips                | nothing; a line left there shows beside the new one                                                            | plain skin over it                                                                                                                                                      |
| under the jaw                                      | a stub of neck left on the face                                                                                | taken off: the body has the whole neck                                                                                                                                  |
| the skin of the face and the neck                  | faint vertical streaks                                                                                         | blurred inside the lines, lit and shaded skin apart, less than would lose the blush                                                                                     |
| an arm's top                                       | paint over the shoulder's seam, a cut end below it                                                             | a round about the shoulder above it; under the body the arm runs on, with an outline                                                                                    |
| the body's shoulder (web app)                      | a short sleeve left on it, whose round end shows over the arm                                                  | cut off along the sleeve's seam, the seam kept, with the arms behind the body                                                                                           |
| the back hair where a second colour falls in front | none of it: the drawing had the blue strands on the front hair only                                            | the picture's own strands laid over it, where they show                                                                                                                 |
| the seam between the bangs and a lock              | cut straight across the hair: a step in every strand and line of light on a turn                               | the seam led along a drawn strand line, and crossing the hair only where the lock is narrow or a clip hides it; what runs on behind the bangs in the hair's flat colour |
| an arm beside the chest                            | ended at the chest's edge: a hairline of backdrop at rest                                                      | with `armsBehind`, run on under the body, painted only where the body covers it at rest, or it shows past the shoulder                                                  |
| the neck behind the face                           | the face's own shape with its jaw line; or whole but nearly straight, or up to the forehead                    | `layers.md`: "The neck's join under the jaw", "A neck too tall or too straight behind the face"                                                                         |
| an ear's root                                      | cut at the cheek's line, so a gap opens there on a turn; no check reads what your script makes                 | plain skin, and the lobe's outline with it, carried on some 20 px in under the cheek                                                                                    |
| the hair the bangs hide beside a temple            | with short hair over a shaved side, the two colours meeting in a straight edge, bare on a turn                 | locks drawn over the darker one in the picture's line and shade, only where the rest pose hides them                                                                    |
| the back hair behind an ear                        | a notch the ear's shape, its corner bare on a turn                                                             | its outline led on behind the ear in one curve down to the nape                                                                                                         |
| the body's shoulder, with `armsBehind`             | a sharp corner that stands out past a lifted arm                                                               | the corner taken off in a round, and the same paint put on the arm under it                                                                                             |
| the face's tone                                    | paler than the picture's                                                                                       | multiplied to it, channel by channel, read on flat skin                                                                                                                 |
| a hard ornament on the hair (a hair clip)          | in the front hair, so the turn swelled it to 1.5 times its area on one side and shrank it to 0.65 on the other | a part of its own (section 4)                                                                                                                                           |

**The eyes, brows, nose and mouth from a cut of their own**, only where section
2's did not pass or they are not right in it. Put together a copy of the picture
where nothing touches a lash: on the picture's flat backdrop the back hair, the
arms and the body, then section 1's bare face, Step 1c's six layers laid in
place on it, the picture's own nose and mouth, no hair in front, and plain skin
where the ears and the face's outline come near an eye. Cut that copy into a
folder of its own (a cut overwrites and removes role files): no `decomposition`,
the same `faceFeatures` and mouth options. Read its landmarks again on the copy:

- no `sideHair`, no `arms`; `frontHair`, which is required, on the hair at the
  crown, clear of the forehead and the brows;
- hair samples and skin seeds only on hair and skin still there; body seeds off
  the hair, with a `bodyOnly` polygon over clothes as dark as it;
- each eye's box round the whole lash with its wing, clear of the brow.

It must end `CUT pass` with a `FACEFEATURES used` line. Where a part still reads
over its limit there, look at its layer beside the crop, and if it is right name
it in `accept` (`face-features.md`); Ember's whites and irises and Ash's irises
needed that. If it still does not end so after three rounds, stop, tell the user
the whole figure did not work, and offer a bust crop through `SKILL.md`; ask
before any new request for it. When it does, take from it the brows, creases,
eyes, irises, lashes, nose, the lip set and the `CLOSEDMOUTH` and `DETAILLAYERS`
lines, and nothing else.

**Stack them all and compare with the picture before going on.** No check reads
what your script builds, so your look stands in for `stack`: list the places
over 24 levels off the picture and view each at full size, the face enlarged. A
misplaced edge or a missing piece is a fault whatever the share. Ember's stack
was that far off on 3 % of the figure's pixels, the second figure's on 14 % and
Ash's on 5 %, well over what `stack` allows, nearly all of it redrawn line and
shade (a drawing sharper than the picture differs along every line). One piece of Ember's
was missing: the lash's wings, which the picture draws over the side locks,
ended behind them, as the rig draws a side lock over the eye. Tell the user when
theirs does the same.

## 4. Parts of their own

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

**A hard ornament on the hair** (a hair clip): cut it out along its outline, and
paint hair where it was (the second figure's from section 1's back hair, which
had the crown without it; with no such layer, from the image tool's drawing
without the clip, as for a ribbon). It is a `customParts` entry with `rigid:
true`, `anchor` and `after` the hair it sits on (the field: the
**iki-character** skill's `rig-options.md`). Bake it by the steps of
`custom-parts.md`, "The bake", with other numbers: probe that hair at the `tie`
and round it, on the turn, the nod, the roll and that hair's own sway (the
bangs: `ParamHairSwayX`, `ParamHairSwayZ`, and `ParamHairFrontLift` and
`ParamHairFrontLiftB`, which move the hair over the forehead alone: where the
probe reads 0 they need no target), and give each stop the tie's own
displacement and the hair's tilt there as a rotation about the tie. Where the
hair shears more than it turns, hold the tilt back: the second figure's was held
to 8° on the turn and left out on the sway. On the far side of the turn check
that no tip passes the head's outline; its shift there was cut to 0.78. Every
line of the gate must pass but `EXPOSED`, which counts the hair painted under
the clip and failed on the second figure with nothing wrong to see: look, and
report it, as `custom-parts.md` says for a part cut from a picture.

**A skirt that swings**: the **iki-character** skill's `skirt.md`, "The two
layers". A script paints what it hid.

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
  "rigPlan": { "body": { "angle": 10 }, "legs": { "sway": 1 } },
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
  (`@ikijs/mcp` 0.56.0): the
  body then hides the upper arm where it covers it. The arm's layer has to run on
  under the body, below the shoulder too, or a lifted arm bares its cut end, and
  the elbow has to hang clear of the body, since its round cap is drawn in front.
- The default projected turn and nod need lit back hair as Step 8 says.
  Use `"turn": { "angle": 0 }` for parallax when the backing is missing. What each field does and when to lower it: `rigPlan` in the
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
  dark ground, what a lifted arm bares behind it, and the hands, hanging and on
  the hips (stiff ones: the **iki-character** skill's `parts.md`, "A hand for a
  bent arm");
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

- that this path was made for three characters before theirs;
- what is in the model and not in their picture, and who drew it. With section
  3's layers an image model redrew everything but the nose, which is the
  picture's, and the mouth, which is the set chosen in Step 5: close to the
  picture but not its pixels. Either way: what each layer hid, the cloth behind
  a ribbon (the image tool), what the skirt hid (your script);
- each script and what it is for, and the places where the stack differs from
  the picture;
- what the figure does not do: legs that walk; a hand that waves, unless the raised
  forearm was drawn (offer it: the **iki-character** skill's `parts.md`).
