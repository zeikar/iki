# Iki Character — a full body made of parts

The full-body path of the **iki-character-loop** skill's `whole-set.md`: a body drawn from the neck
to the shoes, one arm drawn for both sides, and a canvas grown downward to hold
them. Every step of `whole-set.md` still runs; this file says what a full body adds
to Steps 0–3.

## When

When `SKILL.md`'s "Which route" sends a full body here: the user wants a hand
that waves, has no Gemini key, or wants the whole figure of a character the
import skill's `full-figure.md` cannot take. Any other full body is split from
one picture, which looks better. A full body made of parts is a `canvasHeight`
over 1100 plus an `arm.png`. A full body also draws a pose forearm
(`forearm_pose.png`, the raised arm that makes the Wave) unless the user says no
wave. A bust never reads this file, and its flow is unchanged.

The head keeps the bust's size and place. The canvas grows downward from its
top-left corner, so the face and hair parts, their prompts and their layout
are the bust's, drawn against `reference.png` as `whole-set.md` says.

## Step 0 — The full-body reference and the canvas height

Draw `iki-char/reference.png` as `whole-set.md` Step 0 says: it stays the master.
Once it is final, a full-body picture of the user's own, both arms hanging and
the hands empty, that passes the **iki-create-image** skill's redraw list is
copied to `iki-char/reference-full.png` as a PNG, and nothing is drawn.
Otherwise write `iki-char/outfit.txt`: one sentence for what the bust cannot
show (the bottoms, socks, shoes), from the user's concept and the bust.
Street's: "Denim shorts, white socks and high-top sneakers." A restart or a
redraw reuses the file. Then run the **iki-create-image** skill's
`gen-full-reference.sh iki-char/reference.png iki-char "$(cat iki-char/outfit.txt)"`.
It draws `iki-char/reference-full.png` from it: the same character head to toe,
arms in a slight A-pose, on a 1:3 portrait. It is one more billed image. Check
it against that skill's redraw list before drawing any part. A restart reuses
it.

Then, for the pose forearm, run that skill's
`gen-wave-reference.sh iki-char/reference-full.png iki-char`. It draws
`iki-char/reference-wave.png` from the full-body reference: the same figure
with its right hand raised in a wave. It is one more billed image, and it is
what `forearm_pose.png` is drawn against and what the critic judges it by. It
shows the raised forearm itself in the character's style and the figure's
proportions: the sleeve's cuff, the skin, the line and the hand's pose, where
`arm.png`'s reference shows a hanging arm the model tends to redraw hanging, and
`reference-full.png` shows no raised forearm at all. Check it against that
skill's redraw list. When it did not come back usable, `reference-full.png`
stands in. A restart reuses it. Skip it only when the user says no wave.

