# Iki Character — one part drawn for a picture

The model is one picture, cut into layers. Some of what a character needs is not in
that picture: a mouth that opens, eyes for an expression, the shirt behind a ribbon.
**Draw that part alone, against the picture, and put it in.** Everything the picture
already shows stays the picture's own paint: never redraw the face, the open eyes or
the bangs to fix a place on them (cut again, or a script of your own, below).

## Which part, and where its steps are

The files are the **iki-import-illustration** skill's unless a row says otherwise.

| the character needs                                 | read                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| a mouth in the picture's own style                  | `custom-mouth.md` (the bundled lip set costs nothing: offer that first)       |
| a mouth that cannot fold (a dot, a `:3`, fangs)     | "A mouth that cannot fold" below                                              |
| eyes for `squeeze`, `laugh` or `surprised`          | `expression-eyes.md`                                                          |
| hair or clothes that another part hides             | `hidden-paint.md`                                                             |
| the cloth behind a ribbon or a brooch, so it swings | `full-figure.md`, section 4; its movement: `extra-channels.md` here           |
| a skirt that swings                                 | `skirt.md` here                                                               |
| something the picture lacks (a hairpin, a hat)      | "A new part" below                                                            |
| a hand that waves                                   | "A hand that waves" below; a full body whose arms hang as layers of their own |

## Drawing it

- **Ask first.** Every image is billed and takes minutes, and the picture goes to
  the image service. A yes to one drawing does not cover another, or a retry.
- **Attach the picture** (`--ref iki-char/picture.png`; the **iki-create-image** skill)
  and name its style, hair and skin colours in the prompt as `<STYLE>`, the same words
  in every prompt: a part that ignores the reference is still held by them.
- **Ask for the part alone on a transparent background**, two variants, and pick the
  one that is nothing but the part. Say what must NOT be there, and check it: a "NO" is
  what the image model misses most.
- **Name directions in image terms** ("its tip points to the LEFT of the image").
  "The left eye" is the viewer's to one reader and the character's to another.
- **White on an opaque ground** keys out with the ground: a part that wears white has
  to come back transparent.
- **Fit it to the picture, not the picture to it.** Scale and shift the drawing until
  its lines meet the picture's, and take its colours from the paint beside it. Look at
  the join at full size, at rest and at both ends of the turn.

## A new part

A part the rig has no role for is a custom part: `customParts` in
`rig-options.md` puts it in, and `bakes` there moves it with what it hangs from.
How to measure and write those: "The bake" in the import skill's
`custom-parts.md`, with the part's own anchor in place of the back hair, and the
parameters that move that anchor (the bangs: `ParamHairSwayX`, `ParamHairSwayZ`,
and over the forehead `ParamHairFrontLift` and `ParamHairFrontLiftB`) in place of
the back hair's three swings and what they add (a `rigid` part, a hairpin
say, takes one displacement for all the points of a stop, or a rotation). Its
prompt:

> A single `<what it is>` for an anime character, `<STYLE>`, drawn alone and whole on a transparent background, in the orientation it has on the character (`<for example: hanging straight down, root at the top>`): the complete shape with NO face, NO hair around it and NO other accessory. Its root end, where it attaches, extends as a plain stretch of the same colour past the attachment point, with NO outline stroke across it and NO flat filler band.

Draw that root stretch at least a tenth of the face's width past where the part meets the anchor (its largest slide on a turn: about 40 px on a 400 px face), and keep it inside the anchor's outline by the same margin, so the part never shows a bare edge as it slides.

Put the drawing on a transparent canvas of the layers' size, where it sits on the
character, in a folder that is not the layers' own.

## A hand that waves

The picture's arm hangs; the raised forearm is a second drawing that takes its
place from the elbow up, `forearm_pose_R.png` among the layers (the arm on the
viewer's LEFT, the one the Wave motion plays; `_L` is the other and needs a
drawing only if a host will raise it). It needs an arm the rig bends at the elbow:
`arm_R.png` cut as a layer, hanging, and not given in `drawnArms`. A bust has none.
Needs `@ikijs/mcp` 0.62.0. Done once, for Ember (`corpus/ember` in the Iki repo).

1. **Draw it**, two variants, against the picture cropped to the hips (the sleeve is
   too small to copy on a whole figure). Read the cuff off the picture first:

> The attached picture is the CHARACTER. Draw ONE new piece for them: the raised forearm and hand of their RIGHT arm (the arm on the viewer's LEFT) as it looks when they wave hello, `<STYLE>`, exactly as in the attached picture, drawn on its own as a paper-doll piece: the forearm pointing straight UP, the open hand at the TOP of the image with the palm toward the viewer, fingers together and relaxed, the THUMB at the image's RIGHT. It wears the attached character's own sleeve: `<its colour and fit, then from the elbow to the wrist every trim, button and cuff, and which side each is on; bare skin if the sleeve ends above the elbow>`, then the bare hand in the same skin colour. At the BOTTOM a rounded, closed elbow end, outlined all the way round by its own line. SLENDER proportions: from the elbow end to the fingertips about five times as long as the elbow end is wide, the hand about a third of that length. Only the forearm and the hand: NO upper arm, NO shoulder, NO torso, NO head, NO hair. Transparent background, centred with margin on every side. A portrait image twice as tall as it is wide.

2. **Pick** the one with the thumb on the right, a closed round elbow end, and the
   picture's cuff. A thumb on the left is the other arm's: mirror it, if the cuff
   allows. Word it as a paper doll, never "severed" or "cut off".
3. **Put it on the elbow.** By a small script, trim the drawing and paste it on
   a transparent canvas of the layers' size, anywhere near the arm.
   `measure_layers` then says what is off: the width to scale it to (`w`), and,
   run again, where the centre of its box goes (`cx`, `cy`; the `layout.` names
   are `compose_layers_from_parts`', here they are your script's). Two runs,
   then no pivot or width warning.
4. **Its length.** A drawing comes out long: Ember's reached a fifth past her
   hanging hand, and waving in, it covered her cheek. When the length warning
   stands, or the fingertips pass the mouth, do not draw again: shorten a plain
   stretch of the sleeve between the elbow and the cuff (hers to 0.72), so the hand
   and the cuff keep their size, and measure again.
5. **Rig** with the layer beside the others, and render `ParamArmPoseR` at 0, 0.25,
   0.5, 0.75 and 1, then 1 with `ParamArmR` 14 and `ParamArmPoseAngleR` at -8 and 13. The arm swings up as one arm, the elbow is round and closed, the sleeve
   steps nowhere, and the hand stays off the face. Then play Wave.

## A hand for a bent arm

One drawn hand looks wrong at one end: hanging, a hand shows its thumb edge; on a
hip or in front of the belly, its back. When the user finds the hands stiff, or the
picture's hang with the back or the palm flat to the viewer, draw two. The hanging
one goes into `arm_R.png` in place of the picture's, the other is
`forearm_bent_R.png` (and `_L`), which the rig shows while the elbow is bent past
30°. Needs an arm the rig bends, as above, and `@ikijs/mcp` 0.63.0. Done once, for
Volt (`corpus/volt` in the Iki repo).

1. **Draw both** from one crop of the layer: a square with the hand and the whole
   cuff, on flat green, enlarged to about 1200 px, the picture beside it for the
   style. Two variants each. Ask for the same framing with the sleeve and the cuff
   unchanged line for line, and only the hand below the wrist drawn anew:
   - hanging: `turned a quarter turn about the forearm: the palm faces the thigh, the back of the hand outward; seen edge-on from the thumb side, narrow, the thumb in front pointing down along the index finger, the other fingers curled behind it; neither the flat back of the hand nor the open palm shows`;
   - bent: `relaxed, the back of the hand toward the viewer, the fingers together and gently curled`. A loose fist reads as a runner's, and stiff on a hip.
2. **Pick** ones whose cuff lies on the crop's own: a variant with another sleeve or
   framing cannot be joined.
3. **Join by a script**: key out the green, line the cuffs up to the pixel, and take
   the drawing from the middle of the cuff's hem down, on a line along the hem. The
   sleeve above stays the layer's. Mirror for the other arm if the sleeves are alike.
   Drop specks off the arm.
4. **`forearm_bent_*`** is the same arm with the second hand, on the same canvas,
   erased from a little above the elbow up.
5. **Rig**, and render `ParamElbow` at 0, 29, 31, 60 and 90: the sleeve must not move
   between 29 and 31. A motion of your own that swings an elbow keeps to one side of
   30, or the hand flickers.

## A mouth that cannot fold

A lip set opens a `:3` as an ordinary mouth and shuts it as a plain line. Done once, for
Kuro (`corpus/kuro` in the Iki repo): rig the lip set as usual, and keep the picture's
drawn mouth over it as a custom part (the mouth's own pixels lifted from the picture
onto a transparent canvas of the layers' size, where they were, on a soft-edged patch of
the face's skin that covers the shut lip set), `anchor` and `after` `lip_upper`, with an
`occlusion` by `face` on `ParamMouthOpenY` (amount 0 at 0 and 0.06, 1 at 0.1). The
character then rests on its own mouth and talks with the lips. Bake it to follow
`lip_upper` on `ParamAngleX`, `ParamAngleY`, `ParamMouthForm`, `ParamMouthWidth`,
`ParamMouthX` and `ParamMouthCorner` (Width, X and Corner are `@ikijs/mcp` 0.65.0's, and
an older rig has none).

Faded as drawn, its strokes cross the opening lips. So bake it on `ParamMouthOpenY` too,
one stop at 0.06 that lays its strokes on the lip line: a level stroke moved onto it
column by column, an upright one folded to 0.15 of its height (much less fails the
gate's `FOLDS`, which reads it on a pursed mouth too). Give the lattice enough rows to
fold the stroke's band alone and stretch the skin over and under it to its old edges, or
the lips show round it. Where the drawn mouth is much smaller than the lip set,
`patches` on the five lip parts at `ParamMouthOpenY` 0.1, 0.2 and 0.3 pull the wide end
in, less at each. The gate then fails the part's `TIE` near 0.06, which is the fold
itself; with the mouth shut it must pass on each mouth parameter alone. Render
`ParamMouthOpenY` 0 to 0.15 in steps of 0.02 to check.

Where that is more than the user wants, keep the picture's mouth as the only one (the
import skill's Step 5): exact at rest, stretched when it talks.

## Pitfalls

- **What no prompt or tool option fixes is a script of your own.** The tools hold what is true of every character; what is peculiar to this one (a coloured rim, stray specks) is yours to write. Run it on the layers, or on a part PNG with the original kept beside it under another name outside the parts dir (a part costs a drawing to get back), never on the written `.iki`. Keep each PNG's name, pixel size and transparency, change only the place at fault, and compare renders before and after. A cut writes the layers anew, so keep the script in the workdir and run it again after each one.
- **Don't commit generated character art or reference models — and don't derive art from one.** The workdir sits inside the project, so `.gitignore` is the only thing keeping it out of the repo: the `iki` repo ignores `iki-char/`; in any other project, add `iki-char/` before the first run. Keep every generated PNG and `.iki` under it — written anywhere else, they land in a commit. Never feed a licensed model's _art_ to the image model, as a reference or otherwise: the generated character then carries that character's design, which such terms forbid. `.gitignore` stops distribution, not derivation. The plugin ships the **skill and its prompts** — no art.