**The scale.** The head keeps its size, so the figure is scaled to the head by
the face's width: s = the composed face's `w` (`layout.face.w` when set, else
the composer's 400) ÷ the reference's face width, ears included and hair
excluded, read at eye level on `reference-full.png`. The composer only fixes
the face's width and keeps the generated face's own aspect unless
`layout.face.h` is set. Street: s = 400 / 225 = 1.78.

Cross-check the reading on the reference alone, against the skull's height,
dome to chin. The dome is the skull's top under the hair, never the hair's top.
On our characters the face's width with the ears has come out near three
quarters of it: street's reference 225 : 300, bob's composed head 400 : 533. A
reading more than ~5 % off that is usually a misread (hair over the ears, or
the hair's top taken for the dome), so remeasure before trusting s. It is a
sanity check, not a required proportion: a head drawn deliberately long or
wide passes on the measurement.

**The figure.** Read four more things on `reference-full.png` now, in its
pixels: the chin's row and the soles' row, the body's width (its widest span
without the arms) and the shoulder span (the body's width at the shoulder
points, where the arms join). Save them with s in `iki-char/figure.json`,
beside `canvas.json`, where Step 2 and the critic read them:

```json
{ "s": 1.78, "chin": 375, "soles": 2050, "bodyWidth": 520, "shoulderSpan": 470 }
```

(`bodyWidth` and `shoulderSpan` above are placeholders; the keys are the
contract.) Then write a provisional `iki-char/canvas.json`:

H = composedChin + (soles − chin) × s + ~100, rounded up to even, with
`chin` and `soles` the reference's rows from `figure.json` and `composedChin`
the composed face's chin row, which starts at 661

- `composedChin` starts at 661, the default layout's chin row, the face's `top + height` with bob's
  face at `w` 400. The generated face's aspect sets its real height and the
  parts do not exist yet, so Step 2's first compose replaces 661 with the
  composed face's real chin row (`figure.json`'s `chin` stays the
  reference's).
- ~100 px is the margin under the soles.
- Street (soles y≈2050, chin y≈375 on its reference): 661 + 1675 × 1.78 +
  100 → 3744; it ran on 3742.

```json
{ "canvasHeight": 3744 }
```

A provisional value over 4096 is written as 4096: the composer refuses more,
and the measuring compose of Step 2 has to be able to run.

## Step 1 — The body, the arm and the pose forearm, against the references

Each `gen-images.sh` run attaches one `--ref`, so draw the parts in three runs:

- the face and hair parts — every part `whole-set.md` Step 1 lists but `body.png`
  — with `--ref iki-char/reference.png`, as for a bust;
- `body.png` and `arm.png`, with `--ref iki-char/reference-full.png`;
- `forearm_pose.png`, with `--ref iki-char/reference-wave.png`
  (`reference-full.png` when the wave reference did not come back usable).

Keep the one `<STYLE>` string in all three. The prompts below replace the
bust's `body.png` prompt.

- **body.png** — "A front-facing anime paper-doll body, `<STYLE>`, in the
  reference's outfit, drawn from the neck down to the shoes. Out of the collar
  rises a SLENDER, LONG neck, part of the same drawing: about one EIGHTH of the
  shoulder width, sticking up above the collar by more than its own width, its
  top cut flat (the face is drawn over it) and its side outlines flaring gently
  into the shoulders at the bottom. The neck is ONE flat, even skin-shadow tone
  a shade darker than face skin, from the cut down to the collar: NO cast
  shadow, NO V-shaped shadow, NO gradient, NO highlight. Keep the neck's side
  outlines. **NO arms**: the garment covers each shoulder out to the shoulder
  point and down to the armpit, a cap of fabric over the shoulder, with NO
  sleeve tube and NO sleeve hem; each shoulder ends in a clean, rounded outline, and the
  torso's sides are drawn complete from the armpit down, with NO gap, NO shadow
  and NO sleeve where an arm would join. **Do not draw any head, face, chin, jaw
  line or hair.** Legs straight, with a clear gap between them from the crotch
  down, feet flat. Transparent background, centered, with empty margin below the
  soles. A portrait image three times as tall as it is wide." _(Generate 2–3
  variants, each worded differently: the same prompt fired twice at once came
  back as two identical images. Open one as "an anime paper-doll body", one as
  "an anime mannequin dressed in the reference's outfit", one as "a full-length
  dress form wearing the reference's outfit, standing on two legs"; keep the
  rest. The neck is the bust's, for the bust's reason: the face slides over it,
  so its flat top has to stay hidden behind the face through the turn, the nod
  and the roll. The arms are drawn on their own and hung over the shoulders, so
  the torso must be whole where they join: a raised arm uncovers it. The arm
  piece carries the sleeve, so the torso is sleeveless and only the
  shoulder's cover is the body's. A sleeve drawn on the body stacks under the
  arm's and shows as a flap when the arm rises (street's round 1); a tank cut
  narrows the shoulders ~12 % and bares the shoulder between the armhole and
  the sleeve at a raise (round 2). The rig
  plants the legs below the hip line (under `legs.sway` it moves them from
  there, Step 3), the first row 35–75% of the way down the
  body where two legs show apart; with no gap there, it plants them halfway down
  the body, so keep the gap.)_
- **arm.png** — "One anime character's arm, `<STYLE>`, dressed as in the
  reference, drawn on its own as a paper-doll piece: the arm on the SCREEN LEFT
  of a front-facing figure, hanging relaxed. Its shoulder is at the TOP of the
  image, toward the image's RIGHT, and the arm slants down and a little to the
  LEFT to a relaxed, open hand at the bottom — a slight A-pose. The shoulder is
  drawn as a rounded sleeve cap, fully outlined, closed by its own line all the
  way round. Only the arm: NO torso, NO collar, NO head. Transparent background,
  the arm centred with margin on every side. A portrait image three times as
  tall as it is wide." _(Generate 2 variants, the second worded as "a puppet's
  arm piece". Word it as a paper doll or a puppet, never "severed", "detached"
  or "cut off": gore-adjacent wording risks a refusal. The composer makes both
  arms from it, `arm_R` as drawn and `arm_L` mirrored. The rig turns it about
  its shoulder cap's centre and bends it at an elbow 0.42 of the way down to the
  hand, so draw the whole arm, hand included, longer than it is wide. A hand
  that came out at the lower RIGHT is the other side's arm: add `"arm.png"` to
  `iki-char/mirror-parts.json` and recompose — free.)_
- **forearm_pose.png** — "The raised forearm and hand of the character's RIGHT
  arm, the one waving on the SCREEN LEFT of the reference, `<STYLE>`, drawn on
  its own as a paper-doll piece: the forearm pointing straight UP, the open
  hand at the TOP of the image with the palm toward the viewer, fingers
  together and relaxed, the THUMB at the image's RIGHT (toward the body), the
  forearm dressed as it is in the reference (its sleeve and cuff if it wears
  one, bare skin if the sleeve ends above the elbow), and at the BOTTOM a
  rounded, closed elbow end outlined all the way round by its own line. Only the forearm and the
  hand: NO upper arm, NO shoulder, NO torso, NO head. Transparent background,
  centred with margin on every side. A portrait image twice as tall as it is
  wide." _(Generate 2 variants, the second worded as "a puppet's forearm
  piece". It is drawn against `reference-wave.png` because that image shows
  the raised forearm itself in this character's style; `arm.png`'s reference
  would show a hanging arm. The composer makes both sides from it,
  `forearm_pose_R` as drawn and `forearm_pose_L` mirrored, scales it so its
  elbow end is as wide as the hanging arm's elbow and pins that end on the
  arm's elbow. A thumb at the image's LEFT is the other side's piece: add
  `"forearm_pose.png"` to `iki-char/mirror-parts.json` and recompose — free.
  An open or flat elbow end, or a sleeve, cuff or bare skin that does not match
  `arm.png`'s, is a regeneration.)_

## Step 2 — Compose the tall canvas

Pass `canvasHeight` from `iki-char/canvas.json` on every compose. Read s, the
chin and soles rows and the two widths from `iki-char/figure.json` (Step 0);
measure them again on `reference-full.png` only if the file is missing.

**The body.** Set `layout.body` in `iki-char/layout.json` before a new
character's first compose; the bust's default lands it mid-canvas. A
workdir whose `layout.body` is already set (a restart of the loop on picked
parts) keeps it and its `canvas.json` and skips this placement and the canvas
fix below: it composes with them as they are.

- `w` = `bodyWidth` × s. The body width is the reference's widest span
  without the arms: shoulder to shoulder where the arms join, or a skirt's hem
  where that is wider.
- Compose once and read, from the result's `layers`, the body's `height` and
  `composedChin`, the chin's row: the face's `top + height`, ~661 on the default layout. This
  pass only measures; skip its report, as the body is not placed yet. On
  round 1 only, with `layout.body` unset until now, it also fixes the canvas: recompute
  H = composedChin + (soles − chin) × s + ~100, rounded up to even (the
  `chin` and `soles` in parentheses are `figure.json`'s), and when it
  differs from the provisional `canvas.json`, write the new value before the
  placing compose; the canvas grows downward, so nothing else moves. Later
  rounds change `canvasHeight` only on a critic `retune`, so a tuned value is
  never overwritten. On this final H, "over 4096" is a stop: the composer's
  canvas ends at 4096 and the head's scale is fixed (the canvas grows to fit
  the figure, and the head never shrinks to fit the canvas), so report
  `ESCALATED` with H against the 4096 cap, for the orchestrator to
  tell the user, and make no placing compose. A provisional capped at 4096 can
  come out valid here: a `composedChin` measured at 600 instead of 661 gives 4039 for a
  figure that wanted 4100.
- Set `cy` so the body's top sits ~200 px above the composed chin:
  `cy = composedChin - 200 + height / 2`. That is bob's neck (209 px above his chin),
  and the bust's `body.png` note in `whole-set.md` says why. Compose again; with
  `w` unchanged the height stays the same.

**The shoulders.** On `preview.png`, read the body's span at the shoulder
points, where the arms join, against `shoulderSpan` × s. Under
~90 % is a tank cut: regenerate `body.png` (billed) with the garment over each
shoulder, not a wider `layout.body.w`, which scales the hips with it.

**The arms.** They start on their derived defaults. `w` is 0.4 of the body's
width, and each shoulder pivot hangs on the body box's shoulder corner, 0.12
of its height under its top. Read `preview.png` against `reference-full.png`
for two things:

- the shoulder line: where each arm's top meets the torso;
- the fingertips' height on the thigh, which `w` sets (the arm keeps its
  aspect).

Then tune `layout.arm_R` and `layout.arm_L` together. As with the eye pair,
they are separate keys that only default to mirror images. Leave `cx` / `cy`
unset while tuning `w`: the shoulder then stays hung on the corner. A set `cx`
or `cy` centres the arm's box, as for every other role, not its pivot: start
from the box the compose placed (`left + width / 2`, `top + height / 2` in the
result) and move from there.

**The pose forearm.** It needs no layout to start: the composer derives it
from the placed arm, scaling it so its elbow end is as wide as the arm's elbow
run and pinning that end on the arm's elbow. Tune the arms first, since the
pose forearm follows their elbow. Then read `preview-pose.png`, the switch at 1
as the rig draws it (the hanging forearm hidden below the elbow, the pose
forearm over everything), against `reference-wave.png`, for the raised hand's
height and the joint at the elbow. `preview.png` keeps the rest pose, where the
pose forearm is invisible. `cx` / `cy` centre the box as for every role, so
start from the box the compose placed. The report's pose checks, each with its
fix:

- **Pivot** (`forearm_pose_R: its elbow end is … px off arm_R's elbow`): set
  `layout.forearm_pose_R.cx` / `cy` to the values the warning names — free.
- **Width** (`… px wide, … % off arm_R's elbow run`): set
  `layout.forearm_pose_R.w` to the value named — free.
- **Length** (`its length from the elbow end to the hand …`): when the warning
  names a `w`, set it — free. Otherwise regenerate `forearm_pose.png` with the
  forearm and hand as long as the hanging arm's below its elbow. Billed.
- **An edge** (`… edge is opaque … once the arm raises`): as for any part.

**The report's full-body checks**, each fixed for free:

- **Feet cut** (`body: its bottom row is the canvas's last`): raise
  `canvasHeight` in `canvas.json` and recompose. The canvas grows downward and
  nothing else moves. Regenerate `body.png` only if the drawing itself stops
  short of the soles.
- **An arm's cap off the torso** (`arm_R: its shoulder cap reaches …`): move
  that arm's `cx` toward the body by the px the warning names. When the body
  has no paint on the pivot's row at all, move the arm's `cy` onto the
  shoulder instead.
- **An arm on the neck.** When the cap warning adds that the body is much
  narrower on the pivot's row than below it, it gives two readings: settle
  which on `preview.png`. If that row is the neck (a long neck drawn above the
  shoulders), move the arm's `cy` down by the px the shoulder line lies under
  the pivot's row (the `y` the warning names); never its `cx` inward, which
  hangs the arm from the neck. If it is the shoulders over a
  wider garment (a cloak, a flared dress), move its `cx` toward the body by the
  px it names.

## Step 3 — Rig

Add `arm_L` and `arm_R` to the layers, and `forearm_pose_L` and `forearm_pose_R`
when the compose wrote them, with everything else the compose wrote but the
previews (`preview.png`, `preview-pose.png`).

- An arm lies on the body whole. For a jacket or a chest drawn over the
  sleeves, pass `"armsBehind": ["L", "R"]` (`@ikijs/mcp` 0.56.0, checked on the
  tool's input schema): the body then hides the upper arm where it covers it.
  Draw the arm on under the body, below the shoulder too, or a lifted arm bares
  its cut end. Back hair in a bright colour behind that seam reads as a dotted
  line along the body's edge: darken it there, where both cover it at rest.
  The elbow has to hang clear of the body, since its round cap is drawn in
  front. In the loop, `armsBehind` goes into `custom-parts.json` beside
  `customParts`, where the artist finds it.
- Pass `"rigPlan": { "legs": { "sway": 1 } }`, beside the plan's other fields
  (`@ikijs/mcp` 0.58.0; `rig-options.md`'s table has the field): the hips then shift
  and sink over the planted feet as the body moves, where the figure otherwise
  bends at the waist over two posts. Render `ParamBodyAngleZ` ±10 and
  `ParamBodyAngleY` -10 with a `crop` of the whole canvas, and read the
  `RIGPLAN:` line: `clamped at 0` says the legs are not drawn apart, or that a
  very short waist has no room for it.
- A skirt that is to swing is a part of its own, not the body's: `skirt.md`
  beside this file, read when the user wants it.
- An atlas page can reach 4096 px on a side. A device whose WebGL limit is
  2048 then loads the model with those parts untextured; a limit of 4096 or
  more is near universal.
- A lossless full body runs ~6–8 MB. Put `quantizeColors: 256` in for the
  model you ship, as for a bust.

## Pitfalls

- **Judging a result on a downscaled preview.** A 3650 px canvas shrunk to fit
  a screen hides a fringe, a seam or a misplaced shoulder. Read every preview
  and render at full size, or as full-size crops of the place in question.
- **Comparing with the reference by eye.** Two pictures side by side hide a
  head a tenth too big or arms a few px too high. Scale the render so its chin
  and the face's centre land on the reference's, then overlay the two (half
  each, or flip between them) and read the differences off the overlay.
- **The pose forearm drawn with the upper arm.** The joint doubles: the upper
  arm is `arm.png`'s, and stays under the pose forearm. Draw the forearm and
  the hand only, with a closed elbow end.
- **The pose forearm's cuff longer than `arm.png`'s.** The sleeve steps at the
  elbow when the switch is on. Compare the cuff on `preview-pose.png`.
- **Arms leaked into `body.png`.** "NO arms" is a negation like "NO nose", so
  check every variant. Painted arms never move while the arms over them do.
  Hanging beside the torso, they also show as legs to the rig: it plants the
  hips at the waist. Regenerate rather than ship one.
- **Outfit drift between the two references.** The face parts come from
  `reference.png` and the body from `reference-full.png`, and the collar shows
  both. Compare the two before drawing any part, and redraw the full-body
  reference if its outfit, colours or head drifted.
- **The arm's pose must match the reference's.** `ParamArm` 0 is the pose as
  drawn, so an arm drawn straight down rests straight down on an A-pose
  figure. Pick the variant whose slant matches `reference-full.png`.
- **White clothes on an opaque part.** A part that comes back on white, with
  no transparency, has its near-white keyed to alpha by `keyWhiteToAlpha`, and
  a white shirt, sock or shoe keys out with it. Ask for transparency, and
  regenerate a part that wears white and came back opaque.
