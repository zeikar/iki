# Auto-rig design

`generateIkiFromLayerSet` (`src/auto-rig/`) turns role-named layers into a
rigged `.iki`. This note is the model behind it; the code comments say why
each constant is what it is.

| Module                | Job                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`            | the public shapes: `LayerInput`, `TurnTargets`, `TurnSolveReport`, …                                                                                           |
| `profile.ts`          | the defaults (our own: the head's picked by eye, the body's provisional)                                                                                       |
| `rig-plan.ts`         | the rig plan: its field catalog, `RigPlanError`, the echo (`RigPlanReport`)                                                                                    |
| `roles.ts`            | the role table (draw order, family) and `parseLayerRoles`                                                                                                      |
| `layout.ts`           | boxes, rounding, grid meshes                                                                                                                                   |
| `head.ts`             | the head's frame read off the layers: axis, eye row, chin, head unit, neck, jaw cut; the crown's ellipse                                                       |
| `face-mesh.ts`        | the face plate's mesh: a head island and, under the jaw, a neck island                                                                                         |
| `body.ts`             | the body warp: the hips, a weight field planted under them, its six 1D grid warps                                                                              |
| `torso.ts`            | the torso's turn as a projected rotation (`body.angle`): the chest's depth and width off the layers, its travel, the angle held short of a fold                |
| `legs.ts`             | the standing legs (`legs.sway`): the hips' poses over planted feet, how far each point goes with them                                                          |
| `arms.ts`             | the arms: shoulder and elbow off the runs; elbow cap, upper arm and forearm cut from one crop; a drawn arm                                                     |
| `forearm-bent.ts`     | the bent forearm: a second drawing of the forearm that takes the hanging one's place as the elbow bends                                                        |
| `forearm-pose.ts`     | the pose forearm: a second, raised forearm: the raise that brings it in at the elbow, its rock about it                                                        |
| `mouth.ts`            | the lip set shut: the opening read off its alpha, the seam, the fold, the shared frame, the anchor                                                             |
| `mouth-shape.ts`      | the lip set open: the shapes by MouthOpen, MouthForm, MouthWidth, MouthX and MouthCorner, the interior's mesh, the chin                                        |
| `fields.ts`           | one displacement field per family, off the profile                                                                                                             |
| `projection.ts`       | the turn and the nod as a projected rotation (`turn.angle`, `nod.angle`): the head measured off the layers, each surface's travel round it                     |
| `nod-layer.ts`        | the two-axis correction on a projected head and the eased nod on either side of level                                                                          |
| `grid.ts`             | warp lattices, the AngleX × AngleY bake, and landing a point the engine's way                                                                                  |
| `solve.ts`            | the profile in this head's pixels; fitting the cues; room, clamps, refusals; report                                                                            |
| `context.ts`          | what the solve reads off the layers; the lander that reads a rig back as drawn                                                                                 |
| `checks.ts`           | input checks: a malformed layer throws, a malformed turn option `TurnTargetError`, `extraParameters` `ExtraParameterError`, `extraPhysics` `ExtraPhysicsError` |
| `patches.ts`          | the rig patch layer: `displace` ops replayed onto the generated rig's keyform stops                                                                            |
| `custom-parts.ts`     | the `customParts` input: checked before any rigging, built as plain unrigged parts                                                                             |
| `bakes.ts`            | the `bakes` input: parsed and checked, then written as warps on the custom parts and the hair and body; `rigidResidual`                                        |
| `eye-sets.ts`         | the `eyeSets` input: checked before any rigging, built as the parts a drawn expression's eyes are                                                              |
| `extra-animations.ts` | the `extraExpressions`, `extraMotions` and `extraLoops` inputs: run through the format, checked, merged into the default animations, `ExtraAnimationError`     |
| `chain.ts`            | a matrix deformer's world affine at a pose, in closed form, from the emitted deformers alone                                                                   |
| `drivers.ts`          | everything but the turn: blink fold, gaze, brows, mouth, the bangs' sway, roll hang                                                                            |
| `hair.ts`             | how the hair moves behind the head: its springs, tuned to the drawn length, and the shapes they draw                                                           |
| `animations.ts`       | the default expressions, motions and loops, each described; filtered to the declared parameters                                                                |
| `generate.ts`         | assembly: parts, meshes, deformers, parameters, physics, expressions, motions, loops                                                                           |

## Working on the rig

- Defaults are our own values, picked by eye and blind A/B on our own
  characters. Never take values, names or fixtures from third-party sample
  models.
- Per-character judgement (where a part sits, what to cut) is the rigging
  agent's, by the core rule in [`CLAUDE.md`](../../CLAUDE.md): here that means
  the pipeline's inputs (layout, `rigPlan`, `patches`, `customParts`, the cut's
  landmarks) and measured reports, or a script of the agent's own.
- Before recommending a look change, render the candidates on every `corpus/`
  character on one sheet and judge turns as motion (`render_poses` sweeps),
  not stills. Offer the user a few clearly different variants: a ±30 %
  strength sweep of a subtle motion reads alike, a change of shape does not.
  A character that looks off under a rule that suits the rest may have
  outlier art. To render one plan field's candidates and read what moved,
  use `render_rig_plan_ladder` (`@ikijs/mcp`): it rigs the field at each value
  into a directory of its own, side by side, with the measured displacements.
- A look found by tuning one character enters the rig as a quantity measured
  off the layers (`fitCrown`'s ellipse) plus an opt-in plan field whose
  default rigs the same bytes (`hair.surface`), never as constants taken from
  the character it was tuned on.
- Change this note in the same commit as the behaviour it describes.

## The model: the default rig

Without a plan the head turns 34° to each side, 22° down and 19.36° up.
[The projected turn](#the-projected-turn) and [the projected nod](#the-projected-nod)
share a head measured from the layers. Its outline holds over the crown, the
features round the face, and the jaw opens over the shaded neck looking up.
The torso follows the head a little (see The body). A roll turns about the chin.
Lengths below use the head unit `hh`, the distance from the eye row to the chin
tip at rest.

Set `turn.angle` to 0 to use the profile's parallax and nod. Set just
`nod.angle` to 0 to keep the projected turn with the profile's nod. This
choice is made when rigging. A saved model keeps its baked motion.

### The profile and the parallax option

`profile.ts` derives the travel of the parallax rig and the values shared by
both modes from `PROFILE_VALUES`. The tables in this section describe the
profile. The projection sections below cover the fields it replaces.

**How the values were picked.** By eye, on two of our own characters (Bob, then
the playground's hero, and a long-haired one), in 2026-10. Each value's candidates
were round numbers on a coarse grid; one value changed at a time from a middle
set, rendered at the turn, nod, tilt and expression extremes, and the
candidates were compared with their columns shuffled — by a fresh agent that
was told nothing about them, and by us. The picked set was then compared
blind against the previous defaults, and one refinement round (the nose's
depth and the eyes' foreshortening) beat both. The two ear values were picked
again in 2026-11, by us on the twin-tailed character's turn in motion, among
the far ear a third, a half and wholly under the face. A half was picked:
`earFar` 0, with `earFore` 0.1 the narrowing that candidate was drawn with.
Before, the ear only narrowed a little, its outer edge moving half the slide.
How much of an ear goes under is the head's slide over the ear's width, so a
half is for an ear of the default layout's size; a narrower ear goes further
under, and so does one whose outer half the hair covers. `turn.farEar` tunes
`earFar` per character.

`backShare` was picked again in 2026-11 on the twin-tailed character. At 0.1,
against the turn, the head's shell stood nearly still: on the turn the front
hair's held top lagged its strands over the face, which kinked them, and
looking down the bangs dropped inside a crown that stayed, so the head grew
taller. Three candidates were rendered in motion — the shell still, following
by about a third of the plate's motion, and by about two thirds — and judged by
the user and by two fresh agents told nothing about them. The agents ranked
the still shell and the two-thirds one in opposite orders (two thirds lets
the tails outrun the ears and flattens the depth between face, bangs and
shell; still, the head stretches on the nod) and both put the third in the
first place or level with it. 0.3, with the head on both axes, is that
candidate.

`hairCrown` was picked by the owner by eye in 2026-12, on the whole corpus;
the plan's `hair.crown` tunes it per character.
The front hair's crown turned as the cap's top row, so the whole front hair
slid with the face as one sheet over the back hair: on the hero at
`ParamAngleX` 30 its top turned 26.8 px against the back hair's 11.9. A ladder
was rendered on all nine corpus entries (stills at the turn and nod stops and
corners, turn and turn-nod sweeps on the hero, stella and mint) and shown
blind: A the front hair as it was (`hairCrown` 1); B 0.5 and C 0, both graded
from the hair's top row to the eyes' end row; D 0 over the crown alone, to the
cap's top row, the bangs over the forehead as before. The owner said of D that
it "looks better than today" and of C that it "bends slightly" (the strands
between the crown and the fringe), and asked for a value between 0.5 and 0,
not the crown held to the back hair entirely: one more row, 0.25 to the eyes'
end row, was rendered and picked. A second reader, an image model shown the
same sheets and sweep frames blind, ranked C the most attached, with a mild
visible bend through the strands' middle, A the most like a sheet sliding with
the face, and could not tell B from D. The grade replaces the crown turning
as the cap's top row. It is not the held top that `backShare` 0.1 left, a top
held by one edge's bound over a shell that stood nearly still, which kinked
the strands: every row's turn over the back hair's is scaled by one factor
that falls evenly with height, the shell follows the head at 0.3, and the cap
keeps its bound. On the hero's centre column at 0.08, 0.3, 0.5, 0.7 and 0.92
of the front hair's height the turn at 30 reads 17.0 / 20.7 / 24.1 / 29.9 /
29.2 px (26.8 / 26.8 / 27.0 / 29.9 / 29.2 before), the face's 27.1 and the
back hair's 11.9 unchanged; the nod does not change.

| Value        | Rule                                                                                                                                                                                                                                                       | Picked |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `slide`      | AngleX ±30: the face plate translates this far, hh                                                                                                                                                                                                         | 0.12   |
| `lead`       | the chin's lead over the plate, hh                                                                                                                                                                                                                         | 0.10   |
| `noseDepth`  | the nose leads the plate by this multiple of the change in eye spacing                                                                                                                                                                                     | 2      |
| `hairFollow` | the front hair rides the face at this share of its slide, from the grade's end row down                                                                                                                                                                    | 1      |
| `hairCrown`  | at its top row the front hair keeps this share of its ride over the back hair's turn, easing evenly to the whole of it at the end row (the lowest vertex row at or above the higher eye's top and the irises' top); the default of the plan's `hair.crown` | 0.25   |
| `fore`       | the far eye narrows to 1 − fore and leads by (1 − fore / 2) × lead, the near eye widens to 1 + fore / 4                                                                                                                                                    | 0.2    |
| `backShare`  | the back hair takes this share of the plate's turn and the outline follows this share of the forehead's nod. Looking down, the nape lifts by that same amount                                                                                              | 0.3    |
| `earFar`     | the far ear's outer edge moves this share of the slide: at 0 it holds and the head slides over the ear (the near ear rides the head)                                                                                                                       | 0      |
| `earFore`    | the far ear narrows to 1 − earFore, about its outer edge                                                                                                                                                                                                   | 0.1    |
| `nodDown`    | AngleY −30: the plate's top drops this far, hh                                                                                                                                                                                                             | 0.18   |
| `nodUp`      | AngleY +30: the plate's top rises this far, hh                                                                                                                                                                                                             | 0.10   |
| `nodLead`    | feature depth beyond the common nod, hh, multiplied by `noseDepth` for the nose                                                                                                                                                                            | 0.06   |
| `chinShare`  | looking down, the chin drops this share of the plate's top                                                                                                                                                                                                 | 0.75   |
| `rollDeg`    | AngleZ ±30 rolls the head this many degrees about the chin                                                                                                                                                                                                 | 14     |
| `gaze`       | the iris travels this many iris widths sideways, half as far up and down                                                                                                                                                                                   | 0.2    |
| `blink`      | the upper lid comes down this share of the eye's height at the eye's ends (its middle lands lower)                                                                                                                                                         | 0.6    |
| `mouthOpen`  | a single mouth drawing opens to this height over its rest width                                                                                                                                                                                            | 0.8    |
| `mouthWiden` | a single mouth drawing or the closed/open pair widens to this much of its width open (the lip set opens at its drawn width)                                                                                                                                | 1.2    |
| `brow`       | a brow raises and lowers this far, hh                                                                                                                                                                                                                      | 0.15   |
| `breath`     | a breath lifts the shoulders this far, hh, and the head two thirds of it                                                                                                                                                                                   | 0.03   |
| `sway`       | a tip of the bangs or a lock travels this far at full sway (±20), hh                                                                                                                                                                                       | 0.24   |
| `blushRest`  | at Cheek 0 the blush shows at this opacity, at Cheek 1 as drawn (picked with the expressions, below)                                                                                                                                                       | 0.4    |

The plate keeps its width on the turn (but for a forehead thinly covered by
the bangs, see The plate, the neck and the ears). The mouth stays level
and narrows to 92% of its width on a full turn. Both eyes shorten to 94%
of their height about their centres on a full nod.

**The parallax turn.** At AngleX ±30, along the turn
(far = the side the face turns toward), each region moves this far over the
torso under the chin, which the body's follow carries a further 0.03 hh with
the head:

| Region               | Moves (hh)                                                                                                                                                                                                                                                                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| face plate           | 0.12                                                                                                                                                                                                                                                                                            | translates; its width holds, but for the far side of a forehead the bangs only just cover (The plate, the neck and the ears)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| chin tip             | 0.22                                                                                                                                                                                                                                                                                            | leads the plate from the mouth row down (smoothstep)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| eyes far / near      | 0.21 / 0.33                                                                                                                                                                                                                                                                                     | each foreshortened about its own centre: 0.8 / 1.1 of its width                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| brows far / near     | 0.21 / 0.33                                                                                                                                                                                                                                                                                     | at the eyes' depth                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| nose                 | 0.36                                                                                                                                                                                                                                                                                            | its tip swings a further 6° to the far side about the bridge top                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| mouth                | 0.27                                                                                                                                                                                                                                                                                            | at the eyes' depth, level, its width held                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ears                 | far 0× the plate at its outer edge (it holds); near 1× at its widest reach                                                                                                                                                                                                                      | behind the face: the far one holds its outer edge while the head slides over it, about half of it under the cheek at a full turn for an ear of the default layout's size (a narrower ear goes further under), and narrows about that edge to 0.9 of its width (1 − earFore) where the head leaves it room (less where it does not, never wider), its root never moving further than the head moves there; the near one's root rides the head, so it widens a little rather than sliding out from behind it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| front hair           | 1 × the plate over the face from the grade's end row down, 0.25 of its ride over the back hair's turn at the hair's top; the back hair's 0.036 at the outline it draws, more on each row where the back hair paints behind that edge through every turn and nod, up to its follow over the face | eased evenly between the eyes' outer corners and the outline; over the far eye, on the eye's rows, as far as that eye's corner goes; its crown (above the plate's top) turns as the cap's top row, the first vertex row at or below the plate's top, column by column, and the crown's sides hold where that row's edges hold; the whole of it is then graded: from the end row (the lowest vertex row at or above the higher eye's top and the irises' top, the hair's last row where it ends higher) up to the hair's top row each row blends once more toward the back hair's own turn, by 0.75 times the row's weight (1 at the top row, 0 at the end row and under it, even between), so the top row keeps `hairCrown` of its ride over the back hair's turn and no row's motion over the back hair's is scaled by anything but that one factor; a blend toward the back hair's motion moves an edge toward a point that lies in every interval, so the bound below holds. The crown binds nothing of its own: where the back hair above and beside it is thinner than its slide, its top edge turns past it and draws the head's top outline itself. On its cap (its rows above the far eye's), the turn — alone or with the nod and the roll — never puts the outer edge further outside the back hair painted behind it than the nod alone puts it. Where the nod alone keeps it inside, the edge never leaves the back hair. The nod follows the arc described below. A cap row whose back hair at rest leaves its edge's own pixel bare draws the outline itself and is not bound (in a cell it shares with a blended row it eases toward the back hair's motion). Under a blended cap row at or below the plate's top the blend ramps out evenly in distance, bound rows or not, to nothing at the first vertex row at or below the eyes' top (where the far eye's lead is whole; stepped up while it lies under the irises' top, never past the row under the cap's last; the mesh gains rows there, inside its box, where it had fewer than three), and no cap row blends less than the one under it. The blend is per vertex column: it holds a cap row's bound edges, and in toward the axis it falls as fast as each cell can lean (no cell's width at a full turn changing by more than a quarter of its rest width beyond today's and the cut's), so the bangs over the face keep riding the face. |
| side locks           | as the front hair (graded above its end row), down to the row where the lock first shows under the bangs; below it, the plate's                                                                                                                                                                 | `hair_side_*`: eased from the one to the other over 0.2 hh by row alone, a shear; from there down the lock keeps its width (see The side locks)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| back hair            | 0.036                                                                                                                                                                                                                                                                                           | the head's shell follows the head, 0.3 of the plate's slide: the face still moves in front of it, and the front hair's held edges move with it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| neck (under the jaw) | 0                                                                                                                                                                                                                                                                                               | the chin slides over it; the chin's shade on it slides with the chin (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| torso                | 0.03 at the chest (`bodyFollowX` × BodyAngleX's slide)                                                                                                                                                                                                                                          | the body warp's follow, easing to nothing at the hips: the legs stay planted (`legs.sway` moves the hips too)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The near eye travels 1.2 × `lead` farther than the far eye. Each brow
travels with its eye. The mouth takes the mean of the two shifts. The
chin's lead eases in from the cheek row (halfway from eyes to chin),
so the jaw starts turning above the lip even on a short chin.

Between the two full turns, `angleArc` fits a quadratic through the left,
rest and right displacements of each eye and brow point. With `t = AngleX / 30`
and signed end displacements `L` and `R`, the displacement is
`t × (R − L) / 2 + t² × (R + L) / 2`. The pair slides evenly. Its spacing
changes by a quarter of the full amount at 15°, as does the narrowing of
the mouth. This keeps the two eyes from exchanging speeds abruptly at rest.
The renderer interpolates between samples. The small slope changes show
up as a nonzero `pop` on the 1° sweep.

In December 2026 we compared nine views of each corpus entry and
turn-nod sweeps of Stella, Twin and Mint against a drawn rotation study
of Stella. Increasing the plate's slide to 0.18 shifted the whole head and
flipped a face triangle on Twin's decomposition. Increasing the chin's
lead to 0.15 pulled the jaw farther over the neck. Keeping the far eye
and chin tip on their old paths gave a clearer turn without costing room
at the temple or neck.

A second comparison used the decomposed Twin, Stella and Wave. In blind
pairs across a turn-nod sweep the near eye looked less stretched at 1.05
of its rest width. A `turn.eyeForeshorten` ladder on that candidate favoured
1 over 1.25 on all three, preserving a rounder far iris. We kept the far
eye's earlier travel to leave space by the side locks. The three pictures
also read better with `hair.follow` 1.65 in their parallax rigs. The
stronger follow could pull other hair past its backing, so the shared
default stays at 1.

**The nod.** At AngleY −30 / +30, down / up in hh, the centre of the
forehead travels 0.18 / 0.10 and the chin 0.135 / 0.15. The centreline
interpolates linearly between them. Across a row the sides trail the centre
by `cheekLag` (0.04 / 0.14). The weight is a smoothstep from the axis to
the widest half-width of the head without ears. Looking up, use the mean
of that weight and its square. This keeps the lag at the ears while
softening the jaw less near its tip.
The ears take that same field. The neck stays under the jaw.

The features lead the midpoint of the plate looking down (0.1575) and the
forehead looking up (0.10) by their depth, with another 0.04 hh of lift
looking up (`featureRise`). That gives 0.2175 / 0.20 at the mouth and eye
centres and 0.2775 / 0.26 at the nose. Looking up, the chin takes half the
mouth’s lead over the forehead, adding 0.05 hh below the lip even on a
diagonal.
Across each eye and brow let `u` be the signed distance from the axis over
the same half-width, clamped to ±1, and `c` its value at the eye centre.
The lag along the nod is `eyeCurve × (u² − c²)` (0.03) plus
`eyeTurnLag × u` (0.025) times the signed turn fraction, scaled by the
solved turn up to 1. On a diagonal the far eye trails the near one, with
each brow taking its eye's curve. The horizontal gap holds.

In December 2026 we compared nine poses on each corpus entry and turn-nod
sweeps on Twin, Mint and Stella. Raising `nodLead` alone to 0.14 crowded
the mouth with the nose looking down. A deeper curve (0.30 cheek lag
looking up) flattened the jaw too much for a default. The lighter curve
tipped the outer eye corners slightly but left the chin 0.10 hh behind
the mouth. In a second comparison on all nine entries, lifting the chin
with the mouth kept the lower face from stretching. Reducing the whole
lag to 0.06 preserved the taper on Stella and Wave but exposed a strip of
hair under the ear on the decomposed Twin. Squaring the weight kept the
ear in place and the jaw tapered in the upward sweeps. The full chin lift
exposed too much neck on Twin, so we took the midpoint of the two upward
poses for both the lift and the curve.

**Hair looking down.** At −30 the outer shell drops 0.054 hh
(`backShare` of the forehead's drop). The parting rolls inside that
outline on both hair layers. The fringe between the eye centres reaches
the upper lashes' drop of 0.2175 hh plus 0.06 of half the mean eye height
as the eyes foreshorten. `hair.crown` and `hair.surface` affect the turn
alone.

To locate the fringe, read the bottom painted pixel of each column
between the eye centres down to the eye row. Ignore empty columns and
take the last mesh row at or above the median bottom edge, no lower than
the turn grade's end row. Without those runs use the end row. Start the
arc at the front hair's top, or at the higher back hair's top if it paints
continuously across the parting between the eyes' inner corners at the
front hair's top. A tuft or a dip there leaves the front edge on the shell.

Let `h` be the fraction of the way up from the fringe to that top, clamped
to [0, 1]. Add `sqrt(1 − h²)` of the difference between the lash and shell
drops. The roots come forward early so the last few rows of fringe have
little left to stretch. A column's outline may start lower than the crop.
Limit the added drop by the slope of the arc's first mesh cell times the
distance below that painted edge, continuing up through one transparent
cell so the edge lands on the shell after interpolation. For the bangs
read the first paint of either layer, for the back hair its own. A bare
bangs vertex moves the cells beside it, so it takes the edge of the nearest
painted column in them: the paint's last column then stays on the shell.
Any other point reads its own column. A gap in the backing narrower than a
mesh cell is not read: bangs bared there roll with the vertices either side.
With no paint found, a point takes no arc. Without measured back hair the
back takes only the shell and nape motion.

Across the crown the arc eases out from the outer eye corners to the
plate's half-width. Across the fringe it eases out from the eye centres
to their outer corners. Blend between the two widths from the eye row to
one eye height above the fringe. The outer strands keep the forehead's
0.18 hh drop, easing toward the shell above the eyes. On the back hair the
arc fades across each eye and ends on the last mesh row at or above the
eye centres. The band it fades over is at least twice the arc's drop, so
no row passes the one under it: a short fringe that leaves a band of one
row or none spreads the same roll over more rows below its top. From cheek to chin the back hair eases from 0.054 hh down to
0.054 hh up. The hanging ends below the chin lift together. Hair the
canvas's bottom edge cuts off (the back hair paints the canvas's last row,
or without `rowRuns` its crop reaches it) has no end in view to keep: below
the chin the lift eases down to the shell's drop, which it cancels at that
edge, so the cut holds still on the frame instead of rising off it and
baring the ground under it. A chin on that edge leaves no band to ease
over, and the lift there is the shell's drop alone.

To bound the turn against that backing, `outerRide` reads the arc's share
through the front mesh at the top of each edge pixel and interpolates the
lift at the lowest back row it can cross. Applying the full lash drop or
nape lift to the whole edge would hold back the cheeks even where they
have room.

On the twin-tailed hero the centre strand at canvas x 550.5 spans 183 px
from the parting (y 216.5) to the tip (y 399.5) at rest. Grading the crown
then easing just the fringe toward the lashes stretched it to 211 px at
−30. The arc gives 192 px. The parting's slip against the back hair fell
from 3.7 px to 0.9 px. Remeasure any accessory attached to the bangs at
its tie after re-rigging.

In the December 2026 comparison on ten corpus entries we tracked the
bottom of the bangs and the top of the upper lash in the middle half of
each eye at rest and at −30. For each eye's closest pair at rest, the
median absolute change across the 20 eyes was 8.2 px with a uniform drop,
10.2 px grading to the eye row, 1.2 px easing just the fringe and 0.9 px
with the arc. Across all 1,089 painted pairs the median went from 8.7 px
with a uniform drop to 0.5 px with the arc. Individual gaps still changed
by up to 3.2 px.

Looking up, the front hair rises 0.10 hh with the forehead, easing to 0.05
at the crown. The back hair rises 0.03 hh throughout. The neck stays put
on both halves of the nod. AngleZ ±30 rolls the head 14° about the chin.

### The side locks

`hair_side_L` and `hair_side_R` (family `hair_side`) are optional front side
locks, drawn over the face, the brows and the lashes and under `hair_front`,
which hides their roots: a lock without `hair_front` is refused
(`auto-rig: hair_side_R needs a hair_front layer …`). Each is a root-hinged
shear built from fields the rig already has. Its root band ends at `rootEnd`,
a single row per lock, not per column: the top of the first pixel row, going
down from the lock's top, on which any pixel of its `rowRuns` is not painted
by the front hair's — where it first shows under the bangs (its bottom if it
never does); without both layers' runs, a quarter of the way down its box. At
and above `rootEnd` the lock moves as the front hair's own field there, on the
turn (graded: a root above the front hair's end row turns less than the face,
as the bangs' row beside it) and the nod. Looking down, read the drop
through the triangle of the bangs' mesh over the root. Sampling the same
curve on the lock's finer grid put the junction almost 3 px apart on the
side-lock fixture. Below `rootEnd`, over 0.2 hh (at least the lock’s width
under projection, to distribute the shear at a wide root), it eases by a
smoothstep in y alone to the plate's turn and centreline nod. Applying the
cheek lag to the lock folded the root band on Stella and Mint looking down.
A point
belongs to a lock by its box's columns, edges included, so the root's edge
vertices take the bangs' motion with the rest of their row. The weight depends
on y alone, so the blend adds no distortion of its own: below the band a row
keeps its width exactly (the plate keeps its width); through the root and the
band its width varies as the bangs' own follow does across the lock's columns,
fading out with the weight. Holding the outline across x instead — the bangs'
follow at the head's outline easing to the face's inside it — squeezed the far
lock to about 0.6 of its width at ±30 and widened the near one. The mesh is
cut finer than the front hair's, about 20 px (3–24 cells per axis, no coarser
than a ninth of the shell), so the band has rows to bend over. The numbers
below marked "on the side-lock fixture" are the editor tests' `sideLocks`
bust: 70 × 400 px locks whose top 30 rows lie under bangs whose box is 960 px
tall, hh ≈ 260. On mint-locks the far lock's `cover.px` at the turn's ends
read −0.858 (right) and 0.315 px (left, at −15°) before the grade and read
−1.747 (right) and −0.563 px (left, at −30°) after it.

The locks sway on the front hair's two springs (`HairSwayX`, `HairSwayZ`) at
the same amplitude, and below `rootEnd` bend on two of their own
(`HairSideWave`, `HairSideLift`: Hair sway). No binding or deformer of their
own. At and above `rootEnd` a lock takes the bangs' own sway at that row, so
the junction holds (the lock's own root-pinned profile would read none at its
top, where the bangs already swing 0.19 × amp on the side-lock fixture).
Let `s` be the share of the swing already reached at `rootEnd` and `t` the
fraction down the free length below it. The share grows from `s` to 1 as
`s + (1 − s) × t^1.4`. Blending into a second root-pinned profile made a
long lock bend back just below the join, particularly on Stella.

Under a roll a lock hangs from its own root: it is turned back, about the
point where it leaves the bangs (its box's centre column on `rootEnd`), by
45 % of the roll (`LOCK_HANG`). The root the bangs hide gets none of that
and rolls with the head; the share rises over the root band on the turn's own
weight, and below the band the lock is one rigid piece, its length and width
kept. The lock on the raised side comes to lie in over the cheek's edge, as
hair does on a tilted head. The pivot is why no lock folds, however short: the
weight rises where the lever arm is no longer than the band. Hung about the
head's pivot from the chin down, as long hair once was, a lock ending just past
the chin folded its tip at ±30, the whole hang falling on its last few rows;
eased over a head height below the chin instead (0.30.0), a lock reaching the
collar gave back 3 px at its tip and rolled with the head like a board.

Nothing in the turn solve reads a lock: a lock is not a cap's back cover,
and no bound keeps the far lock clear of the far eye or over the outline.
Those bounds and a tuck / lean knob in the rig plan are deferred.

`TurnSolveReport.hairSide` (`left` = the lock on the −x side, `right` on +x)
reports two numbers per lock, px, measured as the far lock at that side's far
stops (±15, ±30) through the rendered rig, so a later slice can design bounds
from them. `cover.px` is the least, over the lock's pixel rows that lie on the
plate, carry a run and at rest have its outer edge at or outside the head's
edge (a root under the bangs, or rows where an ear shows beside the lock, lie
inside it by design and have no edge to keep covering), and over the far
stops, of its outer edge landed minus the head's edge landed (the plate's
painted edge, with any ear replaced by the head's edge beneath it, the
cheek), signed outward (negative: the turn bares cheek the lock hides at
rest; with `hair.surface` raised the head's edge is read on the row the lock's
edge lands at, since the plate does not roll and the lock's edge does), with the stop `deg` and row `y` where it is least and `rest`, that
row's cover at rest (read off the geometry, not landed; ≥ 0, and `px` may
exceed it: the far lock can gain cover). `tail.eyeToLock` is the far eye white's
outer corner landed on the eye's centre row against the lock's face-side edge
landed there, signed toward the face (positive: a gap; negative: under the
lock by that much, as intended); `lashToLock` is the lash box's outer x,
landed on the eye's centre row too, against the same lock edge, and
`eyeToPlate` the head's edge (as for `cover`) landed minus the eye's corner
landed, signed toward the face (how far inside the head the corner sits). A number
that cannot be read is left out: `cover` when no lock row on the plate
carries a run that covers the head's edge at rest, `tail` when the lock has no run on the eye's centre row; a lock without
`rowRuns` reports only `unavailable`. Nothing reads these numbers yet.

### The crown surface

`fitCrown` (`head.ts`) fits the crown: an ellipse on the head's axis,
w² = rx² · (1 − ((y − cy) / ry)²), off the front hair's own outline. On each
pixel row of `hair_front`'s `rowRuns`, from its top down to its widest row at
or above the eye row (the first of the widest, should several rows share that
width), w is half the width between the outline's outer edges either side of
the axis (a row that does not reach past the axis on both sides is skipped).
w² is fitted as a quadratic in the row by least squares, so the ellipse's top
is free: hair cropped at the top of its layer, or drawn flat there, still fits.
There is no crown without `hair_front` or its `rowRuns`, with fewer than three
rows in the span, when the quadratic does not open downward (the outline is
not a dome: bangs that widen in a straight line, or a cone), when its bend
over the span's half, |a| × half², is no more than twice the widest w (an edge
rounded to a pixel moves w by up to a pixel and w² by up to 2w: a straight
outline drawn to the pixel would otherwise fit an ellipse thousands of px
tall), or when its coefficients, rx² or ry are not finite and positive where they must be (a
singular system included). The back hair is not read: on Stella its outer curls
keep the joint outline widening all the way to the eye row.

`hair.surface` (0 to 1, default 0) acts only with `turn.angle` 0. It turns the
hair above the eyes as that dome. It needs the crown, and a start row under
the front hair's top: the lowest `hair_back` mesh vertex row at or above the
crown grade's end row (`hair.crown`'s: the lowest front-hair vertex row at or
above the higher eye's top and the irises' top), that end row itself where
there is no `hair_back` or none of its vertex rows lies there. Without either
the field does nothing and the plan echo reports it `clamped` at 0. Nothing
else bounds it: it applies as asked.

- **Weight.** `hair.surface` × a smoothstep from the start row up to the front
  hair's top, 1 above it. It is 0 at and below the start row (a vertex within
  the mesh's row rounding of it included), so every front-hair vertex at or
  below its end row and every back-hair vertex at or below the start row keeps
  today's keyform, and both meshes turn as before from there down, the eye row
  included. The nod (`ParamAngleY`) is untouched.
- **Depth** (`hair_front` only). The front hair's ride over the back hair's
  turn, which `hair.crown`'s grade scales, is scaled by that factor blended
  toward depth = clamp(1 − (u/rx)² − (h/ry)², 0, 1) by the weight (u the
  distance from the axis, h the height above `cy`, clamped at 0): a point on
  the dome rides less the nearer it lies to the outline and the top, and stays
  between the back hair's turn and its bounded ride.
- **Roll** (`hair_front`, `hair_back`, and the side locks' roots, which take
  the front hair's field). One map on where today's turn puts each hair point:
  the point turns about the crown's centre, carried by the back hair's turn,
  by the rotation that maps the ellipse onto itself, through weight ×
  (`hairFront` − `hairBack`) / rx radians at ±30 (the height above the centre
  row clamped at 0). That angle is a nominal amplitude: a point at the fitted
  ellipse's apex travels rx × sin(angle), the bangs' ride at full weight. Hair
  cropped at its top has its top below the apex: with z = (top − cy) / ry the
  roll moves its centre z × rx × sin(angle) and the depth keeps 1 − z² of its
  ride, so no travel is promised for the hair's top itself. Both layers' turned
  positions go through the same map, so the roll moves them together. It gives
  the hair's `ParamAngleX` keyforms (`hair_front`, `hair_back`, the side
  locks) a y offset, which they carry only when the field is raised. The
  keyforms stay at the three stops (`X_STOPS`: −30, 0, 30), as every part's
  do, not at the finer `GRID_X` the lattices use.
- **Forehead.** The face plate does not roll, so with the field raised
  `foreheadHold` reads the bangs' edge where it lands on each row, not the
  row's own: the landed edges of the rows around it, interpolated at the row's
  height.
- **Side locks.** `hairSide`'s `cover` reads the head's edge on the row the
  lock's edge lands at (see the side locks above), through the rendered
  lander's landed y.

What holds exactly: the keyforms at and below the end and start rows equal
those at 0, every `ParamAngleY` keyform is equal, the cues the turn report's
`achieved` carries and the back hair's landing on the eye row's outer edges
are those at 0, and on the `crownDome` fixture no triangle of the hair, the
locks included, flips at ±30 (at the profile's follow and at `hair.follow` 2). What was read rather than
proven: the cap's outline bound (the front hair's outer edge goes no further
outside the back hair than the nod alone puts it) and the forehead's cover. On
the `crownDome` fixture the cap's edges read through the back hair's landed
triangles stay at or inside their nod-alone step at surface 1, at the profile's
follow and at `hair.follow` 2 (0 px over, against a 1 px allowance for the two
meshes sampling the roll on different cells), and the plate's outline leaves
at least 1.05 px of bangs over it on the far side at ±15 and ±30 (the test
allows a 1 px leak). The side lock's reported `cover.px` matches a reading made
at its landed row within 0.01 px, where the rest row's reading is 1.5 px off.

When raising it, check: the fold report and the ladder's `folds.added` at the
value, lowering the field or leaving it at 0 when either names a hair part (an
outline that is nearly straight and still passes the fit, a shallow curve with
a large `ry` against `rx`, can flip or collapse hair triangles under the roll);
the cap's cover in turn and nod together (the cap's bound is the rig's at 0, the
nod alone, and the roll is applied after it, so with a nod combined an edge the
back hair backs can land outside it: read at an asked 1, beyond what the same
pose and row reads at 0, over `ParamAngleX` ±15/±30 against `ParamAngleY` ±15/±30,
it was 2.6 px on Stella and 6.2 px on silver-hood, both at `ParamAngleX` −30
with `ParamAngleY` 30, 0 on mint-locks, twin-tails and bob, and about 5 px on
the `{ crownDome: true, tuckedTemple: true }` fixture at ±30 with a −30 nod: look at the turn and nod
corner poses); `clamped` at 0 on a set whose front
hair draws no dome (the field did nothing); a front hair that is only a fringe
(the fit then describes the fringe: leave the field at 0); the far temple under
the bangs at ±30; shapes drawn into the outline above the eyes (they turn with
the paint); `hairSide` (a lock's `cover` is then read at the height its edge
lands at); and custom parts tied to the hair above the eyes (their bakes are
re-derived, as after any plan change).

Read on 2026-12-19 on five corpus characters' role layers (Stella without her
tuning step, twin-tails without its tails), each plan as the corpus rigged it
then (all now use projection, under which the field has no effect), through `render_rig_plan_ladder` at 0.5, 0.75 and 1 with the
sweep. At every
value the field was in effect (`clamped` null), `turn.achieved` equalled the
one at 0 and the fold report had no offender (0 at 0, 0.5, 0.75 and 1 on all
five). The largest landed move of `hair_front` and `hair_back` against 0, at
1 (the `MOVED` lines; px at the point, pose):

| character   | `hair_front`                       | `hair_back`                        |
| ----------- | ---------------------------------- | ---------------------------------- |
| stella      | 46.8 at (807, 0), `ParamAngleX` 30 | 76.1 at (40, 0), `ParamAngleX` −30 |
| mint-locks  | 28.9 at (761, 140), 30             | 44.8 at (914, 116), 30             |
| twin-tails  | 22.7 at (724, 174), 30             | 26.4 at (751, 149), 30             |
| silver-hood | 27.0 at (309, 128), −30            | 30.2 at (829, 119), 30             |
| bob         | 25.9 at (339, 159), −30            | 33.4 at (829, 128), 30             |

The moves scale with the field (the readings at 0.5 and 0.75 are half and
three quarters of these). In the ±30 crops and the sweep sheets the parting and
the crown's paint travel along the outline at 1, where at 0 the face slides
under still hair, and nothing new shows: no forehead bared at the far temple,
no kink at the start row, no shearing between the two hair layers at the top,
no side lock parting from the bangs at its root. The recommended top stays at 1.

### The projected turn

At `ParamAngleX` ±30 the head turns by `turn.amount × turn.angle`, limited
to 45°. The defaults are 1 and 34° respectively. `projection.ts` bends each
row around the measured head. `turn.angle` 0 selects the parallax above.

- **The head** (`measureHead`) is measured off the layers at rest: a sphere
  on the axis, its radius R the plate's half-width 0.35 hh above the eyes, and
  the hair a dome on it, as tall as the hair on the axis above the eye row and
  as wide as a least-squares fit to the two hair layers' outline over the brows.
  The outline itself is read too, stray tips left out (the least over ±0.055 hh,
  averaged). Without `rowRuns` the held silhouette stands for it. A clipped
  fringe gives a lower bound on dome height. Below 1.75 R the rig eases
  toward the smooth ellipse and a smaller turn at the edge. The height
  used for projection stays at least 1.3 R so the fringe can still rise.
- **A row** (`rotateRow`) is a circle of radius r rotated by the angle: a point
  u along the turn lands at u·cos + √(r² − u²)·sin. On the far side, from where
  the line of sight to the end of its paint grazes the circle, the row runs
  straight to that end, so the far side narrows and does not turn over.
  At −0.6 r on the near side the bangs leave the circle. The rest of the
  row can widen by at most a factor of 1 + 0.6 sin. This lets the lock at
  the temple uncover the hair behind it before it stretches across the ear.
  The far end goes in beside the cheeks (`edge`, below).
- **The bangs** start at 1.06 R. Their rows draw smaller circles up the
  dome. The radius falls by a quarter of sin⁴ of the turn to give the fringe
  room beside the far temple at large angles. The outline is the hair's (next).
  `hair.follow` is their angle over the head's, cut at 1.2 (and
  at 45° in all) and reported `clamped`: past it the forehead under them shears
  off the eyes' rows, so a `follow` tuned for the parallax (Wave's 1.65) does
  not carry over.
- **The hair's outline** holds over the crown, the head's own round top, and
  goes back beside the cheeks (`edge`), since the hair there hangs from behind
  the head's axis: at a full turn the far side goes in by up to 0.35 R·sin
  (`edgeFar`) and the near side comes out by 0.1 (`edgeNear`). It eases in from
  1.1 hh over the eyes to 0.6 hh under them, and out from the chin to 1.3 hh
  below, where the lengths lie on the shoulders and stay. On the far side the
  bangs and the back hair read the same `edge` at a row, so they go in as one.
  On the near side only the back hair comes out. Hair lying close to the head has less room to
  go in, at most half the gap outside the bangs’ circle (1.06 R) times the cosine,
  since a far end past that circle turns the row over (twin-tails, at 1.27 R,
  folded from 28° on without the cap). Easing in
  over 0.7 hh instead dented the far temple of straight hair (ember), which
  loose strands hide on Stella and bob.
- **The parting.** From 0.3 to 0.8 of the dome's height above the eyes,
  both hair layers ease onto the same arc. On a full dome the top rolls
  along the outline, the near side rising and the far side falling. The
  inside slides further, with a bounded slope that keeps the rows in order.
  The forehead follows both coordinates where the bangs cover it. Leaving
  it level can show a strip of skin above the far temple. `crownRows` puts
  shared mesh rows 2.5%, 6% and 10% below the top where the crops allow it.
  Different chords across the same bend can draw the outline twice.
- **The skin.** Each row starts with the same travel at either end. Its
  depth goes from 0.8 R at a tapered chin towards 0.4 R at the cheeks,
  fading over 0.19 hh. As the bottom row grows from half the width at the
  eyes to the full width, its extra lead eases out. A flat edge moves with
  the cheeks. Between the outlines the skin goes further, up to R·sin
  in the middle of the eye row, by one parabola for all rows. Level
  with the eyes the near half goes further than the far one (`lean`),
  and the far outline loses 0.4 of its travel (`farHold`):
  it is more the head's own there. A row narrower than the eye row
  scales that hold by the width ratio so a tilted bare crown keeps room
  for its last triangles. From the eyes to 0.45 hh over them it eases
  into the bangs' field, where there are bangs, so what they cover at rest stays
  covered.
- **The drawn jaw.** A single stroke on a shallow jaw can cross rows of
  very different widths. Turning them separately shears the ink and puts a
  step in the far outline. Where the face ends at the jaw, the edges of the
  stroke share a depth at each x. It eases from the chin's depth to the
  cheeks' over the half-width at the eyes. On both axes the jaw blends
  into the cheek from 60% of that width out to the rim and from 0.3 hh
  above the chin up to the nod pivot. Only the lift follows the height
  of the outline. Applying that same height to the sideways lead can
  fold the cheek on a steep diagonal. The original drawing supplies
  the tip's width and taper.
- **The features** sit on the sphere at R, the nose at 1.25 R. An eye or a brow
  narrows round a flatter 1.35 R, a near one never wider than drawn. The mouth
  stands at 0.92 R and narrows by the cosine. The skin round the nose takes up to
  60% of its lead, capped at an eighth of the gap to the far outline, so a
  glint painted on the plate stays by it, squeezed evenly toward the outline. The
  features' leads, `turn.eyeForeshorten`, the cues' fits and the room scale these
  numbers as they scale the profile's; `turnTargets.eyeShift` fits the amount, so
  the angle turned to, and the narrowing follows from that.
- **The back hair** travels 0.35 of the bangs' way through its middle, up to the
  whole of it at the crown, its outline by `edge`, all of it less and less under
  the chin and nothing 1.3 hh below it. So the near side shows the back hair the bangs
  covered at rest: **its paint there is what the turn looks like**. It must be
  lit hair, painted from the outline inward past the temples; a hollow, dark
  inside shows as a dark smear beside the bangs (Stella's first cut).
- **The rest.** A side lock turns with the bangs at its centre, the far one
  narrowing by the cosine, its ends moving less below the chin. The far ear goes in under
  the cheek as the side of the head does (`turn.farEar` 1: with its root, whole);
  the near ear's outer edge goes 0.7 of its root's way. The upper neck
  leans with the turn. Each row moves sideways as a unit (see When the
  torso draws the neck).
- **The meshes** get finer hair grids (`PROJECTED_CELLS`), and the plate's rows
  run level across its columns: a cell slanted along the jaw folds where its
  corners travel by different rows. A level row ending just over a column's cut
  goes down to it: the slivers fanned out under an ear fold otherwise. One more
  column stands beside the plate's widest, which keeps the cheek's line beside an
  ear on the head's part of the plate; without it the line breaks over the ear as
  the head turns (twin-tails, Stella). Landmarks at most half a pixel
  apart share a column. Otherwise the short-edge check can remove both
  triangles between them and leave a gap down a bare cheek.

`hair.outlineFollow`, `hair.crown` and `hair.surface` apply to parallax.
If supplied under projection the echo lists them in `overriddenBy`.

**Where the proportions come from.** An image model drew Stella and bob turned
from their own front renders; each drawing was laid over its front and the
travel of the irises, nose, mouth, chin, jaw, ears and hair strands read off.
Both follow one rotated sphere, and the radius that fits is the plate's own
half-width above the eyes (181 against 180.4 px on Stella, 165 against 163.4 on
bob), so R takes no constant. The jaw's constants are the travel of both
outlines row by row over the chin; they leave out the 0.07 R·sin by which the
body's own turn moves the whole head. From the chin to the eyes the rig's far
outline lies within 5 px of the nearer of the two drawings made of each
character. The hair's outline is off eight slight turns, two each of ember
and volt as well: from the eyes to the chin the far side goes in by 4 to 7 % of
the face's width on ember and 5 to 10 on volt (the rig, 8 on both), and by 3 to
6 % of the hair's own width on Stella and 5 to 10 on bob (5 and 6), the near
side out by 0 to 4, and neither moves over the crown. An image model asked for 30° draws 43 to 49°: that is a three-quarter
view, too far for a full turn on the parameter, the far eye under half its
width. Asked for a slight turn it draws about 27°. Use a smaller
angle for that look or where the backing paint runs out. A pin painted on
the bangs narrows with them on the far side. A rigid custom part keeps its
shape.

### The projected nod

The default `nod.angle` is 22° down at `ParamAngleY` −30. At +30 the same
head looks up by 0.88 of that angle. The largest setting is 30°. A zero
`nod.angle` or `turn.angle` selects the profile's nod. The echo reports a
positive nod requested with a zero turn as clamped to 0.

- **Pitch.** At either end a point at height Y over the ears’ row (0.31 hh
  below the eyes) and depth z in front of it moves up by
  Y·(cos n − 1) + z·sin n for the signed pitch n. The intermediate path is
  quadratic through down, level and up. With t = AngleY / 30 and end offsets
  d and u, its displacement is t·(u − d + t·(u + d)) / 2. A single tangent
  through level avoids a change of speed there. `nodEase` stores just the
  difference from the original linear halves, before patches.
- **Features.** The eyes and brows sit on the sphere. The nose and mouth
  use depths of 1.08 R and 0.88 R to keep them apart looking down. Looking
  up adds 0.30 hh of depth to the features together. Extra lead near the
  mouth lengthens the lower face. An eye and brow take 0.4 of their slope
  away from the viewer. The eye's height scales by the cosine looking up
  and its fourth power looking down as the lids come over the eye.
- **Jaw.** Looking down the middle recedes from R at the eyes to 0.68 R at
  the chin. The cheeks come 0.45 of the middle's way. Looking up the outline
  holds by the ears. The tip of a tapered chin rises from a depth of 1.08 R
  and the corners keep part of their drawn rise above the tip. On a plate
  ending at the jaw, `jawContour` follows the continuous run of paint down to
  the tip, even off centre. Projection also ignores detached strokes when
  looking for a neck under the jaw. Parallax keeps its original width
  profile. A mesh column follows the tip. On an upward nod the lower jaw
  lies on one plane from the tip towards the pivot. Its slope leaves at
  least half the drawn rise on that plane. To keep the line's weight, a
  point near the stroke takes half its lift from the smoothed outline.
  That adjustment stops growing 0.1 hh inside the face. The lift blends
  back into the skin from 0.19 to 0.38 hh inside the stroke. Extra depth
  is capped at 0.22 R to keep cells under a wide cheek upright.
  The mesh uses the first painted row itself. Where the cut below the
  ears would come within half a pixel of it, the cut extends two pixels
  under the stroke, down to the crop's bottom at most. The jaw reaches
  0.55 hh above the chin or the bottom of a lower ear. A steep edge can
  cross that limit between columns, so clearance is checked at each
  pixel below it. A corner in the ear stays put so the lobe stays on
  just one island. Inside this band the mesh checks for paint on every
  row, keeping even a loose one-row mark. The cells split along the
  drawn jaw so the cheek cannot lift a short stretch of the outline
  by itself. This works even without ear islands, where the mesh extends
  to the bottom of the crop. Without the runs the rig uses the plate's
  width profile.
- **Upper neck.** The jaw uncovers the drawing behind it as the head rises. A nod leaves
  the neck's geometry, texture and shade fixed. On a separate body layer,
  paint the hidden neck wider toward the top in the shade just below the
  jaw. Keep the sides and collar as drawn where they show at rest. The
  illustration cut carries the sides out under the face. A layered input
  needs that paint already in place. Check both raised diagonals with roll
  in both directions for a visible top edge. On a shared plate the neck
  island supplies the extra width at rest (see The neck island).
- **Blush.** Each separate cheek mark rides the skin at its centre.
  Across the mark use the eye's change in width and the slant of a
  feature at that depth. Following the skin all the way to the jaw
  stretched the near mark and tipped the far one upright on a diagonal.
- **Hair.** On a row the available depth is 1 − u², with u the fraction
  of the way from the axis to the rim. The full dome raises that depth
  to the power 1.2 at the crown so it runs out gently at a knot near
  the rim. Let h be the fraction of dome height above the eyes.
  Looking down the bangs lose h⁵ of their travel on a full dome, easing
  toward 0.4 h³ + 0.6 h¹⁰ on a cropped one. A high parting can descend
  without the bend concentrating in the top strip. Looking up the loss
  is h¹·⁵ with a small drop at the crest as the fringe rises under it.
  The back hair joins the bangs at the crown, holds by the eyes and moves
  the other way at the nape, 0.25 R behind the axis. A canvas cut stays
  put. Both hair meshes mirror their diagonals (`mirrorSplit`) so a nod
  rounds both sides of the crown alike.
- **Diagonals.** Turning through a yaw a then nodding by n adds
  −tan(a / 2)·sin n·(x₀ + x) to a point's height, with x₀ and x measured
  from the axis before and after turning. The rig takes 45% of that tip
  looking down. Looking up it reverses the slope. The jaw keeps 30% of
  that share about the axis. Around the eyes the other 70% tilts about
  the turned centre of the face, easing out between 0.2 and 0.75 hh either
  side of the eye row and with the dome fit on a cropped head.
  A sideways correction shortens the forward travel by the cosine of pitch
  and swings the jaw relative to the brow about the ear row. Looking up,
  the swing shortens with the square of the yaw cosine so it cannot shear
  the far cheek. Both corrections vanish on either axis. They taper by
  1 − h² times the local depth over the hair and forehead and leave the
  neck alone. A rigid custom part takes one correction, sampled on the
  triangle at its tie, even when the part rotates about that point.
- **Stops and edits.** `nod-layer.ts` adds the corrections to the feature
  grids and writes a `warp2d` on the head meshes after patches and bakes.
  Both sample AngleY every 10 units from −30 to +30. The extra correction
  samples AngleX every 15 on a mesh and every 5 on a feature grid. The
  underlying projected turn samples every 5 on both. Patches still blend
  linearly from the authored stops. A nod bake writing just both ends gets
  the curve through level too. When both axes rotate a rigid attachment,
  adding the two displacements can stretch it. A least-squares rotation
  restores its span around the moving tie on diagonals and between paired
  ends on either axis. One-way and intermediate bakes keep their authored
  curve on that axis.

The travel was compared with clips of hand-rigged heads and direction
sheets of Stella, Bob and Kuro. Check all nine positions and a `turn-nod`
sweep. Watch the jaw from underneath, both temples, the ear roots and the
nape on the diagonals. A patch of flat colour under the bangs or above
the neck is visible at full turn. Supply painted backing there. If a custom
part is pinned to a surface, read its displacement again after changing
the turn. For sampled bakes use AngleY −30, −20, −10, 10, 20 and 30.

To check for stretch, mark two points across a lock at the near temple
and follow their distance as the parting turns. If they spread to fill
the gap behind the lock, give the lock its own drawing and paint the
crown underneath. Keep the overlap with the long side strand moving
together near the ear. For short locks painted into the bangs,
[Stella's rig](../../corpus/stella/tune.mjs) shows how to adjust the
near and far temples on one front mesh and carry a pin with it.

## The plate, the neck and the ears

The neck comes one of two ways. Either the torso draws it, rising behind the
face, and the face is drawn without one, so the plate is all head (its ears
aside). Or the face layer paints it below the jaw, together with ears on its
sides. Left on the plate, a painted neck would turn with the head and drag across
the collar, and the ears would slide as if painted on the cheek. The plate's mesh is
therefore several islands of the same drawing, and the same part, drawn neck
first, then ears, then head:

- **The head island** covers the plate down to just under the jaw's outline.
  Across the neck that line is the jaw's measured stroke — `LayerInput.jawRows`,
  which the layer measurer reads off the face's pixels (going down each column
  from the plate's widest row, the last row of the first stroke darker than
  0.55 of the plate's median luminance) — lowered under the chin by 0.05 hh,
  so the dark band a chin casts on the neck goes with the chin rather than
  staying behind as a second jaw line. That band thins evenly to nothing
  short of the neck's outline: the cut draws its end the chin's slide at a
  full turn and 2 px inside the waist (it thins out four columns sooner,
  since the cut takes the lowest of three columns either side and is read
  between them), so at ±30 the end lands at least 2 px inside the outline.
  Carried on to the outline, a turn slid its end past the neck as an unlined
  wedge of neck over the top of the outline. The 2 px fringe margin still
  thins evenly to nothing at the outline itself (with no margin under the
  stroke there). The slide is the solved turn's, so the frame is built
  twice: the turn is solved on the first, the parts are built on the second,
  which differs from it only in this cut. Without a measured stroke the line
  is a V from where the jaw's outline meets the neck's sides down to the chin
  (estimated half the eye→mouth span under the mouth). Beside the neck it
  follows the plate's own outline. A column sits at the chin, at each jaw
  corner and, under a measured stroke, at each end of the band — none taking
  another's place — so the V runs through vertices.
- **The neck island** runs from the neck's cut edge up under the jaw by 0.35 hh
  in parallax (half again its full-turn slide, to the next 0.05).
  Projection extends that cover to at least eye height within the crop
  so a roll combined with a raised diagonal keeps the far corner hidden.
  Above the jaw line its rows show the
  drawing just under the cut — 0.04 hh under it below the chin, thinning to a
  pixel at the neck's outline — rather than the chin painted there: under the
  chin that is the neck below the shade band the head carries; past the band's
  end, whatever shade the neck keeps under the jaw. It is drawn first, so the head slides over it; its vertices
  take no part in the nod, undo the head's roll (within about a pixel
  between its keyed extremes), and rise with the shoulders on a breath. On the
  projected turn the island is already wider at rest above the jaw corners.
  The sides curve out by up to half the waist's half-width each, limited
  by the hidden height and the crop. Above the neck's top the rows lean
  with the face by 0.36 of its travel per hh. In parallax the outline and
  base stay put while the shade under the chin slides sideways with the
  chin. From 0.2 of the neck's height under the chin up
  it moves whole, fading to nothing at its base, and across it moves most at
  the centre, nothing at the neck's outline — at most 0.45 of the neck's
  half-width or the distance from the chin tip to the base, whichever
  is smaller. That second limit protects a short strip of neck cut off at
  the bottom of a picture when the head rolls. Its rows
  are level, shared by every column (not slanted with the jaw's V, whose
  narrow cells the fade would fold).
- **The ear islands** exist where the plate's outline steps out by 3 % of its
  widest half-width within three rows and back in below, above the chin, at
  least a tenth of the eye→chin span apart. Projection includes the temple
  from 0.4 hh above the eyes, even when a crop puts it in the plate's
  top fifth. The band ends on the last row
  that steps back in within that least height of the first one: a lobe that
  slopes toward the head reads as a step in before the outline is back on
  the head. The head's own outline under an
  ear is the line between the rows just outside that band. On a face drawn
  without a neck the head island ends 3 px past it (`EAR_EDGE`: a cheek's
  drawn outline bows a little off that line and has to stay whole on the
  head, which then carries a few px of the ear's root), with a mesh column
  where that edge ends. Projection places this column only on a side
  that has an ear. Mirroring it across a tilted head crowds the other
  cheek's level cells into slivers. Parallax adds a column at the chin's
  tip too, which the cells either side would chord off (projection adds
  its own there, see Jaw). With a neck, the cut's low filter over three
  columns carries the head about as far. Each ear island runs from 0.08 hh inside the
  line (tucked
  under the head, so an ear opens no gap beside it) out past the ear. The
  ears sit behind the face, so the far one lags its slide: its outer edge
  moves `earFar` (0, it holds; `turn.farEar` sets it) of it, so the head slides over the ear, and
  the ear narrows evenly about that edge to 1 − `earFore` (0.9) of its width
  at a full turn, where the head leaves it room. So the root moves
  further, toward the head's slide, but never past the head's own motion on
  the line under the ear, and its tuck never past the head's motion over it,
  so it stays covered; where the head leaves less room, the ear narrows less,
  never wider than drawn. The outer edge holds everywhere: where a
  fitted turn would narrow the head (a plate without hair) so far that it
  moved backward, away from the ear, on that line, the turn solve limits the
  narrowing (reported as clamped) — on the row where that binds, the ear
  keeps its width — so the ear never widens. The near ear's root — what lies inside that line —
  moves as the head moves it there, and the ear eases evenly out to the
  plate's slide at its widest reach: it rides the head rather than sliding
  out from under it, so its tuck never shows. Between the ends a projected turn
  is a quadratic (`angleArc`), and one curve through a near end and a far
  one, which goes the other way under the cheek, left the near root up to
  10 px behind the cheek at half a turn, open to the hair behind it. So
  `turnWarps` keeps the near ear's own arc both ways and adds what the far end
  goes further by, growing with the square of the angle: the near root is on
  the cheek at every angle, the far one leaves it only inward, and the ear
  passes through the front view without a jump. Both nod with the face (under
  `nod.angle` their outer edges less than their roots). A column of the head island
  that lies wholly outside the head collapses and fans no cells.
- **Ears on layers of their own** (`ear_L`, `ear_R`, family `ear`, either or
  both, drawn right under the face) take the guess out of it: with one in the
  set nothing jutting from the plate is read as an ear, so a tip of paint on a
  cheek is cheek, and each side of the plate follows its own painted edge. The
  plate has no island for it. The ear is a part of its own on the island's
  field (`earField`), with the same follow, narrowing and near-side ease; its
  root runs in under the plate as drawn. The rows where it reaches past the
  plate stand in for the island's band, so the plate keeps the cut, the column
  and the head's own line an ear gives it. The turn solve's room for the far
  eye counts the ear as skin beside the plate, as one painted there. Draw the
  root a little way in under the cheek. The face layer must be drawn without
  the ears: one left on it is plate, and only hides the layer at rest: on a turn a crescent of the layer shows round it. A layer that reaches
  past the plate nowhere goes with the skin over it. The head's measured
  half-width leaves the ears out, so on a set whose ears reach past the hair at
  the eye row a `turnTargets` cue is a share of a narrower head than with the
  ears painted on. What is read in face widths (`patches`, a rigid part's bend,
  `@ikijs/mcp`'s custom-part gate) then takes the width without the ears, about
  a sixth less on Twin.
- **A face whose sides differ** is read side by side, off the face's `rowRuns`
  (`readApart`): each side's edge is searched for an ear on its own, the cut
  and the kept cells follow that side's own edge, and each side has its own
  ear island, or none (`earOn`). Projection also checks the actual pixel
  runs before discarding cells outside the half-widths. A tilted crown's
  top rows can lie entirely on one side. On a tilted head, one band of
  rows found on the half-spans does not hold both ears (a step clear of that
  band is no ear but, say, a strip of temple over one, and the face stays a pair). And an ear on one side
  only moves the middle of the face's crop off the head's: the axis is then
  the middle of the head without it. One side's search can miss an ear whose
  lobe slopes in too evenly, so the head has to bear a lone ear out: the
  middle moves nearer to half of what the ear juts out by than to nothing,
  toward the eyes' middle, and by at least the step an ear is known by (less is
  some bump). On a tilted plate without a neck the widest column can be
  the top of the skull. If the crop test fails and the half-spans suggest
  a pair, projection checks the centre at eye level before mirroring the
  ear. This requires a full step (twice the half-span threshold) on only
  one side of the band and a shift of at least one half-span threshold
  toward the eyes. Any other face, and one measured without runs, keeps
  its crop's middle and half-spans.

**The forehead under the bangs.** The front hair's outer edge holds the
head's outline while the plate slides under it, so bangs that only just cover
the forehead's sides would let it out past them on the far side of a turn.
Above the eyes' top (and the ears' top, where they start higher), a pixel row
where the front hair's outer edge lies at or outside the plate's outline
therefore asks for a hold (`foreheadHold` in `fields.ts`): as much as keeps
the far side's outline from landing further out at a full turn than that edge
does, less a pixel of the cover it has at rest. A row the hair covers by more
than the plate out-turns its edge asks for none, and a row whose outline
already shows past the hair at rest — there it is the head's own — asks for
less, none from 0.04 hh of that gap on. A set no row of which asks for a hold
rigs as before, byte for byte. The hold reads the hair's edge on every row
above the eyes' top, so the front hair's grade, which turns the hair above
the eyes less than the face, grows it by itself; it stays above the ears' rows.
On the twin-tailed hero the plate lands 0.05 px past the hair at the worst
row at +30 and none at −30.

A row's hold is spread, so that the head island's cells can carry it (they
interpolate linearly, and their rows are not level from column to column, so
a hold ending on one row would fold them). It reaches the rows within one
mesh cell of it whole and fades evenly to nothing over the two cells beyond,
so rows that ask for nothing themselves are held too, a covered row further
under the hair and a bare one's visible outline a little behind the plate (it
leans, without a kink). It is whole from one cell inside the row's outline
out, and eases to nothing toward the axis over the span out from the eyes'
outer corner, where the front hair's own follow starts to ease — or over two
cells, or twice the hold, where that is wider, so the span keeps half its
width — but never from across the axis: a row whose outline lies within a
cell of the axis holds nothing, and one within that plus twice its hold of it
holds half its span, less than it asks for. A point takes the largest hold
the rows around it give, and less toward the eyes' top: none there, all of it
two cells above. As rendered the outline lands within a pixel of where the
hold aims it.

From the eyes' top down the plate turns whole: the far eye's room, the ears'
roots and the features are read against it there, so the turn fit is
unchanged. A `hair_side_*` lock's body moves as the plate beside it, the hold
included, and its HAIRSIDE numbers read the held plate. The near side, the
nod and the roll are untouched, and so is a layer set without the face's and
the front hair's `rowRuns`.

The face layer carries a neck when, below its widest row, the central run settles
onto a narrow plateau that runs on for at least 12 % of its height. A plate without
one has no neck island, chin-shade band or hidden rows. Its projected
head mesh follows the jaw where the face supplies pixel runs.
In that case the top of the torso bends under the jaw as described below.

The plate, the blush, both hair layers and the side locks carry their own
AngleX and AngleY keyforms (per vertex, under `headDeformer`); each feature
family rides its own small warp grid. The field is sampled every 5°
from −30 through +30 on AngleX and at −30, 0, +30 on AngleY (also ±10 and ±20 with
a projected nod).

The editor retains all grid columns for authoring. When exporting a projected
nod, `@ikijs/mcp` keeps just the two ends of each unpatched feature row.
At a fixed height its displacement varies linearly with x. The exporter
also drops triangles that sample only transparent atlas pixels throughout
the motion. It keeps the cells at custom ties and the full mesh or grid
of every patch target. A rig with custom parts and no bakes is written
whole: bakes are measured on it, gaps between the strands included.

| Family (grid)             | Parts                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `eyeWarp_L/R`             | `crease_*`, `eye_*`, `iris_*`, `pupil_*`, `highlight_*`, `lash_lower_*`, `lash_*`, `lash_closed_*`, `lash_smile_*`        |
| `browWarp_L/R`            | `brow_*`                                                                                                                  |
| `noseWarp`                | `nose`                                                                                                                    |
| `mouthWarp`               | `mouth`, `mouth_open`, `mouth_inner`, `mouth_tongue`, `mouth_teeth`, `lip_*`                                              |
| — (own keyforms)          | `face`, `ear_*`, `blush_*`, `hair_side_*`, `hair_front`, `hair_back`                                                      |
| — (`bodyWarp`)            | `body`: breath, BodyAngleX/Y/Z, the follow                                                                                |
| — (`armDeformer_L/R`)     | `arm_*`: the upper arm, about the shoulder (`ParamArmL/R`)                                                                |
| — (`forearmDeformer_L/R`) | `forearm_*`, `elbow_*` and `forearm_bent_*`: the forearm, its cap and its bent drawing, about the elbow (`ParamElbowL/R`) |
| — (`armPoseDeformer_L/R`) | `forearm_pose_*`: the raised forearm, about A's elbow (`ParamArmPoseAngleL/R`)                                            |

## The body

With a `body` layer, the body rides one root warp, `bodyWarp` (`body.ts`). It
turns the upper body on BodyAngleX/Y/Z (±10), follows the head's turn
(AngleX) and tilt (AngleZ) a little, and breathes, while everything under the
hips stays planted (under `legs.sway` the feet are, and the hips move: The
standing legs). `headDeformer` hangs from it: a matrix deformer under a
warp rides the cell that holds its pivot rigidly (the engine's
`warpRigidFrame`), so the head moves and turns with the upper body but is
never sheared or narrowed by it.

**The bands.** Each of the warp's six 1D grid warps offsets a lattice point by
its row line's weight times one field. Its row lines run, top to bottom:

- band A, weight 1, from 6 px (`BODY_GRID_PAD`) above the highest of the
  body's top and the pivots down to `yFull`: 0.8 hh (`CHEST_DROP`) under the
  chin, or 6 px above the lowest pivot if that is lower;
- the ramp, weight smoothstep from the hips' line up to `yFull`, so the waist
  eases out of the hips and into the chest;
- the hips' line, weight 0, and one weight-0 cell down to 6 px under the lower
  of the hips and the body's bottom.

A custom part worn on the body widens it, each edge out to that part's box and
as far as its bakes push it there, each target's most over its stops, summed over
the targets: the engine pins what leaves a lattice, and a skirt or a coat is
wider than the body in it. A part whose box, grown by those pushes, stays inside leaves the
lattice as it was.

Every pivot lies above `yFull`, and the engine binds a point on a row line
into the cell below it, so each pivot's cell is all weight 1: it moves by one
affine map, and the head rides it rigidly. On a body too short for that,
`yFull` is the midpoint of the hips and the lowest pivot, a hundredth clear of
each (every line and pivot is on the 0.01 grid the model is written on). Hips
less than 0.02 px under the lowest pivot leave no line between them; a ramp
too short for the motion folds. At every combination of the six warps' stops,
and between them, each lattice cell must stay a convex quad turned as at rest
(each corner's triangle keeps a hundredth of its rest area), which keeps every
body mesh triangle from turning over. `body.angle` replaces the two turns and
the lattice's cells (The projected torso). The rig refuses either layer with
`LayerGeometryError`, which `@ikijs/mcp` reports as `{ ok: false }`. The
body's mesh is cut on every lattice row line inside its box, the hips' line
and `yFull` among them, each gap split into rows at most 48 px tall, so no
triangle drags the legs along with the waist.

**The hips**, the weight-0 line, by the first rule that applies:

1. the leg split: the top edge of the first body row, 0.35–0.75 of the crop's
   height down, holding two or more opaque runs (`rowRuns`) each at least 0.1
   of the crop's width, with a gap between two neighbouring ones that is a split.
   Followed down row by row (the next row's gaps that overlap the open ones;
   the space beside a row's first and last run is the exterior), a gap is a
   split when it (a) reaches the crop's last row or the exterior, a gap that
   merges into the exterior, as under a shorter leg, included; or (b) closes in
   the crop's last tenth, the feet together, unless the canvas cuts the crop,
   where a closed gap is a hole; or (c) closes and opens again within 0.05 of
   the crop's height below, in columns that overlap it, the knees touching,
   and that gap is a split in turn. Any other closure, a hole or a notch open
   only upward such as the spaces beside a hoodie's drawstrings, is no split
   and the search goes on;
2. the cut: a body crop that reaches the canvas's last row, as a waist-cut
   bust does, is planted at its bottom edge;
3. otherwise, half the body's height under its top.

**The keyforms**, keyed at rest and at each extreme. Each offset is the one at
the + extreme on a weight-1 point p = (x, y); H is the body's centre x on the
hips' line, and the − extreme mirrors the shift and the angle (the narrowing
holds):

| Warp (in this order)       | Stops      | Offset at the + extreme                                                 |
| -------------------------- | ---------- | ----------------------------------------------------------------------- |
| `ParamBodyAngleX`          | −10, 0, 10 | x by `bodySlide`·hh − `bodyNarrow`·(x − H.x): slides, narrows about H.x |
| `ParamBodyAngleY`          | −10, 0, 10 | y by `bodyBow`·hh: + rises, − bows                                      |
| `ParamBodyAngleZ`          | −10, 0, 10 | a clockwise rotation about H by `bodyRoll`                              |
| `ParamAngleX` (the follow) | −30, 0, 30 | BodyAngleX's field at `bodyFollowX` of it                               |
| `ParamAngleZ` (the follow) | −30, 0, 30 | a clockwise rotation about H by β = `bodyFollowZ` × `bodyRoll` (1.2°)   |
| `ParamBreath`              | 0, 1       | y by `breath`·hh (0.03): the shoulders' breath                          |

**When the torso draws the neck.** The top of a straight neck can show
beside the jaw when the head turns, looks up and rolls to the same side.
If the face has no neck island and the body's top reaches more than two
pads above the highest pivot, the warp divides the span from one pad
above that pivot to the top of the paint into four cells. Neither the
chin's cell nor a shoulder's participates in the bend.

Let `h` be that span in pixels, `t` the fraction up it clamped to [0, 1]
and `d = min(h, hh)`. At AngleX +30 the projected turn adds
`0.36 × face × d / hh × smoothstep(0, 1, t)` to each row's x, using the
solved face slide in px. Parallax adds `face × d / hh × t²`. At AngleZ +30
both add `d × t² × sin(ROLL_DEG − β)`, the horizontal reach of the head's
own roll. Negative angles mirror both. Each shift is constant across a row
and eases into the bend above the shoulders. A straight shear all the way
to the base left a kink in the neck outline on Mint. AngleY contributes
nothing to the body warp.

**The head on the body.** The warp already moves the chin's cell, so the head
deformer's own bindings are what the body leaves:

- **Breath.** The cell lifts the chin 0.03 hh, so the head's own breath is
  (`breathHead` − `breathBody`)·hh, a 0.01 hh drop, and its net is still
  0.02 hh. The neck island's own (`breathBody` − `breathHead`)·hh, relative
  to the head, lands it at 0.03 hh with the shoulders.
- **AngleZ.** At ±30 the follow rolls the chin's cell by exactly β (the cell
  is a pure rotation there), so the head's own roll is `ROLL_DEG` − β
  (12.8°) and its world roll stays 14°. The neck island undoes the head's own
  roll only, so it rides the torso; the long hair hangs against the world
  roll.
- **BodyAngleZ alone.** The head's own roll is 0, and its world roll is the
  body's: 4°, and 3.5° more at a `legs.sway` of 1 (`bodyLean`). Long hair hangs
  under it as under the head's own roll (Roll, below); a side lock rolls with
  the head.
- **BodyAngleX, BodyAngleY and the AngleX follow** carry the head without
  turning it.

Without a body there is no body warp: `headDeformer` is the root, and rolls
14° and breathes 0.02 hh on its own. The model declares BodyAngleX/Y/Z
("Body Angle X/Y/Z", −10..10) only with a body.

**Provisional values.** Our own, to be picked by eye on Bob's full body; not
yet compared:

| Value         | Rule                                                                         | Provisional |
| ------------- | ---------------------------------------------------------------------------- | ----------- |
| `bodySlide`   | BodyAngleX ±10: the upper body slides this far, hh                           | 0.1         |
| `bodyNarrow`  | BodyAngleX ±10: it narrows by this share of its width, about its centre      | 0.05        |
| `bodyBow`     | BodyAngleY ±10: it rises (+) or bows (−) this far, hh                        | 0.06        |
| `bodyRoll`    | BodyAngleZ ±10 rolls it this many degrees about the hips                     | 4           |
| `bodyFollowX` | AngleX ±30: the body follows the head's turn at this share of BodyAngleX ±10 | 0.3         |
| `bodyFollowZ` | AngleZ ±30: the body follows the head's tilt at this share of `bodyRoll`     | 0.3         |

### The projected torso

`body.angle` (degrees, default 0: the profile's slide, byte for byte) turns the
torso as a rotation projected onto the picture (`torso.ts`): by the angle at
BodyAngleX ±10, and by half of it (`TORSO.follow`) at AngleX ±30, where the
profile's 0.3 is too little to see. The slide moves the chest, its bow and its
buttons as one sheet; here what stands forward travels furthest.

- **A point** at x from the axis goes by x·(cos − 1) + z·sin, z how far forward
  it stands: the chest's depth on that row times 1 − (x / a)², a the shoulders'
  half-width. So the middle travels further than the outline, the far half
  narrows and the near half opens, and the shoulders, level with the spine, only
  draw in. A point past the shoulders has no depth.
- **Under an arm.** From an arm's pivot outward the body goes as at the pivot,
  or its edge parts from the sleeve's and the shoulder seam shows twice.
- **The size** comes off the layers. a is 0.91 of the half-width of the whole
  outline, body and hanging arms, 0.9 hh under the chin (a drawn arm gives its
  own shoulder); an arm's pivot lies 10 to 30 % inside it. The chest is as deep
  as 0.95 of the mean of a and 1.5 hh: off a alone, wide sleeves make it too
  deep.
- **The depth down the body**: 0.15 of that mean down to 0.2 hh under the chin,
  then the rest over 1.6 hh, by s^1.5·(2.5 − 1.5 s), and whole from there on. A
  neck stands close to the spine, so the head hardly moves: at AngleX 30 about 2 px
  less than under the slide on our characters, so a part baked to the head is read
  again.
- **The evidence.** Nine drawings of three characters turned (Stella, bob and a
  girl in a cropped jacket) were laid over their fronts, 27 to 43° by
  the fit. One depth curve and one shape across serve all three. Only depth
  times angle is firm: a chest from 0.65 to 1.05 of the mean fits nearly as
  well with the angles moved to match, and small turns were not drawn. The
  neck's depth, the follow and the hips are our own values.
- **The hips.** The angle, not the travel, eases out from `yFull` to the leg
  split; a body drawn without legs has its hips 6 hh under the chin, under the
  picture's edge on a bust. The turn moves nothing up or down, so it need not
  be planted at a cut as the other motions are.
- **The lattice** is finer, cells of at most 48 px, and the body's mesh has its
  columns. The chin and the shoulders each have a small block of cells that
  travels as its centre: the head and the arms ride those cells rigidly, and one
  the curve sheared would tip them. No other line but a drawn
  neck's rows lies within 12 px of a block, where a roll would turn the thin cells
  between over.
- **The hold.** BodyAngleX and the follow add. Each cell keeps a fifth of its
  width with both whole, and none folds at any combination of the warps' stops.
  A chest narrow for its depth is held at the largest angle that keeps both, by
  half degrees, and the echo reports it `clamped`; held to 0 it slides.
- **What an arm hides.** An arm drawn over the body stays in front, so on the far
  side the chest comes in under it: a hand on the chest, or a drawstring beside
  the sleeve (Mint's), slides beneath. `armsBehind` lets the chest cover the far
  arm, as a real turn does, but changes the shoulder at rest; else take a smaller
  angle. Where an arm cut from a picture meets the body, the line can show twice
  by a few px (Wave).
- Start at 10; on our characters 8 to 12 read as a turn. At 15 the lines down
  the chest lean by up to 15 to 19° at BodyAngleX 10, and up to 27° with the
  head's full turn on top. Fine lines on the far half break up at small sizes,
  as the engine shrinks textures without mipmaps.

### The standing legs

`legs.sway` (default 0: everything under the leg split stands still, byte for
byte) moves the hips over planted feet (`legs.ts`), as a weight shift does:
without it a full body turns and leans from the waist over two posts.

- **The poses.** On BodyAngleX the hips shift the way the chest turns; on
  BodyAngleZ they shift against the lean and tilt, the weight on one leg and
  the other's knee let in; on BodyAngleY −10 they sink and both knees go out,
  and on +10 they hardly rise, the legs being straight already. The head's turn
  and tilt take 0.35 and 0.2 of the first two. Everything above rides along,
  the arms and the head as it hangs from the warp.
- **The lean.** A hip shift alone would carry the head against the lean, so
  the chest rolls a further 3.5° over the hips on BodyAngleZ: the figure bends
  into an S and the head ends a little to the side it leans to.
- **The lines.** The hip joints lie a little over the leg split, the ankles 0.1
  of the way from the soles up to it. The knees lie where the legs stand nearest
  each other between 0.6 and 0.72 of that way, the bulge of drawn knees (0.67 on
  Mint and silver-hood), and at 0.6 where the gap does not open again by a
  twentieth at 0.72 (Ember's narrows all the way up). It is one gap that is
  followed, the one nearest the chin's axis at 0.6 (a coat's tail beside a leg
  leaves another); knees that touch over a stretch bend at its middle. At 0.6 on every figure,
  Mint's and silver-hood's legs bent under the kneecap, and on a sink the knee
  stood in the gap as a corner. Between two
  lines the motion is linear, so the lattice has those rows and no others
  below the ramp, and a shin or a thigh stays straight. From the ankles down
  nothing moves.
- **The knees** go each by its own shift, blended over the gap between them on
  their row (`rowRuns`; at the axis when they touch at 0.6 already), and over 0.012 of the height at least, for knees that
  touch. So a knee goes as one piece, but for up to 12 px of its
  inner edge where the blend ends on a column the lattice already has, and on a
  gap narrower than that least its inner edge goes less. A knee let in takes 0.65
  of the gap at most, or it would fold it.
  The lattice has a column at each end of the blend, on a lattice of any width.
- **Sizes** are shares of the height from the soles to the chin, not of the head
  unit: by the head, a short body under a big one would sink a quarter of its
  legs and lean the wrong way.
- **Under `body.angle`** the hips turn after the chest by 0.6 of its angle,
  easing to nothing at the ankles, where alone it eases out at the split.
- **A cut body** whose legs show is held at the cut, where its feet would be,
  and its knees stay straight, their row not being in the picture.
- **The hold.** By tenths, to where no cell comes to less than a tenth of its
  area (the fold report's collapse) and none loses four fifths of its width
  under `body.angle`; the echo reports it `clamped`. Without two legs drawn
  apart (a bust, a long dress) it is held at 0.
- **The evidence.** The values are our own, picked by eye on one figure moving
  and then looked at on three others (Mint, mint-locks, silver-hood): the same
  values stand on all four. At 1.5 the poses still
  hold on the first and the leg kinks at the ankle.
- A skirt drawn on the body goes with it, its hem read as the split, and looks
  right but stiff. Cut apart and worn (`customParts` on `bodyWarp`), it can
  swing on springs of its own.

## The arms

With an `arm_L` or `arm_R` layer — one drawing of the whole arm, hanging,
its shoulder at the top — the arm hangs from the body warp as three parts on
two nested matrix deformers (`arms.ts`). An arm needs a `body`:
`parseLayerRoles` and the generator's own checks refuse one without it
(`auto-rig: arm_L needs a body layer …`), which `@ikijs/mcp` reports as
`{ ok: false }`.

**The pivots**, read off the widest opaque run of each crop row
(`rowRuns`); a row without one, or a layer without runs, reads as the whole
crop row:

- r_u, the upper arm's half-width under the deltoid cap, is half the median
  width over the rows 0.10–0.30 of the crop's height down;
- the shoulder pivot lies r_u under the centre of the first painted row, at
  the run centre of the row it lands in (r_u rows down, rounded);
- the elbow pivot is the centre of the row 0.42 (`ELBOW_AT`) of the way from
  the shoulder's row to the last painted row (an arm drawn with its hand),
  at that row's run centre;
- the cap radius is half the elbow row's run + 1 px, kept inside the crop.

Pivots are on the 0.01 grid. An arm too short for its width to put the
elbow's row under the shoulder's would rig inverted, so the rig refuses it
with `LayerGeometryError` (`{ ok: false }` from `@ikijs/mcp`). Each shoulder
is one of the body warp's pivots, so its cell is all weight 1 (see The body):
the arm rides the upper body rigidly — it lifts with the shoulders' breath,
rolls with BodyAngleZ and the follow of AngleZ, and slides on BodyAngleX
without being narrowed. Under `body.angle` the chest slides beneath a hand drawn on
it (The projected torso).

**The meshes.** All three parts are cut from the one crop: they share its
box, transform and texture rect (`partIdsOfRole` names them for the host), and
the bands meet on the seam, the elbow pivot's row. The upper arm (`arm_X`, the
role's own id) is the band from the crop's top to the seam; the forearm
(`forearm_X`) is the band from the seam to the crop's bottom alone. The elbow
cap (`elbow_X`) is its own part on `forearmDeformer_X`, centred on the elbow
pivot above the seam. Iki has no glue between meshes, and two bands hinged at
a seam open a wedge as wide as the arm on a bend; the cap turns about its own
centre, so it rotates into itself and keeps the joint covered at any bend.

The cap is drawn behind the upper arm, so at rest it is hidden and paints
nothing twice; a bend uncovers only the wedge the bands open. Its edge is not
a circle but the arm's contour, per ray: from the elbow, on each of 13 rays
over 0..π (15° apart), the generator walks 1 px at a time while the point is
strictly inside the widest run of its crop row, and stops `CAP_INSET` (3 px:
the contour's antialias column, a texel of the engine's linear filtering, one
spare) short of the exit (none on the two seam-end rays, so the cap meets the
bands' corners at a bend; 2 px on the next, 3 on the rest), at most the cap
radius and at least 1 px. A fan of
12 triangles fills that boundary less a ring, with the crop's own UVs; the
ring is `CAP_RIM` (0.25) of the cap radius wide and its UVs sweep the seam
row's edge cross-section round the arc (the right edge on the right half, the
left on the left), the outer vertex at the column just past the run (the
antialias column, clamped to the crop's first or last column when the run
fills the crop) and the inner one the ring's width in columns inward, so the
exposed wedge carries the painted line and fades as the painted edge does.
Both constants are our own.

**The deformers.** `armDeformer_X` is a matrix deformer hung from
`bodyWarp` at the shoulder; `forearmDeformer_X` hangs from it at the elbow.
Each has one `rotate` binding on its parameter:

| Parameter                        | Name              | Range, default | Turns                                                                     |
| -------------------------------- | ----------------- | -------------- | ------------------------------------------------------------------------- |
| `ParamArmL` / `ParamArmR`        | Arm L / Arm R     | −8..32, 0      | the arm about the shoulder, 1° per unit                                   |
| `ParamElbowL` / `ParamElbowR`    | Elbow L / Elbow R | −10..90, 0     | the forearm about the elbow, 1° per unit                                  |
| `ParamArmL` / `ParamArmR`, drawn | Arm L / Arm R     | −12..12, 0     | a drawn arm (`drawnArms`) about its given shoulder, 1° per unit; no elbow |

A positive value raises the arm outward on either side: a rotation is
CCW-positive, so an arm whose shoulder lies right of the body's axis (+x, the
character's left) turns CCW for +, and one left of it CW. The elbow's + is
the opposite turn: it bends the forearm toward the body, the flexion of a
hanging arm (hand to the belly or hip), and its − bends it a little outward.
Both ranges are our own, picked by eye on street: the shoulder runs from 8°
across the body (where the arm rests against the hip) to 32° out (past 30° the
sleeve's dome lifts off the shoulder line and bare skin shows); the elbow from
10° outward to 90° inward. The playground's sliders step by (max − min) / 100,
so each span is chosen to put 0, half the max, the max and the min on a step
(0.4 and 1). Both elbows at 45+ with the shoulders at 0 cross the hands in
front of the body: drive that pose with a little shoulder raise. Each pair is
declared only with its arm layer, after Body Angle X/Y/Z.

**Draw order:** hair_back < body < forearm_bent_L, elbow_L, forearm_L, arm_L,
forearm_bent_R, elbow_R, forearm_R, arm_R < ear_L, ear_R < face … < brow_R < hair_side_L, hair_side_R < hair_front <
forearm_pose_L, forearm_pose_R. The upper arm draws over the forearm, which
draws over the cap.

**The pose forearm.** A `forearm_pose_L` / `forearm_pose_R` layer (it needs
its arm: `auto-rig: forearm_pose_L needs an arm_L layer …`) is a second
forearm drawn raised, standing up from the elbow, that takes the hanging
one's place as the arm goes up (`forearm-pose.ts`). Its geometry is the shoulder rule run from
the bottom: r_e is half the median width over the rows 0.10–0.30 of the
crop's height up from the crop's bottom, and the pivot lies r_e above the last
painted row, at the run centre of the row the pivot lands in. The rig does not use that pivot: the part sits on
`armPoseDeformer_X`, a child of `armDeformer_X` pivoting at A's elbow, so
`ParamElbowX` never moves it and the shoulder still carries it; the
composer puts the drawing's elbow end on that pivot and `measure_layers`
warns when it is off. The part's mesh is one quad.

**The raise.** `ParamArmPoseX` is the arm swinging up toward the viewer, seen
from the front (`raiseWarp`, 1D `warps` on the two forearms). `v` of the way up
a forearm shows |cos(πv)| of its length, stops every 0.125, never under
`SHORTEST` (0.2, our own, picked by eye on ember: a forearm pointing at the
viewer still shows its hand). The hanging one shortens toward the elbow over
0..0.5, along the line from the elbow to the middle of its paint
(`hangingAxis`);
its rows close up and slide along that line, so the elbow's row stays whole and the
seam with the upper arm does not open; the pose forearm grows along
the upright over 0.5..1. On the other's half each is flattened onto the elbow,
where nothing is drawn, and they change places within 0.01 of the middle, both
short: neither is ever translucent. The elbow cap, which turns under the upper
arm, still fades 1 → 0; the upper arm stays. Until editor 0.57.0 the switch was a
crossfade of the two, and a wave showed both hands for its first frames. The
fold report exempts the two (`RAISED_BY`), and no patch may land off the stop
where they are as drawn.

| Parameter                                   | Name                                | Range, default | Does                                                                |
| ------------------------------------------- | ----------------------------------- | -------------- | ------------------------------------------------------------------- |
| `ParamArmPoseL` / `ParamArmPoseR`           | Arm Pose L / Arm Pose R             | 0..1, 0        | 0 the hanging forearm, 1 the drawn one, the arm swinging up between |
| `ParamArmPoseAngleL` / `ParamArmPoseAngleR` | Arm Pose Angle L / Arm Pose Angle R | −15..15, 0     | the pose forearm about the elbow, 1° per unit                       |

A positive value tips the raised hand outward, away from the body, mirrored
per side. The pose forearm points up from its pivot where the hanging
forearm points down, so its rotate binding takes −side × the value: the
elbow's multiplier, which gives the shoulder's reading. The range is our own,
picked by eye on street, the span 30 putting 0, ±7.5 and ±15 on the slider's 0.3
steps. The pair is declared only with the layer, right after that side's
Elbow. It is measured out of the head: a rest render does not show it, so
`createLayerSetMeasurer` keeps it out of the opaque union and the per-role
edges, while recording its `rowRuns` (as it does an arm's: see The drawn
arm).

**The bent forearm.** A `forearm_bent_L` / `forearm_bent_R` layer (it needs
its arm: `auto-rig: forearm_bent_L needs an arm_L layer …`) is a second
drawing of the hanging forearm, in its place on the canvas, with the hand as it
is held once the elbow bends (`forearm-bent.ts`). A hand hanging at the side
shows its thumb edge and one on the hip its back, and no turn of one drawing
gives both. Its part is the band of its own crop below the elbow's row, on
`forearmDeformer_X`, so the elbow turns both alike; a layer that does not cross
that row is refused, since its top would not meet the upper arm.

`ParamElbowX` chooses, and no parameter is added: up to `BENT_FROM` (30°, our
own: idle motion and a relaxed bend stay under it, a hand on the hip is near 75)
the hanging one shows, past it the bent one. The hidden one is flattened onto
the elbow, as in the raise, and the two change places within `BENT_STEP`
(0.01°), so neither is ever translucent. It is a cut from one drawing to the
other: sleeves that agree hide it, and a motion that swings back and forth over
30° flickers the hand, so keep a swing to one side of it. With a pose forearm on
the same arm the raise shortens whichever shows. Two 1D warps on one mesh are
summed, and two flattenings would turn it inside out, so each forearm then has
one `warp2d` on `ParamArmPoseX` × `ParamElbowX` instead, which no patch can
target; without one, a patch is refused at the swap's two stops. The fold report
exempts the hidden forearm (`BENT_BY`, `bentAway`), and the bent one stays out of
the opaque union, as the pose forearm does.

**The drawn arm.** A picture can draw an arm away from the body, so no
shoulder-to-hand reading of its rows would find a shoulder or an elbow. The
generator input `options.drawnArms` (`DrawnArms`, `{ L?: { shoulder }, R?: {
shoulder } }`) gives each such side its shoulder, a canvas pixel `[column,
row]` inside that arm layer's `bbox`. It is an input, not a role: the layer
keeps its role (`arm_L` / `arm_R`: its draw order after the body, the body
requirement, the parameter ids), and a drawn arm is not told from a hanging
one by its shape. A given side rigs as one rigid meshless part `arm_X` (the
role's own id alone: no `forearm_X`, no `elbow_X`) on `armDeformer_X`; the engine draws it as its
full-box quad.
`armDeformer_X` hangs from `bodyWarp` with its pivot at the given pixel's
centre, on the 0.01 grid, and that pivot joins the body warp's, so the arm
rides the upper body as a hanging one. It has the one `rotate` binding on
`ParamArmL` / `ParamArmR`, with the hanging arm's sign (CCW-positive right of
the body's axis, CW left of it), over a range of its own, `DRAWN_ARM_RANGE`:
−12..12. There is no elbow, so `ParamElbowL` / `ParamElbowR` is not declared
for the side, and a `forearm_pose_X` or `forearm_bent_X` layer on it is refused (each
needs an elbow, which a drawn arm has not). The range was picked by eye on 2026-12-13
from stills of a demo picture (one hand raised in a wave, one on the chest)
rendered at −16..32: at the upper end a thin second line begins to show
along the top of either shoulder (the body's own outline beside the arm's);
from +16 it is plain and the arm resting on the chest lifts clear of the
torso, and at +32 the raised hand reaches the hair. The lower end stops
where the hand on the chest climbs to the collar (−12 to −16). Neither
shoulder opened a gap or a step anywhere on the ladder. The span 24 puts 0
and both ends on slider steps (0.24 each). Every input is checked before any rigging
(`checkDrawnArms`) and a refusal throws `DrawnArmError`, its message starting
at the field's path (`drawnArms.L.shoulder`): not a plain object, a key but
`L` / `R` or `shoulder`, a shoulder that is not two finite numbers, a pixel
off the canvas or outside the arm's `bbox`, a side without its arm layer, a
pose or bent forearm on the side. `{}` and absent change nothing. A hanging arm and a
drawn one can share a model, one on each side.

**An arm behind the body.** A picture can draw the jacket or the chest over
the sleeve, where the rig lays an arm on the body whole. The generator input
`options.armsBehind` (`("L" | "R")[]`) names the sides whose upper arm the
body hides: `arm_X` gets an `occlusion` by `body` with the one stop amount 1,
so the same at every angle, and the forearm and the elbow cap pass in front
as before. It is not a draw order: under the body, the upper arm would also go
under its own elbow cap, whose round would show. The arm layer is drawn on
under the body's edge, its shoulder round whole, and the pivot is read off it
as ever. Cover is the body's alpha of 0.5 and up, so the soft half of its edge
blends with what lies behind the arm, not with the arm: a contrasting back
hair shows there as a hairline, which is the art's to darken. The elbow has
to hang clear of the body: the cap is not hidden, and where the body covers
the joint its round lies on the jacket. `checkArmsBehind` refuses with `DrawnArmError` at the field's path
(`armsBehind[0]`): not an array, an entry but `"L"` / `"R"`, a side twice, a
side without its arm layer, and a side in `drawnArms`, which is one piece with
no forearm to pass in front. A custom part's `occlusion` cannot name such an
arm in `by`: the format allows no occluder that is itself occluded.

The measurer keeps an arm out of the head's width: `createLayerSetMeasurer`
folds neither `arm_L` / `arm_R` nor the pose or bent forearms into the opaque union
the head's half-width is read off at the eye row, nor into the per-role
edges, while recording their `rowRuns`. A hand raised beside the head would
be read as head; a hanging arm never reaches the eye band, so it moves
nothing there.

## The rig plan and the fit

`options.rigPlan` tunes a character from the profile. It has six groups,
each field named `group.key`; a field not set is the profile's:

| Path                  | Was `style.`    | What it tunes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `turn.amount`         | `turn`          | the whole turn — plate, features, hair, the eyes' foreshortening, the far ear's narrowing; ignored when `turnTargets.eyeShift` is given, which fits it instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `turn.angle`          | —               | degrees at `turn.amount` 1 (default 34). Projection turns to amount × angle up to 45°. A zero angle selects parallax and the profile’s nod. See the projected turn.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `turn.featureLead`    | `featureLead`   | the features' lead over the plate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `turn.eyeForeshorten` | —               | how much the far eye narrows (and the near one widens) as the head turns — the eyes and the front hair's follow of the far eye's corner over its rows, nothing else; turn only, never the nod; ignored when `turnTargets.farEyeRatio` is given, which fits it instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `turn.noseLead`       | —               | how far the nose leads the plate on the turn (the lead over the plate, not the plate's own slide); turn only, the nod's nose is untouched; ignored when `turnTargets.noseShift` is given, which fits it instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `turn.farEar`         | —               | how far the far ear's outer edge follows the plate on the turn, as a share of the plate's slide (0: it holds and the head slides over it, about half of a default-sized ear going under the face; 1: it rides with the face and stays whole)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `nod.angle`           | —               | degrees down at ParamAngleY −30 (default 22, maximum 30), 0.88 of that up at 30. Requires a positive `turn.angle`. Set 0 for the profile’s nod. See the projected nod.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `hair.follow`         | `hairFollow`    | the bangs’ angle over the head’s under projection, up to 1.2 and at most 45°. Under parallax, the front hair's share of the plate's turn from the grade's end row down (never less than the back hair's own, 0.3 of the plate's turn: a share under that has no effect); above that row its ride over the back hair's turn eases evenly to `hair.crown` of itself (0.25 by default) at the hair's top, at every setting while `hair.surface` is 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `hair.outlineFollow`  | `outlineFollow` | the front hair's outer edge's share of the turn, where it draws the head's outline (never less than the back hair's own turn, 0.3 of the plate's; at 0 the outline turns only as the back hair does); above the grade's end row its ride over the back hair's turn eases to `hair.crown` of itself at the hair's top, as the bangs' does; more on each row where the back hair paints behind that edge through every turn and nod, up to the front hair's follow there (`hair.follow`; over the far eye's rows, as far as that eye's corner goes). On its cap (its rows above the far eye's), with `hair.surface` at 0, the turn — alone or with the nod and the roll — never puts the outer edge further outside the back hair painted behind it than the nod alone puts it. Where the nod alone keeps it inside, the edge never leaves the back hair. The nod follows the arc described below. A cap row whose back hair at rest leaves its edge's own pixel bare draws the outline itself and is not bound (in a cell it shares with a blended row it eases toward the back hair's motion). Under a blended cap row at or below the plate's top the blend ramps out evenly in distance, bound rows or not, to nothing at the first vertex row at or below the eyes' top (where the far eye's lead is whole; stepped up while it lies under the irises' top, never past the row under the cap's last; the mesh gains rows there, inside its box, where it had fewer than three), and no cap row blends less than the one under it. The blend is per vertex column: it holds a cap row's bound edges, and in toward the axis it falls as fast as each cell can lean (no cell's width at a full turn changing by more than a quarter of its rest width beyond today's and the cut's), so the bangs over the face keep riding the face. The ride above the eyes is as it is with `hair.surface` at 0. |
| `hair.crown`          | —               | the share of its ride over the back hair's turn the front hair keeps at its top row (absolute; no cue): 1 slides the front hair with the face as one sheet, 0 turns its top row as the back hair does and bends the strands through their middle. Applies from the top row to the grade's end row, the whole front hair and its outline's ride; the ride above the eyes is as it is with `hair.surface` at 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `hair.surface`        | —               | the share of the crown surface's turn above the eyes (absolute; no cue; 0: off, the rig of before): the front hair's ride over the back hair's turn follows the dome `fitCrown` reads off its outline instead of `hair.crown`'s grade, and both hair layers roll about it, carried by the back hair's turn (see the crown surface). It needs the front hair's measured rows to draw a dome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `hair.sway`           | `sway`          | how far all of the hair swings behind a turn, a nod and in idle, as a multiple of the rig's own (Hair sway)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `eyes.blink`          | `blink`         | how far the upper lid comes down at the eye's ends, over the eye's height (its middle lands lower, along the lower lid)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `body.angle`          | —               | the degrees the torso turns to at ParamBodyAngleX 10, and half of them with the head at ParamAngleX 30, as a projected rotation in place of the profile's slide (absolute, at most 15; 0: off, the rig of before; 10 a natural full turn): see the projected torso. Needs a `body`; without one the echo reports it `clamped` at 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `legs.sway`           | —               | how far the hips move over the planted feet as the body turns, leans and sinks, the legs leaning and the knees bending with them, as a multiple of our own poses (absolute, at most 1.5; 0: off, the rig of before; 1 the poses as picked): see the standing legs. Needs a `body` whose legs are drawn apart; without one the echo reports it `clamped` at 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Defaults, hard ranges, recommended spans (the span our candidates rendered
without a defect on our own characters; at the top end `turn.amount` and
`turn.featureLead` start to crowd the far eye against the head's edge on some
art), steps and the poses each field shows at live in `RIG_PLAN_FIELDS`
(`describe_rig_plan` over MCP) — this document keeps no second copy of the
numbers. A value out of range, a group or key not in the catalog or a
non-object throws `RigPlanError`, whose message starts with the field's path
(`rigPlan.turn.amount 4 is outside [0, 3] (recommended 0.7–1.3)`). The old
`options.style` is removed with no alias: passing it throws `RigPlanError`
with the field map above.

`turn.eyeForeshorten` and `turn.noseLead` are solver-local: they start the
fit's own foreshortening and nose lead, and move nothing the fit does not
(`turn.amount` and `turn.featureLead` move the whole turn). The product
`turn.amount × turn.eyeForeshorten` must stay ≤ 4 — the fit's own bound on the
eyes' foreshortening, which keeps the far eye at a fifth of its width at the
most — and `resolveRigPlan` refuses a plan past it before any target is read,
so it also refuses a plan whose `amount` an `eyeShift` target would then
override. Provenance: both fields' ranges are planner choices (`noseLead`
mirrors `amount` and `featureLead`; `eyeForeshorten` is [0, 2] under the
product rule), and their recommended spans and steps are provisional until an
A/B on our own characters picks them — never read off a sample.

`options.onRigPlanResolved` is called for every model that validates, with or
without a nose, with a `RigPlanReport`: `requested` (the plan as passed, `{}`
for none), `effective` (every catalog path to the value the rig built with —
`turn.amount` as the fit's final amount, so it is the room's bound when the art
cut it; `turn.eyeForeshorten` as requested unless `farEyeRatio` fitted it, then
the fitted narrowing over the amount the fit started from; `turn.noseLead` as
the nose's lead the fit built, over the profile's, or the requested value where
`turn.amount` or `turn.featureLead` is 0 and there is no lead to measure it
against), `clamped` (`{ field, bound }` for a plan-owned field the art's room
cut, `hair.follow` past the projected limit, an explicitly positive `nod.angle` at bound 0
when `turn.angle` is 0, `body.angle` at bound 0 without a `body` or at the angle a
chest narrow for its depth is held at, `legs.sway` at bound 0 without two legs
drawn apart or at the sway its cells are held at, and `hair.surface` at bound 0 where the front hair draws no dome or has no
vertex row above the start row) and `overriddenBy` (path to the `turnTargets`
cue that fitted it instead, or to `rigPlan.turn.angle`, for explicit settings of
`hair.outlineFollow`, `hair.crown` and `hair.surface` under projection).

`options.turnTargets` are the cues `measure_turn_reference` reads off a front
and a turned image. With none, the profile itself renders and the report says
what the cues then read. A given cue is fitted by the one knob it reads, and
owns the plan field it fits — the plan's value for that field has no say
(the echo's `overriddenBy` names it):

| Cue           | Owns                                                                         |
| ------------- | ---------------------------------------------------------------------------- |
| `eyeShift`    | `turn.amount` (and a positive `turn.angle`: the head turns to their product) |
| `farEyeRatio` | `turn.eyeForeshorten`                                                        |
| `noseShift`   | `turn.noseLead`                                                              |

`turn.featureLead`, `nod.angle`, `hair.*`, `eyes.blink`, `body.angle` and `legs.sway` are never fitted.

- `eyeShift` (the eye pair's slide against the head's silhouette, over its
  half-width) by the turn's amount, up to 3× the profile's (under a raised
  `turn.angle`, up to 45°) — past that, or
  past the art's room, it is clamped. Under `turn.angle` the hair's outline
  goes back as the eyes go forward, so at 28° the cue reads 0.24 to 0.34 on the
  corpus, and `silhouetteRatio` 0.97;
- `farEyeRatio` (far/near eye width, over the same at rest) by the eyes'
  foreshortening — the profile's 0.8 / 1.05 is 0.76;
- `silhouetteRatio` by the hair layers' width at full turn (0.8–1.2), or the
  plate's when no hair draws the silhouette — a plate with ear islands
  narrowed only as far as the far ear allows (below), past which it is
  clamped;
- `noseShift` / `mouthShift` by that feature's own shift (no slower than the
  plate under it, no further than its room).

A cue out of its knob's reach is refused (`TurnTargetError`, naming the
attainable range), except `eyeShift`, and a `silhouetteRatio` past the far
ear's room, which are clamped. `DEFAULT_TURN_TARGETS` is the profile's turn
in the cues' units for a head whose silhouette at the eye row is back hair
about 1 hh wide: 0.23 / 0.76 / 1. The eye cue subtracts
the silhouette's own shift, so a head whose front hair or a `hair_side_*` lock
draws its silhouette at the eye row — and rides the face — reads a smaller
eyeShift for the same turn.

The room the turn is bounded by, the whole turn scaled down to fit it (with a
nose or without one):

- the far eye's far corner stays inside the plate's outline on its row —
  unless a side strand frames that eye, which then covers the outline there;
- the chin stays over a neck the face paints (its shift at most that neck's
  half-width), or the neck's hidden top would come out from under the jaw; a
  neck drawn on the torso bounds nothing (see Known limits);
- the far iris goes no deeper under its bangs' strand (`strandEdges`) than it
  is painted — best effort: a strand that leaves less than half the profile's
  turn is left to overlap, and `strandOverlap.held` is `false`;
- the nose and the mouth keep 5 % of their row's half-width inside the plate
  (a profile shift past that is cut, and listed in `clamped`);
- on every row of the ear islands, the head moves at least as far on the far
  ear's line as that ear's outer edge (`earFar` of the plate's slide, 0 by default: the
  head never moves back off the ear), or its
  tucked strip would show: without hair, a fitted `silhouetteRatio` narrows
  the plate only that far (the rest is cut, and listed in `clamped`). A
  higher `turn.farEar` asks more of the head there, so it cuts such a
  `silhouetteRatio` sooner: at 1, to no narrowing at all.

The report is measured, not predicted: every cue is re-read the way the engine
draws it — each part's mesh vertices through its baked grid, or its own
keyforms, at the stop, then linearly across the mesh triangle the point sits
in (for the plate, the head island's). The shift cues are fractions of the
head a render spans at the eye row (the measured silhouette, or the plate's
painted edge there), as `measure_turn_reference` takes them. `holdBase` is the
measured head half-width (the plate's crop half-width standing in when none
was measured); `depths` each family's shift at ±30 as the depth a rotation
would need for it (`shift / sin 30°`), in `holdBase` units; `radius` the
curvature the plate would need to put the eyes that far in front of its edge.

## Patches

`options.patches` corrects a generated rig where its shape is wrong at one
stop (a lock that crosses the cheek at AngleX −30) without hand-editing the
model. A `displace` op adds a delta over a region at one authored stop.
Retune the layout or `rigPlan` and re-rig to apply it to the new shape.

- **Target** — a feature grid (`eyeWarp_L`/`_R`, `browWarp_L`/`_R`,
  `noseWarp`, `mouthWarp`) or a mesh part with warps (`face`, `hair_front`, …).
  `bodyWarp` and the matrix deformers are refused. For a grid, `at` names
  both `ParamAngleX` and `ParamAngleY`, each −30, 0 or 30, never both 0.
  For grids and meshes an AngleX patch blends linearly from the authored
  stops −30, 0 and 30. Each internal 5° sample
  takes weight `max(0, 1 − |sample − AngleX| / 30)` on that row. For a
  part, give one parameter at a warp keyform value, never
  `ParamAngleZ` or `ParamBodyAngleZ`: they roll the deformers the part hangs
  under, which would turn the displacement off the screen axes.
- **Region** — fractions of a role's REST layer box, origin top-left, y down,
  free to reach past the box. A target point (a grid's lattice point, a
  part's mesh vertex) takes the whole of `by` when its rest position lies
  inside, a smoothstep share within `falloff`, nothing beyond.
- **Units** — `by` and `falloff` are in face widths (the `face` layer's crop
  width), on screen axes: +dx toward the viewer's right, +dy down.
- **Rounding** — the contributions to an offset are summed in sorted order
  and rounded once, as the generator rounds it. Projected grids use 0.001 px,
  parallax grids 0.1 px. A part uses 1e-4 of its width and height. Op order
  never changes the model.
- **Where it applies** — after the parts and grids are built, before
  validation and the turn report, so the report describes the patched rig.
  Every op is checked before any keyform changes: a refusal rigs nothing.
- **Refused** — a malformed op or unknown key, target, role or stop; the rest
  stop (the drawn art; patch a stop at ±30 instead); a part's by-design
  closure (`SHUT_BY` at 0, `RAISED_BY` off its drawn end, either stop of `BENT_BY`'s elbow), which the fold check exempts (the lip set's at every opening) unless the part is
  turned inside out there, so a collapse made there would never be reported; a region that catches none of the target's points.
  Each throws `PatchError`, `patches[i]…`, naming what there is instead.
- **Echo** — `options.onPatchesApplied` gets a `PatchReport` per op: points
  (or vertices) moved of all, a grid's columns and rows, the largest move.

## Custom parts

`options.customParts` adds a part the auto-rigger has no role for (a hairpin,
a twin tail, a bow on the chest). Each entry is `{ id, layer, anchor, tie, after, deformer?, rigid?, occlusion? }`:
the part's own canvas-sized layer (`fileName` and its alpha `bbox`, as a role
layer's), the role whose layer it is fixed against, where it meets that layer
(`tie`, canvas px, inside both boxes), and the role it is drawn after.

- **Drawn** — right after the last part of the `after` role (a role with
  several parts, an arm, puts it after the last), entries with the same
  `after` in list order; every part's `order` is then its index. The part's
  box is placed from `layer.bbox` as a role's is, tint white.
- **Plain mesh** — a uniform grid of `round(w / 20)` by `round(h / 20)` cells,
  at least one each, the winding of every other grid. No warps and no
  bindings: the part rides `headDeformer` and moves with the head, nothing
  more. With a projected nod the head’s diagonal correction is added as a
  warp2d (see the projected nod).
- **On the body** — with `deformer: "bodyWarp"` the part rides the torso's warp
  instead, as the body's own drawing there does, and nothing of the head
  reaches it. The set needs a `body` layer. A part that reaches past the body
  widens the warp's lattice (The body). Its motion on the rig's parameters is
  the body's; a bake moves it on a parameter `extraParameters` declares, and
  is refused on any other.
- **Kept out of the head's measurement** — a custom layer is never in the
  layer set the turn, the frame and the grids read, so adding one changes
  nothing else: the model without it is the model with it minus the part
  (and the `order`s), and the turn and rig-plan reports are equal. One worn on the body whose box, grown by its bakes' pushes, leaves the body's lattice is the exception: the body warp's lattice is
  wider, so its lines, the body's mesh and where `body.angle` and `legs.sway`
  are held can differ. A custom part is also
  built after the patch replay and the role loops, which look every part up by
  role, so a patch aimed at it is an unknown target.
- **Occlusion** — `occlusion: { by, parameter, stops }` hides the part where
  other parts cover it (`IkiPart.occlusion`, drawn by the engine; the amount
  is linear between the `{ value, amount }` stops, held past the first and
  last). Use the stops as a short switch, amount 0 a degree or more off
  rest (twin: 5) so the rest pose never sits on the switch, and the idle turning
  the head through it is expected; a long band turns the covered art
  translucent. `by` lists ROLES of the set, as `anchor` and `after` do, and the
  generator writes the part ids those roles yield (an arm is three parts whose
  ids are the generator's own). Only roles, not another custom part, until a
  character needs one. It is written once
  the custom parts sit among the role parts; no occluder gains a field, so
  the model without the part is still the model minus it.
- **Refused** — `CustomPartError`, `customParts[i].<field>`, before anything
  is rigged: an id that is not a plain identifier, a role's name or a part id a
  role yields, or repeated; a layer or box off the canvas; on `bodyWarp`, a
  set without a body; an `anchor` or
  `after` that is not a role of the set; a `tie` outside either box; any
  `deformer` but `headDeformer` and `bodyWarp`; a `rigid` that is not true or false; an
  `occlusion` with an unknown key, a `by` that is empty, repeats a role or names a role the set lacks (the
  message lists the roles present), a `parameter` the rig does not declare or
  that a physics rig outputs, or `stops` that break the format's rules
  (finite, inside the parameter's range, strictly ascending, amount 0..1; an
  unknown key inside a stop is refused too, stricter than the format, as
  generator inputs are). Once the part is placed, a `by` role that yields a
  clipped part (`iris_L`), a part without a mesh (a drawn arm) or an arm
  behind the body (`armsBehind`) is refused at `customParts[i].occlusion.by[j]`,
  naming the part, since the format would refuse that occluder.

## Extra parameters

`options.extraParameters` declares parameters of the caller's own, a leg
shift or a chest bounce a host or a spring of `extraPhysics` drives, beside
the rig's. It is a list of
`{ id, name, min, max, default }`, all five required (`ExtraParameter`), at
most 16 (our own cap: each adds two fold poses and a panel slider). The
`.iki` format and the engine do not change: the validator takes any
non-empty, unique parameter id with finite numbers.

- **Where they enter** — appended to `parameters` after the eye-set
  parameters, in list order, before `bakes` is parsed, so a bake target names
  one with `param` as it names a rig parameter. They are added after the
  custom parts are checked, so a custom part's `occlusion.parameter` cannot
  name one. Absent or `[]` runs nothing and is byte-identical; with a list
  and no bake, only `parameters` differs.
- **Refused** — `ExtraParameterError`, `extraParameters[i].<field>`, before
  anything is rigged: a list that is not an array or has more than 16
  entries; an entry that is not a plain object or has an unknown key; an `id`
  that is not a plain identifier (it becomes a fold pose's name and a key of a
  `render_poses` or `probe_rig` pose); `__proto__` (a plain identifier, but
  the pose schemas' record parsing drops that key, so the channel would
  vanish from both tools without a word); any `StandardParameter` value,
  declared by this rig or not, so a standard id keeps its meaning for a host;
  an id one of this call's `eyeSets` declares, because declaring one switches
  on its expression and the short fades, and the expression then writes the
  parameter (the same id on a call without that set is accepted); an id the rig already declares, or a repeat; a `name` that
  is not a non-empty string; a non-finite `min`, `max` or `default`;
  `min >= max`; a `default` outside the range (the format checks none of the
  last two, so the generator does).
- **What does not read them** — the idle, the default animations and a custom
  part's occlusion. A host (the playground's slider, an app) writes the
  value, or a spring of `extraPhysics` does, every update; the motion driver
  writes only the ids it drives, so a host's write holds until a spring
  overwrites it, and the store clamps it to the declared range. An extra
  motion or loop may write one, over a spring's value too, and an extra
  expression one no spring drives (`Extra
expressions, motions and loops`).

## Extra physics

`options.extraPhysics` declares springs of the caller's own whose output is a
parameter `extraParameters` declares, so a channel a user used to hand-write
into the `.iki` (a bangs lag driven from the head's turn) survives a re-rig.
It is a list of the format's own `IkiPhysics`: `{ id, input | inputs, output:
{ parameter, scale }, mass, stiffness, damping }`, an input being `{ parameter,
weight, mode? }` with `mode` `"follow"` (also when absent) or `"lag"`. The
type is the format's, so a rig hand-written into a `.iki` pastes in as it is
and there is no second shape to keep in step. The `.iki` format and the
engine do not change: the validator takes a rig whose output is any declared
parameter and whose inputs are declared parameters that are no rig's output,
and the driver, `IkiMotion` and `checkPhysics` read `model.physics`
generically.

- **Where the rigs enter** — appended to `model.physics` after the rig's own
  springs, in list order, `input` / `inputs` kept in the form given, once
  `extraParameters` is checked and appended and before `bakes` is parsed. The
  list `checkCustomParts` reads is the rig's springs alone. Absent or `[]` is
  byte-identical; a set without `hair_front` (no rig springs) gets the
  caller's list alone.
- **Springs only** — a chain segment outputs an angle in degrees for a
  rotation under a matrix `anchorDeformer`; a declared parameter is read by
  lattice bakes on vertices, and a caller cannot declare a deformer.
- **The output** is a parameter `extraParameters` declares, one spring per
  parameter. Refused at `extraPhysics[i].output.parameter`: a parameter the
  rig declares (the idle, the rig or a host owns it; a rig spring's output
  names that spring), an id nothing declares (the message says to add it to
  `extraParameters`), and an output an earlier entry drives (naming it).
- **An input** is any parameter the model declares that no spring drives: a
  rig parameter (`ParamAngleX`, `ParamBodyAngleX`, an arm, `ParamAmbientSway`
  on a set with hair) or a declared parameter a host drives. Refused at
  `extraPhysics[i].input.parameter` / `.inputs[j].parameter`: an id the model
  does not declare, a rig spring's output, and any `extraPhysics` output,
  this entry's own or another's, earlier or later. The format refuses any
  physics output as any rig's input, and the driver reads every target before
  it emits, so a spring fed by a spring would read last frame's value; cycles
  are impossible by construction. A spring that should move like the hair
  takes the hair spring's inputs (`ParamAngleX` in lag mode,
  `ParamAmbientSway`), not its output. A parameter appears once per rig.
- **Ids** are plain identifiers (printed space-separated in the `PHYSICS`
  line), not the id of one of the hair's own (Hair sway, below) whether or not this layer
  set builds them (so a layer added later never breaks the caller's file),
  and not repeated.
- **Numbers** — the format's rules: every number finite, `mass > 0`,
  `stiffness > 0`, `damping >= 0`, any `weight` and `scale`. Stricter than
  the format, as generator inputs are: an unknown key at any level is
  refused, at most 16 entries (one per declared parameter), and constants the
  driver's 1/60 s step cannot hold are refused at `extraPhysics[i]` with the
  engine's phrase: a step map whose spectral radius is over 1, or `damping` 0
  on the undamped boundary `dt²k/m = 4`. That verdict depends on `mass`,
  `stiffness` and `damping` alone, and the driver's guard snaps such a spring
  back to rest again and again, so it jitters in every host under any input.
  `checks.ts` restates the closed form of `springWhy`
  (`packages/engine/src/physics-check.ts`) because the editor does not import
  the engine, and `auto-rig-extra-physics.test.ts`, which does, holds the two
  equal over constants on both sides of the limit. A dead or pinned spring
  is not refused.
- **Errors** are `ExtraPhysicsError`, path-qualified
  (`extraPhysics[i].<field>`, `extraPhysics[i]` for the constants together),
  thrown before any rigging: the model's final `parseIkiModel` would report
  the same faults as `physics[3]...`, a path the caller never wrote, as a
  crash.
- **What the output means, and picking `scale`** — each input is read as
  -1..1 around its default, the wider side of its range being 1. The spring's
  position chases `sum(weight * n)`; the driver writes `default + scale *
(position - the lag inputs' share)` and the store clamps it to the declared
  range. The part's warp is read at that value, so the bake's stops are the
  picture at the spring's output and the end key is what a clamped swing
  holds. A lag input moves the output against the move (the trail), then it
  swings back through the default and settles at the default. The damping
  ratio `z = damping / (2 * sqrt(stiffness * mass))` is a rough guide (under 1
  it swings back, 0 never settles); the sizes are not a formula, since the
  discrete driver at 1/60 s differs from the continuous spring (mass 1,
  stiffness 3600, damping 37.2, ratio 0.31: a unit lag step gave an initial
  displacement near zero and an overshoot of 0.38). A follow input settles at
  `default + scale * weight * n`. `scale` is in the output parameter's units:
  `scale * sum|weight|` over the room on the narrower side of the default is
  the share of the range one instant full step of an input uses, 1 using all
  of it. `2 * scale * sum|weight|` is the
  estimate for one instant end-to-end jump of the input, not a bound on every
  motion (repeated excitation builds up: an accepted lag spring, mass 1,
  stiffness 34, damping 1, driven for five seconds by a 0.93 Hz sinusoid inside
  its input's range, near the spring's own frequency, reached 5.28 against
  that 2); a turn over a few frames asks for less (a 0.3 s
  eased turn peaks at 0.70 of the instant step's; the rig's own front hair,
  at 0.7 of its range, reaches 19.8 of 20 on a 200 ms end-to-end sweep). Past
  the range end the part holds the end key (a flat top); the spring's own
  position is not clamped, so it comes back in without a jump. A lag spring
  swings both ways, so declare its range symmetric about the default. Measured, as
  an example of one spring at the 1/60 s step, on the hero model with a lag spring on `ParamAngleX` (weight 1, scale 1,
  stiffness 34, damping 3.6): an instant step peaks at -0.99, overshoots to
  +0.36 and stays within 0.02 of rest from 1.9 s; a 0.3 s eased turn peaks at
  -0.70.
- **Who writes the parameter, and what moves its input** — `IkiMotion.update`
  flushes the idle, the loop, the one-shot and the expression, then physics,
  which writes every output on every update, under a clip's or a loop's keys
  on it where they play. The idle writes standard ids only
  and the default animations are filtered to ids the rig declares by name, so
  none writes a declared parameter. A host's write before `update` is
  overwritten in that update; one after `update` shows until the next update
  and neither kicks nor damps the spring, whose state is its own. A host that
  wants both reads the value after `update` and writes the sum. A spring moves
  only when something moves its input: the idle moves the head's angles and
  `ParamAmbientSway` (and the arms a model declares), the default motions and
  loops the head's angles and `ParamBodyAngleY`. `ParamBodyAngleX` moves in
  Shake and TurnAway alone, `ParamBodyAngleZ` in Tilt, Wink, Wave and the
  Swaying loop (an extra expression, motion or loop may move either): a spring
  fed by one stands still until such an animation plays or a host turns the
  body.
- **Bakes and custom parts** — a part's warps add: a part baked on a
  spring-driven declared parameter and on anything else gets one warp each,
  summed in the head's frame. A custom part has no physics of its own
  (`custom-parts.ts` builds plain unrigged meshes); baked on a declared
  parameter a spring drives, it has a spring of its own. For a custom part tied
  to a role part the channel moves, the gate reads the channel at its range
  ends only, and a spring passes through every interior value in motion: a
  bake's field is piecewise linear in the parameter, so a field zero over the
  tied part's footprint at every stop is zero at every value; any other case
  is the caller's to check at interior values with `render_poses` `poses` and
  `probe_rig`.
- **What reads no change** — the fold report poses every movable parameter
  alone at min and max, so a spring-driven parameter is already posed; the
  custom gate names no physics; `probe_rig` and `render_poses` `poses` set a
  parameter directly, with no physics in a still; the `turn`, `roll` and
  `turn-nod` sweeps let the motion write every `model.physics` output, so a
  caller's spring runs in them (the motion check for a spring fed by the
  head's angles; no preset moves the body's angles); `render_rig_plan_ladder`
  spreads its arguments into the generator; `describe_iki` lists no physics.
- **The physics report** reads a caller's spring as any other and refuses
  nothing: one `PHYSICS` line per spring after the rig's own, report-only. The
  readings and what to change for each are in `packages/mcp/README.md`.
- **Nothing goes stale** — a spring copies nothing off the rig. Its inputs
  are ids, so a re-rig on a layer set that lost one (no hair, so no
  `ParamAmbientSway`) is refused by path.
- **Measured on twin-tails and mint** (the acceptance run of this slice;
  scratch scripts `iki-char/extra-channel-springs/`, git-ignored; every number
  below is a script's printed output, copied). The rigs are the corpus inputs
  with `quantizeColors` 256, one spring each, mass 1, `PHYSICS` line `ok`
  throughout, no fold offender, each rig call 2.1 to 2.6 s.
  - _Twin-tails_ — `ParamBangsLagX` (-1 to 1) on `hair_front`, the lattice
    zero down to canvas y 317.5 (under the hairpin's box), 1.6 px at y 366,
    3.2 px at 414.5 and 8 px at the box's bottom row (y 560), stops 0.5 and 1,
    `mirror`; spring `ParamAngleX` lag, weight 1, scale 1. The `PHYSICS` line
    (`rig-twin.out`): drives `hair_front`, step peak -0.9906 / -0.9786 /
    -0.9906 and `displacementPx` 7.86 / 7.76 / 7.86 for stiffness / damping
    34 / 3.6, 77 / 7 and 34 / 7. The series (`series-twin.out`, the engine's
    `PhysicsMotion` at 1/60 s, `ParamAngleX` 0 to 30 after 0.5 s at rest, no
    raw value outside the range in any run):

    | pair     | schedule    | peak (at)         | overshoot (at)    | within 0.02 of rest from |
    | -------- | ----------- | ----------------- | ----------------- | ------------------------ |
    | 34 / 3.6 | one frame   | -0.9906 (0.017 s) | +0.3551 (0.550 s) | 1.883 s                  |
    | 34 / 3.6 | eased 0.3 s | -0.6891 (0.250 s) | +0.3278 (0.700 s) | 2.033 s                  |
    | 77 / 7   | one frame   | -0.9786 (0.017 s) | +0.2431 (0.367 s) | 0.933 s                  |
    | 77 / 7   | eased 0.3 s | -0.5242 (0.217 s) | +0.2019 (0.533 s) | 1.067 s                  |
    | 34 / 7   | one frame   | -0.9906 (0.017 s) | +0.0843 (0.650 s) | 1.000 s                  |
    | 34 / 7   | eased 0.3 s | -0.7221 (0.267 s) | +0.0778 (0.817 s) | 1.150 s                  |

    The `turn` sweep (`sweep-twin.out`, the channel over the 90 frames):
    -0.2533 to +0.3422, -0.1713 to +0.2375, -0.4235 to +0.4122, in that
    order. The hairpin's tie (`tie.out`, `probe_rig` displacement of
    `hair_front` and of `hairpin` at canvas (428, 284), the eased run's peak
    sample, t = 0.1 s and the overshoot's sample, the gate's limit 2.01 px):
    0.025, 0.011 and 0.003 px for 34 / 3.6; 0.025, 0.011 and 0.009 px for
    77 / 7; 0.022, 0.011 and 0.001 px for 34 / 7. The re-rig of 34 / 3.6 with
    `rigPlan` `{ turn: { amount: 0.8 }, hair: { crown: 0.5 } }` writes the
    spring as given, reads `ok` and has `displacementPx` 7.859222 beside the
    first rig's 7.859222 (difference 0). One look by the acceptance run, at
    the 3600 px sheet `twin-compare.png` and the close-ups: against the
    same turn without the spring, no pixel above canvas y 265 or
    in the hairpin's rows differs (the hairline and the hairpin hold; at most 6
    stray pixels at t = 0.2 s), and the strands
    below it, which are what the lattice moves, sit back by up to about 5 px
    at the peak (`tips-probe.out`: at canvas y 540 a strand is 5.83 px along
    with the spring and 10.89 px without it, at y 480 10.66 and 14.36, at the
    fringe's edge near y 400 14.74 and 16.61); a still strip shows this only as small shifts of
    the strands beside the cheeks and the right eye, so the three pairs are
    told apart here by the series; this run did not watch the flipbook.
    The corpus's `twin-tails` (the site's hero) carries this channel with
    the lattice at three times the size (24 px at the bottom row) and
    34 / 7, the owner's choice after the 8 px one was hard to see beside the
    rig's own front-hair spring (`hairSway` moves `hair_front` 29.7 px on
    the same step): `displacementPx` 23.58, idle 5.74 px, no fold offender
    over 763 poses, the gate passing (`corpus/README.md`).

  - _Mint_ — `ParamLegShift` on `body`, the waistband-peak lattice (30 px at
    the waistband's row falling straight to zero above the shoes, the two rows
    over it at 0.4 and 0.1, the outer columns held), stiffness 34, damping
    3.6. `ParamBodyAngleX` ranges -10 to 10, and of the default animations only
    Shake and TurnAway move it: its two drivers stand still in the idle (idle
    `peak` 0). `ParamAngleX`, follow, weight 1,
    scale 0.5: `ok`, drives `body`, step peak 0.6775 (0.55 s), `final`
    0.5000, `displacementPx` 20.16, idle peak 0.2355 and 7.00 px.
    `ParamBodyAngleX`, lag, weight 1, scale 1: step peak -0.9906,
    `displacementPx` 29.47. `ParamBodyAngleX`, follow, weight 1, scale 0.5:
    as the first (0.6775, 20.16). The eased series (`series-mint.out`): the
    follow drivers rise to 0.6639 at 0.700 s with no swing below, settle to
    their held 0.500 and stay within 0.02 of it from 1.867 s; the lag driver
    reads as twin's 34 / 3.6 (-0.6891, +0.3278, 2.033 s). No raw value leaves
    the range. The `turn` sweep of the `ParamAngleX` driver spans -0.5896 to
    +0.5540. One look by the acceptance run at `mint-hips-sheet.png`: the
    shorts and legs slide sideways as one under the held jacket, the feet
    planted, so the legs lean; it reads as a weight shift, and it is clear
    on the hips-to-feet crop and faint on the whole figure.

## Extra expressions, motions and loops

`options.extraExpressions`, `options.extraMotions` and `options.extraLoops`
add animations of the caller's own to the rig's (`Expressions and motions`,
below), so a wink or an ear flick a user wrote survives a re-rig.
`extraExpressions` is a list of `{ id, description?, parameters }`
(`ExtraExpression`), the terms the format's `IkiExpressionParameter`;
`extraMotions` and `extraLoops` are records of the format's clips,
`Record<string, IkiMotionClip[]>`, as the model's `motions` and `loops` are.
The `.iki` format and the engine do not change: the format takes any
non-empty, unique expression id and any non-empty group name, and
`IkiMotion` plays whatever the model lists.

- **Where they enter** — checked once `extraPhysics` is and before `bakes` is
  parsed, before any rigging, against every parameter the model declares (the
  rig's, the eye sets', `extraParameters`') and every physics output (the rig's
  springs', `extraPhysics`'). Then merged: the rig's expressions for this model
  (with the sets' expression list), `extraExpressions` merged in, the eye sets'
  check that each names an expression of the model (`Eye sets`) on the merged
  list, then `withEyeSets`. Absent, `[]` or `{}` is byte-identical. Nothing is
  reported: the model lists what was merged.
- **Expressions merge by id** — an id the rig emits for this model takes the
  entry: a term on a parameter the default has replaces that term in place,
  value and blend (an absent blend is left absent, so it adds), any other term
  is appended, and a given `description` replaces the default's. Any other id
  is a new expression, appended after the rig's in list order, and needs a
  `description`; a default the rig left out (`shy` without a blush or a gaze, `squeeze`
  without its set) is new here. An id is any non-empty string, as the
  format's (`half-smile`, `윙크`); only an eye set's needs a plain identifier.
  An entry takes no `fadeIn` or `fadeOut`: the rig's fades apply, the eye
  sets' 0.12 s included.
- **Clip groups merge by name, whole** — a group the rig emits is replaced
  whole in its slot, any other is added after the rig's. A host addresses a
  clip as (group, index), and a loop's clips all animate its first clip's
  parameters, so a clip is never appended to a default group. The record is
  built by object spread, which defines own keys, so a `__proto__` group
  survives as the format keeps it, and it enumerates in JavaScript's own-key
  order: an integer-like name (`"1"`) comes before `Nod`. `extraLoops.Idle` is the
  format's: the loop the model starts on, taking from the procedural idle only
  the head and gaze parameters it keys. `extraMotions.Idle` is refused, as the
  format refuses it, the message pointing at `extraLoops["Idle"]`.
- **The format's rules** are the format's: each `extraExpressions` entry runs
  as one expression (its id, its terms, its description or the default's it
  merges into) and each record as the model's `motions` or `loops`, through
  `parseIkiModel` on a minimal model (the declared parameters, no parts), and
  a refusal is rethrown at the input's path (`expressions[0]` becomes
  `extraExpressions[i]`, `motions` `extraMotions`, `loops` `extraLoops`). That
  covers the id, a blank description, an empty term or curve list, an
  undeclared parameter, a non-finite value, the blend, a parameter given
  twice, the keys, durations and fades, a loop's procedural parameters and its
  same-set rule, and `Idle` among motions. None is restated in the editor.
- **The editor's own rules** are what the format does not say:
  `extraExpressions` not an array; an entry not a plain object; a repeated id;
  a new id without a description (the message lists the rig's ids); a key the
  format does not define, which it would drop without a word (an entry: `id`,
  `description`, `parameters`; a term: `parameter`, `value`, `blend`; a clip:
  `description`, `duration`, `fadeIn`, `fadeOut`, `curves`; a curve:
  `parameter`, `keys`, `interpolation`); a term on a physics
  output, a rig spring's (named by its id) or `extraPhysics[j]`'s; a term on a
  parameter one of the model's eye sets declares, or a curve on one (the rig
  writes that term, and a loop that holds the parameter would keep a second
  pair of eyes drawn after the fade: name the expression in `eyeSets`); a hole
  in a term, clip, curve or key array (serializing would turn it into `null`).
- **Why a term on a physics output is refused** — `IkiMotion.update` flushes
  the idle, the loop, the one-shot and the expression, then physics, which
  writes every output on every update, so a term on one would never show. A
  curve on one is taken: the engine puts a clip's keys over the value physics
  gives the output, with the clip's fades, and the spring runs on underneath.
- **What they may move** — a curve any declared parameter, a term one no
  spring writes: a channel
  of `extraParameters` (an ear's pose a motion flicks) or a rig parameter, the
  ones the idle leaves still among them (`ParamBodyAngleX`, `ParamBodyAngleZ`),
  so a spring fed by one of those moves while such an animation plays.
- **Errors** are `ExtraAnimationError`, never `IkiFormatError`, the message
  starting at the input's path: `extraExpressions[i]…`,
  `extraMotions["<group>"][k]…`, `extraLoops["<group>"][k]…` (the field alone
  for a value of the wrong kind), thrown before any rigging.

## Bakes

`options.bakes` moves custom parts when a parameter does: what turns a tail
with the head, or sways it with the hair, which an unrigged custom part does
not do. On a parameter `extraParameters` declares it moves the hair and the
body too, so a channel a caller used to hand-write into the `.iki` (a leg
shift, a chest bounce, a bangs lag) survives a re-rig. It is `{ targets,
meshes? }`. A target is a lattice, `(cols + 1) x (rows + 1)` control points
over a canvas-px `box` (absent, the union of the named parts' rest boxes,
a role part's being its layer's bbox, grown by 2 px), with a displacement per
point at each stop of one parameter; it names custom parts and, on a declared
parameter, the parts of the table below. It needs custom parts or declared
parameters (`bakes needs customParts or extraParameters…`); either is enough.
The whole input is checked first (`BakeError`, `bakes.targets[i]…`), so a
refusal rigs nothing.

- **A stop** — the part's TOTAL landed displacement in canvas px when that
  parameter alone is at the stop and every other is at its default. The
  head's own carry is inside it, so a neighbour's displacement as
  `probe_rig` measures it is written as it is. The rest value is implicit.
  The landed displacement is exact (to the rounding) at the keys the bake
  writes: rest, each stop and, on a side whose outermost stop is inside the
  parameter's range, one end key at the range's end holding that stop's
  displacement. A side with no stop is not moved by the target. Between two
  keys the engine blends the part's local offsets linearly: under a parent
  that only translates with the parameter that is a straight line (a hold
  stays a hold), but under one that rotates with it (the head's roll,
  `ParamAngleZ`) the landed path bows off that line, since the offsets
  cancel the rotation only at the keys. Measured on the twin corpus
  character: 1.04 px midway between keys at 15 and 30, 3.9 px midway between
  1 and 30. A stop where the path matters tightens it. `mirror` fills a missing stop from the one at the mirrored value.
  On a declared parameter the rig keys nothing, so the head's world at the
  stop equals its world at rest and the stop is simply the part's
  displacement from rest in canvas px; the warp is appended to the part's own
  warps, which are left as they are. Head-hung parts (the hair) add the
  channel in the head's frame: a turn or a nod on a bust is the part's own
  warp, summed with the channel's in the same space, so the channel adds
  exactly; under a roll it turns with the head, and on a body with the frame
  the head rides on the body warp. `body` adds in the body warp's rest space,
  so it rides the warp: at any pose a vertex lands where the warp maps its
  rest position plus the written displacement. A vertex under the hips' line
  (weight 0) at rest and still under it once displaced lands as written at
  every pose of the rig's parameters (under `legs.sway`, one under the ankles);
  one above the line, or lifted over it by
  the stop, is carried by the warp there. The head, the neck island and the
  arms hang from the warp's cells, not from the body part, so a body bake
  moves the torso's drawing only.
- **Which parts** — a target may name, on a declared parameter:

  | Group                 | Parts                                                                                               | Verdict                                                                                                                                           |
  | --------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Hair on the head      | `hair_back`, `hair_front`, `hair_side_L`, `hair_side_R`                                             | bakeable (on `headDeformer`)                                                                                                                      |
  | Ears apart            | `ear_L`, `ear_R`                                                                                    | bakeable (on `headDeformer`); ears painted on the face are the plate's                                                                            |
  | Torso and legs        | `body`                                                                                              | bakeable, inside its room                                                                                                                         |
  | Custom parts          | any `customParts` id                                                                                | bakeable, as always; one on `bodyWarp` on a declared parameter only                                                                               |
  | Face plate            | `face`, `blush_*`                                                                                   | refused: the features over the plate ride their own lattices and would not follow it; the plate masks a brow and carries the neck and ear islands |
  | Feature-lattice parts | `eye_*`, `iris_*`, `pupil_*`, `highlight_*`, `lash_*`, `brow_*`, `nose`, the mouths and the lip set | refused: each hangs on a `warp2d` sized to its own reach that pins what leaves it, with no closed form here                                       |
  | Arms                  | `arm_*`, `forearm_*`, `elbow_*`, `forearm_bent_*`, `forearm_pose_*`                                 | refused: one crop cut into three parts on two chained matrix deformers; the pose and bent forearms hang on the elbow                              |
  | Anything else         | an eye set's parts, an unknown id                                                                   | refused                                                                                                                                           |

  A bakeable role the layer set lacks is refused by name. A role part named
  with `param` a rig parameter is refused too: its motion on the rig's own
  parameters is the rig's (for the hair, tune it with `rigPlan` or correct one
  stop with `patches`; the body has neither: its warp is built from geometry
  and `patches` refuses `bodyWarp`). A target may mix custom and role parts on
  a declared parameter; a `rigid` custom part keeps its rule there.

- **The far side of a turn** — a caller bakes the far tie toward the head's
  axis by about the distance the near tie rides with the face, as two small
  added targets beside the measured ones. On the twin corpus character the far
  ties land 10.1 px (`tail_R` at -30) and 12.9 px (`tail_L` at 30) toward the
  axis, against 31.5 px (`tail_R` at 30) and 30.5 px (`tail_L` at -30) for the
  near ties, which ride the back hair's own turn on top of the face's. With the part's `occlusion` the far tail then goes
  behind the head's hair, and this travel under the cover's edge is what hides
  it progressively.
- **Reading the lattice** — each vertex's wanted displacement is the bilinear
  lattice value at its rest position (outside the box, the nearest edge's),
  summed over the targets that name the part and the parameter. A target
  without a stop another has contributes its own value there (at a key, or
  at the end key): linear from rest through its stops, held past the
  outermost.
- **The solve** — closed form, no engine in the loop. With `W0` the head's
  world at rest and `W` its world with the parameter at the stop
  (`chain.ts`), a vertex's local position is `W⁻¹ · (W0 · rest + wanted)` and
  its offset is that minus its rest position, over the part's width and
  height. A parameter that moves nothing above the part gives `W = W0`, so
  the head's motion is never counted twice: asking for the head's own rigid
  displacement under `ParamAngleZ` writes zero offsets. Offsets are rounded
  to 1e-6, not the generator's usual 1e-4, which is 0.08 px on an 830 px
  tail, the whole error budget; the landing matches the ask within 0.01 px
  (tested through the engine).
- **One warp per part and parameter** — keyforms at the parameter's default
  (zeros), at every stop its targets use and at the parameter's range end on
  each side that has a stop, ascending. A part in targets on
  two parameters gets two warps.
- **Two chains** — the chain above the part has to be solvable in closed
  form: `headDeformer`, bare or under the body warp (the hair and a custom
  part), or the root body warp itself (`body`, and a custom part on it). On the head's chain the solve
  above holds. On the body warp the world is the identity at rest and at the
  stop (the warp's own motion on a declared parameter is zero and its lattice
  maps a point inside it to itself), so the offset is the written
  displacement. The lattice ends `BODY_GRID_PAD` (6 px) past the body's box
  and the pivots, or as far as a worn part and its bakes reach (which so never
  leave it), and the engine pins what leaves it, so the body has a room: for each vertex and each axis, the lowest and the highest displacement
  over one parameter's stops and end keys (rest counts as zero), summed over
  every declared parameter that moves the part, must leave the rest position
  inside the lattice or on its edge (an epsilon of 1e-9 px for floating-point
  arithmetic alone). The check is on the channels' sum, once every target is
  solved, so two channels that each fit and leave together are refused; the
  `BakeError` names the targets and parameters that add up, the axis, the
  overshoot and the room. The body's mesh is a full grid over its box, so the
  outer columns are held within that room.
- **`meshes`** — re-meshes a custom part before the bake with `rows`
  (canvas-px y, first the box top, last the bottom, each within 0.5 px) and
  `cols`, or `cellPx` (the plain mesh's rounding at that cell size). The box
  and the UV map are the part's own, so the rest picture is the same. A role
  part in `meshes` is refused: `hair_front`'s mesh aims at 32 px cells
  (capped at 24 a side, so a tall fringe is coarser) with columns at its
  bends, and the body's has rows at most 48 px tall on the lattice's lines and
  2 to 16 even columns (under `body.angle` its lattice's, uneven, at most 48 px
  apart; under `legs.sway` alone its lattice's too, at most 8 of some 96 px, wider under a wide worn part, and the knees' two, so a field across the body is read more coarsely). That is enough for a graded lag and a knee bend; a
  field finer than the part's mesh is read at the mesh's vertices only.
- **`rigid`** — `CustomPart.rigid` marks art that does not bend. A stop that
  bends such a part by more than 0.0025 face widths (the `face` layer's crop
  width) from its best-fit rotation and translation (`rigidResidual(rest,
moved)`) throws `BakeError` naming every target on that part and
  parameter, the stop and the bend. A rigid part takes one displacement for
  every control point, or a rotation.
- **Written after the patches** — a bake is written after the patch replay,
  so a declared stop is no patch target.
- **Echo** — `options.onBakesApplied` gets a `BakeReport` per part and
  parameter: the stops, the vertex count and each stop's wanted displacement
  per vertex, unrounded, in canvas px — called only for a model that
  validates, so a caller can verify the landing.
- **Stale by rule** — bake stops are absolute, so a retune of the rig
  (`rigPlan`, the layout, a new layer) marks them stale: they are not
  re-derived. (Patches are not stale on a retune: they replay through one;
  only a regenerated part drops the patches anchored to it.) What a bake
  copies off the rig are fields: the head's roll about the chin, the back
  hair's sway down its height, the face's travel at the tie's row. A stop
  stored relative to the anchor's carry at the tie would follow only that one
  vector through a retune and be silently wrong for the rest. An absolute stop
  is what the tools measure. A tie a retune breaks shows as the part no longer
  landing where its anchor does; the stops are then re-measured. A stop on a
  declared parameter copies nothing off the rig, so it is not stale after a
  `rigPlan` retune, a `turnTargets` change or an accepted patch batch: the
  lattice is read at each vertex's rest position, so a mesh the retune re-cut
  samples the same field. It needs a second look when the part's layer was
  redrawn, or moved or resized by the layout while the target has an explicit
  `box` (a target without `box` follows the part's rest box; its px amounts do
  not scale). After a retune the channel's `FOLD` lines are read again, since
  the rig's own motion it adds to has changed.
- **Measured** — a declared channel on two corpus characters, rigged with
  `quantizeColors` 256 and read through `@ikijs/mcp`'s built bundle (scratch
  scripts, not committed); every rig call took 2.0 to 2.5 s, as the same rig
  without the channel did.
  - Mint, `ParamLegShift` (-1 to 1, "Leg Shift"): one `body` target with
    `mirror`, a 6 x 24 lattice over the body's box grown 2 px (x 172, y 538,
    756 x 2994), 5 px sideways at the hips, 4.2 at the thighs falling to 0.4
    above the ankles, the knee row's right side 1 px further out and 2 px up,
    the left 1 px less, the feet and the rows above the waist at 0, the outer
    columns at 0. `result.bakes` has `body ParamLegShift` at stops -1 and 1
    with `errorPx` 0.0015. The fold report reads 2315 poses with no fold
    (2313 without the channel). Vertex probes (`probe_rig` displacement at the
    body's vertices nearest a hip, a knee and a foot, at -1, -0.5, 0.5 and 1)
    are within 0.0013 px of the lattice's bilinear value alone, and within
    0.0013 px less the pose's own at `ParamAngleX` 30 and -30 and
    `ParamBodyAngleX` 10 and -10; the hip vertices read 0.0000 there. Probed
    at the anatomical points themselves (a point inside its triangle is
    interpolated) a knee reads 4.334, -1.706 against the lattice's 4.431,
    -1.908 at its stop 1. `render_poses` with 25 poses (the four stops alone,
    each crossed with those four turns, the four turns alone and rest, cropped
    to the hips and legs) reads 2340 fold poses with no fold. At 5 px the
    shift is hard to see on the whole figure. The room binds a vertex near
    the box's edge, not the size of the pull: the same lattice's sideways
    column six times larger (30 px at the hips, the outer columns and the
    feet still held) is accepted with `errorPx` 0.0004 and no fold (pictures
    at -1, 0 and 1; no vertex probes taken). One blind look at those pictures
    found no tear, seam or foot slide, and read the motion as the legs bowing
    under a still torso, not a weight shift: that lattice holds the waistband
    and peaks at the thigh (19 px there, 2 px at the waistband). A second
    lattice, 30 px at the waistband's row falling straight to zero above the
    shoes with the two rows over it at 0.4 and 0.1 of that, is accepted the
    same (`errorPx` 0.0004, no fold); a second blind look, given both
    unlabelled, read it as a hip shift and the better of the two, and marked
    the jacket's hem, whose outer columns the room holds, moving less than
    its zipper. The shape of a channel's lattice is its caller's.
  - Twin-tails, `ParamBangsLagX` (-1 to 1, "Bangs Lag X"): one `hair_front`
    target with `mirror` appended to the corpus `bakes`, a 4 x 8 lattice over
    the fringe's box grown 2 px, zero through the row under the hairpin's box
    and graded to 8 px sideways at the bottom row (stops 0.5 and 1). The
    entry reads `hair_front ParamBangsLagX` `errorPx` 0.00018 beside the
    tails' and hairpin's (the largest of all 0.00045); the custom gate
    passes (the hairpin's tie 1.10 px, limit 0.005 face widths, 2.01 px, as
    without the channel); the fold report reads 763 poses with no fold (761
    without). Vertex probes at `hair_front`'s vertices nearest a tip, the
    left tip, the middle and the crown, at -1, -0.5, 0.5 and 1, are within
    0.0004 px of the lattice's value alone (zero at the crown) and within
    0.0008 px less the turn's own at `ParamAngleX` 30 and -30. Under
    `ParamAngleZ` 30 the tip reads 6.674, 1.664 for the written 6.878, 0: the
    channel turns with the head, by 14 degrees there. At the tie (428, 284),
    `hair_front` and `hairpin` differ by 0.0000 px at every stop alone and at
    `ParamAngleX` and `ParamAngleZ` +-30. `render_poses` with 25 poses (the
    four stops alone and each crossed with those four turns, the turns alone
    and rest, cropped to the head) reads 788 fold poses with no fold.
  - Re-rigged with `rigPlan` `{ turn: { amount: 0.8 }, hair: { crown: 0.5 } }`
    the parameter and the entries are there, with the same `errorPx`; the
    same probes read the channel's displacement the same within 0.0010 px on
    twin-tails, whose turn's own displacement changed by up to 5.2 px, and
    within 0.0000 px on mint, where the body's own displacement under the
    turns did not change at those vertices, so its turned readings say little
    about a retune. The hairpin's tie
    reads 1.295 px apart from `hair_front` at `ParamAngleX` +-30 with and
    without the channel: the corpus bakes are stale by rule after a retune
    (inside the 2.01 px limit).

Known limits. A part's warps on two parameters add in the head's frame, so
roll with sway is the sum of each rotated by the head, not the sum of each
alone. Between keys a keyed rotation follows its chord, not its arc (the bow
above under the head's roll is the same effect). A custom part tied to a
baked role part comes off it unless the channel is still at the tie or the
part is baked with it.

## Eye sets

`options.eyeSets` gives a model eyes an image model drew for an expression
(`> <` squeezed, `^^` laughing, shocked), shown INSTEAD of the normal eyes
while that expression plays. Each entry is `{ expression, eyes: { L, R },
covers?: { L, R } }`, every layer `{ fileName, bbox }` as a custom part's is,
`L` and `R` the roles' sides.

- **Refused** — `EyeSetError`, `eyeSets[i].<field>`, before anything is
  rigged: an `expression` that is not a plain identifier
  (`isEyeSetExpressionId`: letters, digits, underscore, not starting with a
  digit, because the id builds the parameter, the part ids and a directory), or
  one given twice, or deriving a parameter an earlier entry derives (`dizzy` and
  `Dizzy` both give `ParamEyeSetDizzy`); an `expression` that is not an expression
  of the model (`squeeze` exists with its set, a default dropped from a rig
  without the parts it needs, `shy` without a blush or a gaze, could be shown by nothing,
  so a set tied to one is refused, the message listing the model's ids; an
  `extraExpressions` expression counts, and a set may name one whose id is a
  plain identifier); a layer that is malformed or off the canvas;
  `covers` with one side only; an eye layer that does not overlap its side's
  `eye_<side>` box (a swapped pair); a set part id a custom part already
  takes, or an earlier entry emits (the covers' ids count only for an entry with
  `covers`). `eyeSets` absent or `[]` leaves the model byte-identical.
- **The parameter** — `ParamEyeSet<Expression>` (`eyeSetParameter`), 0..1,
  default 0, declared after the rig's own. An `extraParameters` id this call's
  sets declare is refused; the same id on a rig without that set is free. The expression reads it (below), so
  a host plays the expression and never writes the parameter.
- **The eyes** — `eyes_<expression>_L` / `_R`, meshed as an eye-family part is,
  on `eyeWarp_L` / `_R`, drawn after the last eye-family part: under the
  brows, the side locks and the bangs. They carry no fold, smile bend or gaze:
  those are per-part warps and bindings, and the eye lattices carry only the
  turn and nod keyforms, so a set's eyes follow the turn, the nod and the far
  eye's narrowing, and nothing else. Two opacity bindings take them 0 to 1.
- **The covers** — `eyes_<expression>_cover_L` / `_R`, right after `face`, on
  `headDeformer` with the face plate's turn keyforms and one opacity binding
  from 0 to 1. A cover uses the redraw's skin to hide the lid crease and lash
  specks left on the face. It follows the plate across its entire surface.
  The eye lattice leads the plate on a turn (59.5 against 37.2 px at turn
  +30 at `eye_L`'s centre) and would slide the cover off the crease.
- **The old eyes** — every eye-family part (`crease`, `eye`, `iris`, `pupil`,
  `highlight`, `lash` with its closed and smiling parts, `lash_lower`) gains
  1 to 0 opacity bindings per set parameter: one on the white (`eye_L`,
  `eye_R`, the clip mask of the iris, pupil and highlight), two on every other
  part. Bindings multiply, so the rest are hidden twice over.
- **The eye lattice** takes each set's eye box plus `GRID_PAD`: a warp clamps a
  point outside its rest grid, and a drawn eye can be larger than the
  picture's. `onEyeSetsApplied` gets an `EyeSetReport` per set: the parameter,
  the part ids, the boxes and how far each side's lattice grew past its rest
  area, per edge.
- **Draw order** is `part.order`, not the array's. The set parts are inserted
  and then every `order` is renumbered once, after the custom parts too,
  whenever either added a part; with neither nothing is renumbered.
- **The expressions** — each expression a set names gains an overwrite-to-1
  term on the set's parameter, last (`withEyeSets`), and the default `squeeze`
  exists exactly when a set names it (see the table; a described `squeeze` in
  `extraExpressions` needs no set). A rig with at least one set gives every expression
  `fadeIn` 0.12 s, because the player fades by the incoming expression's
  `fadeIn` and a switch from drawn eyes to a plain expression would otherwise
  hold them for 0.4 s; each expression carrying its set also takes `fadeOut`
  0.2 s. The swap is about seven frames at 60 fps, not a 0.4 s dissolve; their
  brows and mouth snap with it.

The cross-fade. At fade weight 0.25, 0.5, 0.75 the old eye and the new one are
at (strength each):

| Bindings each                   | 0.25                                    | 0.5                                    | 0.75                                    |
| ------------------------------- | --------------------------------------- | -------------------------------------- | --------------------------------------- |
| one                             | 0.75 / 0.25                             | 0.5 / 0.5                              | 0.25 / 0.75                             |
| two                             | 0.56 / 0.06                             | 0.25 / 0.25                            | 0.06 / 0.56                             |
| three                           | 0.42 / 0.02                             | 0.125 / 0.125                          | 0.02 / 0.42                             |
| white one, the rest two (built) | old white 0.75, old rest 0.56, new 0.06 | old white 0.5, old rest 0.25, new 0.25 | old white 0.25, old rest 0.06, new 0.56 |

One each on every part is a double image; three cut the old iris early (weight
0.21); two is the mouth pair's own answer (`case "mouth"` in `generate.ts`). A
clip mask under opacity 0.5 writes no coverage (`MASK_ALPHA_CUTOFF`,
`packages/engine/src/player.ts`), so with two bindings on the white too (the
rejected variant) the old iris, pupil and highlight are cut at weight 0.29,
where the white is still at half strength and the new eye at 0.09: through
the engine's own player, `surprised` showed an empty pale eye with no iris,
one frame going in and about three coming out. With one on the white the iris
stays clipped in until weight 0.5, and the frames read as a cross-dissolve of
the two eyes, the old white lingering a little longer under the new one. A
shut set (`squeeze`, `laugh`) does not show the white either way, because the
old eye is closing as it fades.

## Everything else

- **Blink** — the eye white folds to zero height on the closed line
  (`closedLine`): its ends `blink` (0.6) of the eye's height down, its middle
  0.16 of the eye's width lower, along the lower lid (its clip region closes,
  so the iris is cut away, never squashed). A lower lash — the lower lid's
  line and lashes, drawn over the iris — folds onto the same line with the
  white, so it never parts from the white's lower edge and closes into the
  seam. A lid crease on a layer of its own (`crease_*`) lies under the eye,
  rides its lattice, and comes down with the upper lash (`creaseFold`):
  straightened along a quadratic through its own line (its `rowRuns`, counted
  from half its strongest alpha; the
  quadratic reads on into the soft ends that have none), it lies shut along
  the closed line, as far over it as it lay over the lash at the median of its
  columns, and bends with the smile as the lashes do. It fades to a half
  (`CREASE_SHUT`), the fold opening out as the lid shuts. Come down whole and
  unbent, it stood arched over a lash that curved the other way. Painted on the
  face it stays with the plate, which the eye leads on a turn. The upper
  lash's layer is three parts. The drawn lash (`lash_*`) is
  straightened along its own middle (its body's, read off `rowRuns`, a median
  over as many columns to each side as the lash is thick, so a flick or a
  wing drawn on it is not its body: `lashShape`) as it comes down onto the line, holds 0.85 of its thickness
  until the eye is a quarter open and 0.6 until a tenth, and thins to nothing
  shut. Over it lie the
  two shut lashes, each at (1 − open)^6, so neither shows at rest: the closed
  lash (`lash_closed_*`), a ribbon over the body alone mirrored about its
  middle, which gives a shut eye the downward curve of a drawn one; and the
  smiling lash (`lash_smile_*`), the lash whole and unmirrored on an arch
  (`smileLine`: the closed line turned over), a laughing eye. EyeSmile says
  which: the closed lash's opacity is also (1 − smile), the smiling lash's
  smile. An open eye is the same at any smile, since the drawn lash carries
  no binding; a shut eye between 0 and 1 shows both in part. Every part of
  the eye shuts onto one line that bends with the smile: at eye-open `o` and
  smile `s` the drawn lash and the closed lash lie on (1 − o)·(closed line +
  s·lift) + o·(their own rest line), the white and the lower lash shut on the
  same line but by their own stops (below), `lift` being
  the arch less the closed line at the vertex's rest x (`smileLift`: positive
  across the eye's middle, negative toward its corners, |u| > 1/√2, where the
  arch's ends dip below the closed line's, so the smile lowers the corners as
  well as raising the middle; read per vertex from the two clamped lines,
  never a closed form).
  It is a part `warp2d` (`smileBend`) on (EyeOpen, EyeSmile), of the mesh's
  length and y offsets only. On the three lashes it has stops [0, 1] × [0, 1],
  four keyforms and one non-zero corner: `+lift` at (open 0, smile 1) on the
  drawn and the closed one, whose 1D warps already close them onto the closed
  line; the smiling lash's 1D warp already goes to the arch, so its is `−lift`
  at (open 0, smile 0). The white and the lower lash have the first of those
  corners, and stops [0, 0.5, 1] on EyeOpen for a second non-zero keyform at
  (open 0.5, smile 1), which keeps the lower lid in place (below).
  A part gets one only where its side has an upper lash, since EyeSmile is
  declared only then. Every other keyform is an exact zero, so smile 0, an
  open eye and the rest pose are as they were. The fully shut laughing eye
  looks as it did, though all but the smiling lash's vertices do move at (open 0,
  smile 1): the white, the drawn lash and the lower lash have no height
  there, the closed lash's opacity is 0 at smile 1, and the smiling lash has
  a zero at that corner. A closing eye at smile 1 bends toward the arch as it
  closes, on (1 − o)·arch + o·its rest line, and reaches it shut, rather than
  closing on the closed line under a fading arch. The iris, pupil and highlight get none:
  they are clipped to the white, which the line closes. `motionReach`
  counts the smiling lash at the shut, unsmiling corner (a bend is summed with
  the warp on its first parameter, corner by corner), which keeps its lowest
  rows inside the eye lattice even as the arch fades. An engine without part
  `warp2d` draws the previous eye (the closed line under a fading arch).
  The two lids do not come together evenly (`blinkFold`): what lies under the
  closed line, the lower lid, holds still until the eye is half shut
  (`LOWER_LID_FROM`), so a half-lidded eye is the upper lid coming down and the
  iris keeps its bottom; and the white over the upper lash's middle has gone in
  under the lash by open 0.9 (`WHITE_TUCKED_BY`, down to a quarter of its
  height), since a cut's white can hold flecks of the lid crease there, which
  came out above a half-shut lash. A smile leaves the lower lid in place too:
  the white's and the lower lash's `smileBend` takes a stop at 0.5, where the
  rows under the line close up between it and the eye's bottom (to half their
  height at most). Bent with the arch's ends alone they hung
  out under the eye half way through a smiling blink.
- **Lid slant** — `ParamEyeLForm` / `ParamEyeRForm` (−1..1, rest 0; declared
  with the upper lash) tilt the upper lid: −1 brings the inner end down, a
  glare, and +1 the outer, a sad or worried eye, the same sign meaning the same
  on both eyes. `lidSlant` is a straight drop in x, from none at the end that
  stays to 0.9 (`LID_GLARE`) or 0.6 (`LID_DROOP`) of the way to the closed line
  at the end that comes down, so the lash keeps the arch it was drawn with;
  each column pulled its own share of the way bent it into an S. It is a second
  two-parameter lattice (`slantBend`) on (EyeOpen, EyeForm) with stops [0, 1] ×
  [−1, 0, 1], non-zero at open 1 alone, so a shut eye is the same at any slant
  and a blink closes from the slanted lid. A part's `warp2d` is the smile's, so
  this one is in its `warps2d`. The three lashes, and a lid crease on its own
  layer, move whole; the white and the
  lower lash by their rows, all of the drop at the lash's middle and none at the
  closed line and under it, at most 0.85 of a column's height
  (`SLANT_ROWS`), or the rows would turn over at the eye's corner. An engine without `warps2d` draws the lids unslanted.
- **Gaze** — iris, pupil (and half as far, a highlight) translate 0.2 of the
  iris's width sideways and 0.1 up or down, clipped to the white; they sit
  under the eye grid, so the turn carries them.
- **Brows** — raise/lower 0.15 hh and tilt (±15°) per side, raw-symmetric.
- **Cheek** — with a blush, `ParamCheek` (0..1, rest 0) fades each blush
  part's opacity from `blushRest` (0.4) up to 1: the blush rests faint, and an
  expression raises it to the look drawn. Without a blush there is no Cheek.
- **Mouth** — a legacy mouth has MouthOpen and MouthForm: MouthForm lifts the
  corners and widens a little; with
  `mouth_open`, MouthOpen fades the closed lips out (twice, so they are gone
  by the time the open drawing is half grown) while the open drawing grows out
  of its top lip, both widening to 1.2×; without it, the closed mouth opens
  down to 0.8 of its width and widens to 1.2×.
  The **lip set** — `mouth_inner` (the interior with the opening's lower
  outline band), `lip_lower` (the lower lip's skin) and `lip_upper` (the upper
  lip line and the corner hooks), back to front — folds shut the way the
  eyelid does and opens through shapes of its own instead of crossfading. It
  may carry `mouth_tongue` and `mouth_teeth` (the composer cuts them from the
  interior's light paint), drawn between the interior and the skin, clipped to
  `mouth_inner` and meshed on its knots. It takes three parameters more,
  MouthWidth, MouthX and MouthCorner, each −1..1 at rest 0, and moves the chin.
  _Shut_ (`mouth.ts`): each part lands its own painted boundary per column,
  read off the layers' `rowRuns`. The line comes down until its bottom edge is
  on the seam, and the skin comes up under it by the overlap: measured up from
  the closed line's bottom, the stroke at the centre capped by the line's own
  thickness there, thinned and squashed with the line, so the skin's top stays
  inside the closed ink. The interior closes onto that same edge, so shut it
  has no area, and the lower outline folds with it; the clip hides the tongue
  and the teeth. The closed line is shaped as a hand would: from
  `END_TAPER_FROM` of the opening's half-width out its columns are squashed
  about their centre row, down to `END_TAPER` at the line's box edge, so the
  ends taper, and a flick drawn past a corner is pulled toward it, keeping
  `FLICK_PULL` of its length, and squashed to `FLICK_SQUASH`. The line is a
  smooth parabola from end to end: its ends stay where they were drawn, and its
  depth is the sag at the centre of a closing travel fitted per column to 0.4
  of the interior's height below its top (the share sets it), up to
  `CLOSED_SAG_MAX` (0.1) of the opening's width, the drawn line's own arc
  counted in, so a deeply drawn opening closes into a gentle smile rather than
  a V and a line drawn deeper than that closes flatter than drawn. Each column
  travels from the line's bottom smoothed over a few columns onto the parabola,
  so the stroke moves as one piece and a kink drawn in the line (a V at the
  centre) keeps only its offset from that average, which the cap counts in.
  The opening's end columns are mesh knots, so the mesh renders the pins. The
  composer folds the outline's side wall beside the opening with the interior;
  a wall a hand split leaves standing at an end column gets no travel, only the
  thin and the taper. The composer's closed preview resamples each lip column
  through the meshes' own landed rows, so it shows the thin and the taper (not
  a flick's sideways pull).
  _Open_ (`mouth-shape.ts`): a mouth blended from its shut line straight to its
  open drawing is a flat triangle with pointed corners half way, its teeth a
  white line under the lip. So each of seven MouthOpen stops (`MOUTH_OPENS`: 0,
  0.1, 0.2, 0.3, 0.45, 0.7, 1, close together where a syllable starts) has a
  shape of its own, in shares of the drawn opening: its width, the height of
  its gap, how far the line has gone from the shut one to the drawn one, and a
  power on the drawn gap's profile that makes its ends rounder under 1
  (`FORMS`). MouthOpen 1 at rest is the art as drawn, but for the line, which
  is thinned to `UPPER_THIN` of its height at every opening, what the interior
  tucks up inside its ink with it, so it reads lighter without uncovering what
  it hid. The drawing's curves are smooth local fits of the per-column reads
  (`drawnMouth`): an integer-row read moved onto another curve would leave its
  staircase in the line. Every part moves by the two curves, one map per
  column. The line keeps its thinned stroke. `mouth_inner` is cut on eight rows
  that follow its own drawn edges, so the outline along its bottom is a band of
  cells that keeps its thickness at every opening (at most 0.6 of a gap a px or
  two high). The skin's top stays on that outline. The tongue lies on the
  floor, as tall as the opening lets it be, and the teeth hang from the line,
  hidden under it up to MouthOpen 0.3 and all out by 0.8, so nothing white
  shows first. A talking mouth is narrower than it is shut or wide open (0.86 of
  the width from 0.3 to 0.45) and keeps the shut line's smile that far: of one
  width all through it is a slot that only gets taller, and a mouth just open a
  dark bar.
  _MouthForm_ −1 and 1 are shapes too: a laugh opens 1.12× as wide and 1.28× as
  deep as the drawing with the line bent up into the corners, the teeth under
  it; a frown eases to under half its bend as the jaw drops, since at full bend
  the lower edge runs level with the corners and every open frown is one dome. A
  shut set frowns to one depth: the bend is the same for every line and the set
  shuts on one that smiles, so at −1 it only came out flat. `frownDepth` is what
  is missing for the corners to lie 0.2 of the mouth's width (`FROWN_DROP`)
  under the middle, as far as a full smile lifts them on the corpus; it goes as
  the mouth opens.
  _MouthWidth_ −1 purses the lips to a small round "o" (half the width and about
  as tall as wide whatever the drawn opening's height, the line an arch of its
  own, no teeth, the flicks past the corners drawn in), and 1 pulls them apart
  for an "ee" (1.2× as wide, 0.6 of the height, the line toward a shallow arc).
  With MouthOpen it makes the vowels, for a host whose lip-sync reads them; one
  that writes MouthOpen alone gets the plain opening.
  _MouthX_ moves the mouth to one side of the face (9 px on a 60 px mouth; + to
  the viewer's right), that side up a little and the whole a little narrower.
  _MouthCorner_ lifts one corner (10.5 px on a 60 px mouth, eased over the whole
  width: a lift that starts at the middle bends the line into a tick): the
  character's left one above 0, the right one below.
  MouthOpen, MouthForm, MouthX and MouthCorner are warps of one parameter each
  on every lip part, and two lattices (`warps2d`) on (MouthOpen, MouthForm) and
  (MouthOpen, MouthWidth) carry what the pair lacks. Offsets add up, so a smile
  on a pursed mouth is the sum of the two, not a shape of its own.
  The _chin_ goes down with the jaw: the face's own MouthOpen warp takes its
  vertices down by `CHIN_DROP` (0.2) of the drawn opening's height at the chin,
  nothing at the mouth's corners and nothing on the neck. A drawn mouth without
  a lip set leaves the chin still.
  The numbers are our own, picked by eye on Stella (2026-12) and checked on the
  thirteen corpus characters. The mouth's anchor for the head's
  frame and the turn is the seam at the opening's centre.
  The rig measures the layers, and the atlas may take a sharper drawing of
  them: a mouth 60 px wide on the canvas is a few texels per stroke, which show
  as steps along a line laid at another slope. The composer and the picture cut
  write each lip layer's crop at twice its pixels too (`detail/<role>.png`),
  and `auto_rig_from_layers` takes those as `detailLayers` (`@ikijs/mcp`); the
  geometry is the same without them.
  Given `options.closedMouth` (`{ line }`, a picture's drawn closed mouth's
  centre line in continuous canvas coordinates, y down, a pixel's centre at
  +0.5, x strictly ascending; a column reads it at its centre), the set shuts onto the
  drawn line: every part's column is shifted, on top of the fold, by the
  line minus the closed line's smooth centre (the parabola plus half the
  thinned stroke, not the per-column reads, for the smoothed bottom's
  reason), a column past the line's span inside the opening taking its
  nearest end's. The shift's straight part, the chord through its two ends,
  is where the corners go and is added at every stop, the open one included;
  its curvature is added by 1, 0.45, 0.12 and 0 at MouthOpen 0, 0.1, 0.2 and
  from 0.3 on (`CLOSED_MOUTH_EASE`). So the corners keep their height over 0–0.3, the
  lip-sync range (easing the whole shift bobbed one of mint's corners 5 px
  per syllable), and the drawn curve hands over to the fold's by 0.3.
  If the guide rises into a corner where the upper stroke hangs below
  its smoothed bottom, the rig lifts the last mesh interval by that drop,
  capped at the guide's rise, and continues the slope for up to one more
  interval. The guide must span at least two knot intervals. Where a faint end
  stops it short of the corner, its nearest slope stands in for up to one
  knot interval and the lift fades over one more. Each lip layer moves by the same amount at a knot, top to
  bottom, so the tip keeps its thickness. The lift holds through 0.3 and
  releases by 1. A pursed mouth, whose line does not follow the drawn
  one, takes the straight part alone, and a pulled one 0.4 of the rest. The grid's lattice covers where the shift takes the
  parts, and the anchor reads the unshifted seam. A malformed line, one
  without the lip set, one over less than half the opening's columns or one
  further from the closed line anywhere than the set is tall (a line off
  another feature, or given y up) throws `ClosedMouthError` (`closedMouth…`, nothing rigged);
  `options.onClosedMouthApplied` gets the span read, the straight part at
  each end and the largest curvature, in canvas px. The path is chosen by the layers present:
  `mouth_open` crossfades, `mouth` alone stretches, the lip set folds; a
  partial set, one mixed with `mouth` or `mouth_open`, or an inside part
  without the set is refused.
- **Roll** — the head rolls 14° in the world at AngleZ ±30 about the chin:
  on a body, the body's follow rolls the chin's cell β (1.2°) about the hips
  and `headDeformer` rolls the rest, 12.8°; without one, `headDeformer` rolls
  all 14°. The neck island undoes the head's own roll, so it stays on the
  torso. Long hair hangs from the rolled head (`hairHang`): over the eyes it
  rolls with it, and below them each strand falls to the vertical, its lean
  down to 1/e in 0.4 hh (`HAIR_HANG_EASE`), its length kept. Down to 1.6 hh
  under the chin (`HAIR_HANG_REACH`) that eases into where the hair lay at
  rest, since the ends lie on the back and the shoulders, which the head's
  roll does not move: the low side's strands shorten for it (about a quarter on
  Stella), the raised side's lengthen. The rows slide sideways and keep their
  slant, so the hang itself squeezes none, and it reads the row alone, so
  `hair_front` and `hair_back` hang together whatever their lengths.
  Read off drawings: an image model drew ember, Stella, volt and bob from
  their own front renders with the head tilted 15°, two each, not told how the
  hair falls. On ember, whose straight hair shows it best, the outline goes
  the head's way on the raised side by 7 to 9 % of the face's width at the
  cheeks, 4 to 6 at the chin, 2 or 3 a third of a head below it and none from
  the chest down; the rig reads 7, 4, 2 and 0. Before, the hair was turned back about the chin by its
  depth under it (all of the roll from 2 hh down): the same rows went 4, −3,
  −8 and −9, out over the raised shoulder and bent at the low one.
  A side lock gives back 45 % about its own root (The side locks, above).
  Keyed at AngleZ 0 and ±30. Under BodyAngleZ (0 and ±10) long hair hangs the
  same way with its ends free, not at rest: they are the body's, which leans
  as well. Unhung, ember's ends, below the hips the body leans about, swung
  0.26 of a face width against the lean. No drawing stands behind that one.
- **Hair sway** (`hair.ts`) — the bangs, and the locks with them, swing on two
  springs, `hairSway` (`AngleX → HairSwayX`) and `hairTilt`
  (`AngleZ → HairSwayZ`): root-pinned, the tips travelling 0.24 hh at full
  sway (±20), growing down the layer as `t^1.4`. k 77, c 7: f₀ 1.40 Hz, ζ 0.40,
  picked from renders: at ζ 0.25 the hair rang twice for about 0.8 s after the
  Shake ended, which at this travel read as jitter, while ζ 0.40 settles in
  about 0.2 s. An instant step of the head to its end swings them at most 14
  (the tilt, 9). `HairSwayX` also follows the idle's `AmbientSway` (declared
  with the hair) at a quarter weight, the hair's slow drift in idle, peaking
  near 3.7 (about 0.044 hh).

  Everything longer swings as a hanging strand. A strand hung from its root
  moves as a sum of fixed shapes, each on a spring of its own: shape k is
  J0(j_k √(1 − s)) at s down it (j 2.405, 5.520), its frequency goes with j_k,
  and a jerk of the root drives it by 2 / (j_k J1(j_k)) (1.602, −1.065). A `lag`
  input's output is that shape's amount as it stands, so two plain springs
  swing the hair with its tips behind its middle, and neither the engine nor
  the format needed a chain. One spring on one shape, as the back hair had
  until 2026-12-27, moves every row at the same instant and read as a board;
  it also ignored the nod, which then had the first shape alone until
  2027-01-02.

  | Spring                            | Output                            | Moves                                                             | Lags                                                   |
  | --------------------------------- | --------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
  | `hairBack`                        | `HairBackSway`                    | the back hair on the first shape                                  | AngleX 1, AngleZ 0.5, BodyAngleX 0.5, BodyAngleZ 0.6   |
  | `hairBackWave`                    | `HairBackWave`                    | the back hair on the second, an S                                 | the same                                               |
  | `hairBackLift`                    | `HairBackLift`                    | the back hair apart on the first shape, its tips up               | AngleY 1, BodyAngleY 0.5                               |
  | `hairBackLiftWave`                | `HairBackLiftWave`                | the back hair apart on the second                                 | the same                                               |
  | `hairFrontLift`, `hairFrontLiftB` | `HairFrontLift`, `HairFrontLiftB` | the bangs over the forehead apart and up, every other strand each | the same as the lift, 0.86 and 1.16 of their frequency |
  | `hairSideWave`                    | `HairSideWave`                    | the side locks, bent about `rootEnd`                              | as `hairBack`                                          |
  | `hairSideLift`                    | `HairSideLift`                    | the side locks' tips aside and up, mirrored                       | as `hairBackLift`                                      |
  - _Length._ f₀ = (j₀ / 4π) √(g / L), a head unit being a real head's 0.115 m,
    `strandHz`: 1.77 Hz at 1 hh and half that at 4. The back hair is free from
    0.35 hh over the eye row down to its lowest paint (stella 4.2 hh, 0.86 Hz;
    ember 6.6, 0.69; bob 1.3, 1.55), a lock from `rootEnd` down (the longer of
    the two), the bangs count as 1.3 hh, and nothing as less than 0.5. A custom
    part baked on `HairBackSway` (a twin tail) is swung by the same spring, so
    the longest of them sets the length: by the head's hair alone, cut off at
    the nape, the tails would jitter at 1.6 Hz. Hair the canvas cuts off counts
    as long as it shows.
  - _Travel._ Every output's scale is 6, so one unit is what a whole turn gives
    at once and the ±20 range holds 3.3. A unit jerks the back hair's root
    0.3 hh (its tip 0.48 on the first shape, 0.38 on the second, 1.2 of its
    share). A swing eases off (tanh) toward a limit, 0.6 of the free length on
    the first shape (31° off plumb) and 0.13 on the second, whose end is five
    times as steep, and 2 units on the bangs, the locks and how far up the back
    hair's tips go; hence stops at ±6 as well as ±20. The bangs' limit is 1.2: at 2 the strands at the edge of
    what lifts were squeezed to 0.23 of their area on the test character where a
    turn, a nod, a roll and every swing are at their ends (about 0.4 now). On
    stella, ember, bob, kuro and mint-locks that corner leaves 0.02 (bob) to 0.20
    (stella), and the driver does
    not reach it: a head thrown from one corner of its range to the other in
    0.2 s takes the lifts to 10 of 20, and the least triangle keeps what it kept
    on the rig before, within 0.07 (0.25 to 0.35; volt's lock, which folds over
    at that corner of the head alone, goes from -0.03 to -0.14).
  - _The back hair's nod_ takes it apart as a turn takes it aside, by how far
    each point is from the axis: 0.3 hh a unit on the first shape, 1.8 times
    that on the second, which has the tips still closing as the middle opens;
    hair narrower to a side than 1 hh goes by that width instead. The springs
    are at the turn's two frequencies but heavier, ζ 0.45 and 0.35, so a beat
    runs down the hair once instead of ringing. The limits are near, 0.12 and
    0.08 of the free length, so a nod shows and a hard bounce does not blow the
    hair up. Falling in, each shape stops at 0.1 of the half width: the two add
    up on the far side of a full turn, and at 0.25 a full nod and tilt on top
    left a triangle there 0.14 of its area on the test character (0.34 with no
    nod swing). No end is held still where the body hides it: viola's,
    cut flat behind the sleeves, has 49 px of body beside it, goes 47 as her
    head bounces ±22° and 62 at ±30°, where the render still showed no cut
    edge, and holding it stopped the hair that shows. Where one does show,
    `hair.sway` under 1 is the remedy.
  - _The bangs' lift_ is over the forehead only, fading out from 0.54 to all of
    0.56 hh from the axis, or of a side lock's inner edge at `rootEnd` where it
    starts further in: a lock carries on from the bangs' cut end, and where
    they lifted over it the join showed as a step (ember).
  - _A lock's nod_ travels 0.09 hh aside and 0.1 up, no further for being long.
    As an angle, which suits a short lock, it closed stella's long thin ones
    like a pair of tongs; the user picked the bounce. Under 1 hh of free length
    it falls as the length's square: a stub, wider than it is long, folded over
    its root.
  - _Hair the canvas cuts off_ goes apart on a nod but not up, or its cut end
    shows.
  - _In idle_ the back hair's ambient lags (1.1 on the first shape, 1.33 on the
    second): followed, it moved in step with the bangs, and so it comes 0.3 to
    0.5 s behind them, its tips drifting about 0.14 hh on stella.

  The strengths are the user's pick (2026-12-27) from motion clips of the rig as
  it was, this one and one 1.7 times as wide, on stella and ember, with this one
  beside the old rig on mint-locks and kuro. On a 26° turn with the body
  stella's tips travel 87 px where they went 14, ember's 113 (14 before), the
  tip 0.09 to 0.15 s after the middle. The nod's come from 2027-01-02, from
  agents judging shuffled film strips without knowing which was which. Of the
  old rig, this one and one with limits of 0.3 and 0.15 of the free length, on
  stella, ember, twin-tails and viola, five put this one first 24 times of 30
  and last never, the wider one first never. Viola's ends were still held then;
  without that, six more, three of them with the order turned round, all took
  this one over the old rig on her nod and on mint-locks' nod and bounce, and
  split evenly on her bounce, whose smooth outline shows every change of width.
  With the head bouncing ±22° every 0.75 s the outline's widest row changes by
  1.34 times on ember (1.17 before) and 1.26 on stella (1.19); on a plain Nod by
  1.15 (1.07) and 1.15 (1.09). The idle's slow nods move stella's tips by 7 px
  at most.

  `packages/mcp/__tests__/hair-motion.test.ts` drives the real `IkiMotion`
  through the Shake, the Tilt, a 100 ms turn-and-tilt to the full range and
  200 ms head sweeps from one end of the range to the other (both directions,
  the axes alone and turn and tilt together) from every ambient phase, and
  every raw peak stays under the range of 20 (the bangs' turn sweep reaches
  19.8), the others' with a margin, under 19.5. A 200 ms sweep of the head's
  and the body's angles together passes it (27 on ember) and is held at the
  range's end, where the swing has all but levelled off. A one-frame jump of
  `AmbientSway` (a slider) snaps the back by its bound, as `AngleX` already
  does. `rigPlan.hair.sway` scales every travel here, the turn's, the nod's and
  the idle's alike. The strands' swings stay inside their limits at any value
  but the nod's, whose opening scales with it, its limits being near;
  `HairSwayX` and `HairSwayZ` have none and scale in full, so at 5, with every
  swing at its end, a side lock folds over (0.47 or more is kept at the outputs
  a turn gives). No spring constant is in the plan.

- **Breath** — the shoulders (and the neck) lift 0.03 hh, the head 0.02 hh.
  On a body, the body warp lifts the chin's cell with the shoulders, so the
  head's own breath is the difference, a 0.01 hh drop; the hips and what lies
  under them stay.

## Expressions and motions

By default, every rigged model declares ten motions, three loops and up to eleven expressions
(twelve with a `squeeze` eye set; a caller's own add more; `src/animations.ts`: `defaultExpressions`, then `withEyeSets`), each with a description a host picks it by — an LLM
choosing from the descriptions, say. A caller's own merge into them (`Extra
expressions, motions and loops`). A term adds unless noted. A rig with a
drawn eye set (`Eye sets`, above) naming `squeeze` adds the `squeeze` row, and
a set on any expression the model has adds the "with its eye set" term (the
table lists the three drawn today); with any set every expression takes
`fadeIn` 0.12 s, and each one that carries a set `fadeOut` 0.2 s.

| Expression    | Terms                                                                                                                                                                                                                                                                         | Description                                                                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `smile`       | EyeLOpen/EyeROpen 0.85 (multiply) · EyeLSmile/EyeRSmile +1 · EyeLForm/EyeRForm +0.3 · MouthForm +0.75 · BrowLY/BrowRY +0.25 · Cheek +0.5                                                                                                                                      | "Smiling and pleased: warm, friendly, content. For greetings, thanks, agreement and gentle happiness."                                                             |
| `laugh`       | EyeLOpen/EyeROpen 0 (multiply) · EyeLSmile/EyeRSmile +1 · MouthForm +1 · MouthOpenY 0.95 (overwrite) · BrowLY/BrowRY +0.4 · Cheek +0.65 · AngleY +4 · with its eye set: ParamEyeSetLaugh 1 (overwrite)                                                                        | "Laughing, eyes shut and mouth open: delighted, amused. For jokes, playfulness and big joy."                                                                       |
| `wink`        | EyeLOpen 0 (multiply) · EyeLSmile +1 · MouthForm +0.65 · MouthCorner +0.2 · BrowLY −0.35 / BrowRY +0.4 · Cheek +0.5 · AngleZ +7                                                                                                                                               | "Winking, one eye shut over a smile: playful, teasing, a shared secret. For a joke between friends, a hint or a cheeky line."                                      |
| `angry`       | EyeLOpen/EyeROpen 0.88 (multiply) · EyeLForm/EyeRForm −1 · EyeBallY +0.35 · MouthForm −0.7 · MouthWidth −0.2 · BrowLY/BrowRY −0.6 · BrowLAngle +1 / BrowRAngle −1 · AngleY −9                                                                                                 | "Angry or annoyed, glaring from under the brows. For irritation, frustration, indignation or scolding."                                                            |
| `sad`         | EyeLOpen/EyeROpen 0.78 (multiply) · EyeLForm/EyeRForm +1 · EyeBallY −0.55 · MouthForm −0.8 · MouthWidth −0.3 · BrowLY/BrowRY +0.35 · BrowLAngle −1 / BrowRAngle +1 · AngleY −10 · AngleZ +6                                                                                   | "Sad or disappointed, downcast. For sorrow, regret, apology or sympathy."                                                                                          |
| `surprised`   | BrowLY/BrowRY +1 · MouthForm −0.3 · MouthWidth −0.9 · MouthOpenY 0.85 (overwrite) · AngleY +6 · with its eye set: ParamEyeSetSurprised 1 (overwrite)                                                                                                                          | "Surprised, mouth dropped open: startled, amazed. For shock, sudden news or disbelief."                                                                            |
| `shy`         | EyeLOpen/EyeROpen 0.8 (multiply) · EyeLSmile/EyeRSmile +1 · EyeLForm/EyeRForm +0.4 · EyeBallX −0.55 · EyeBallY −0.5 · MouthForm +0.45 · MouthWidth −0.4 · MouthX −0.3 · Cheek +1 · BrowLY/BrowRY +0.1 · BrowLAngle −0.4 / BrowRAngle +0.4 · AngleX +7 · AngleY −7 · AngleZ +6 | "Shy or embarrassed: bashful, flustered. For being praised, teased or caught off guard."                                                                           |
| `nervous`     | EyeLOpen/EyeROpen 0.95 (multiply) · EyeLForm/EyeRForm +0.7 · EyeBallX +0.7 · EyeBallY −0.15 · MouthForm −0.6 · MouthWidth −0.35 · BrowLY/BrowRY +0.4 · BrowLAngle −0.8 / BrowRAngle +0.8 · AngleX −8                                                                          | "Nervous or worried: uneasy, tense, unsure. For a risky choice, waiting on an outcome or a close call ahead."                                                      |
| `relieved`    | EyeLOpen/EyeROpen 0 (multiply) · MouthForm +0.55 · BrowLY/BrowRY +0.15 · BrowLAngle −0.6 / BrowRAngle +0.6 · Cheek +0.3 · AngleY −5                                                                                                                                           | "Relieved or relaxed, the tension let go: eyes gently shut over a small smile. For a narrow escape, a risk that paid off, good news after worry or a calm moment." |
| `smug`        | EyeLOpen/EyeROpen 0.65 (multiply) · EyeLForm/EyeRForm −0.35 · EyeBallY −0.35 · MouthForm +0.4 · MouthX +0.1 · MouthCorner +0.5 · BrowLY +0.7 / BrowRY −0.3 · BrowLAngle +0.4 / BrowRAngle −0.4 · AngleY +7 · AngleZ −6                                                        | "Smug, half-lidded with a knowing smile and the chin up: proud, teasing, told you so. For boasting, a win or friendly provocation."                                |
| `unimpressed` | EyeLOpen/EyeROpen 0.5 (multiply) · EyeBallX +0.25 · MouthForm −0.5 · MouthWidth −0.15 · MouthX +0.4 · BrowLY/BrowRY −0.4 · BrowLAngle +0.2 / BrowRAngle −0.2 · AngleX −6                                                                                                      | "Unimpressed, a flat half-lidded stare: deadpan, bored, doubtful, sleepy. For a bad joke, a dull topic, mild disgust or being tired."                              |
| `squeeze`     | with its eye set only: EyeLOpen/EyeROpen 0 (multiply) · MouthForm −0.55 · MouthWidth −0.55 · ParamEyeSetSqueeze 1 (overwrite)                                                                                                                                                 | "Eyes squeezed tightly shut, the (>\_<) face: flustered, overwhelmed, bracing, 'ugh!'. For embarrassment, frustration and a cute wince."                           |

One clip per group, so a host plays (`Nod`, 0). Keys are `[t s, value]`. A
model with a pose forearm adds `Wave` (below the table).

| Group      | Curve               | Keys                                                                                         | Duration | Fade-in | Description                                                                                                                     |
| ---------- | ------------------- | -------------------------------------------------------------------------------------------- | -------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `Nod`      | AngleY              | (0, 0) (0.12, 4) (0.37, −20) (0.64, 4) (0.86, −2) (1.1, 0)                                   | 1.1 s    | 0.12 s  | "Nods yes: agreement, acknowledgement, understanding."                                                                          |
|            | BodyAngleY          | (0, 0) (0.44, −4) (0.74, 1) (1.1, 0)                                                         |          |         |                                                                                                                                 |
| `Shake`    | AngleX              | (0, 0) (0.08, 3) (0.28, −19) (0.53, 17) (0.78, −12) (1.02, 5) (1.35, 0)                      | 1.35 s   | 0.1 s   | "Shakes the head no: disagreement, refusal, disbelief."                                                                         |
|            | BodyAngleX          | (0, 0) (0.37, −4) (0.62, 3.5) (0.87, −2.5) (1.35, 0)                                         |          |         |                                                                                                                                 |
| `Tilt`     | AngleZ              | (0, 0) (0.12, −3) (0.44, 20) (0.65, 17.5) (1.2, 17.5) (1.7, 0)                               | 1.7 s    | 0.12 s  | "Tilts the head to one side and back: curiosity, puzzlement, a question."                                                       |
|            | AngleX              | (0, 0) (0.46, 6) (1.2, 6) (1.7, 0)                                                           |          |         |                                                                                                                                 |
|            | BodyAngleZ          | (0, 0) (0.14, 0) (0.56, 3) (1.3, 3) (1.7, 0)                                                 |          |         |                                                                                                                                 |
| `Flinch`   | AngleY              | (0, 0) (0.12, 13) (0.3, 7) (0.5, 8) (0.95, 0)                                                | 0.95 s   | 0.05 s  | "Flinches back in a short start, blinking: a sudden scare, a jolt, something going wrong at once."                              |
|            | BodyAngleY          | (0, 0) (0.06, −5) (0.17, 9) (0.34, 1) (0.55, 3) (0.95, 0)                                    |          |         |                                                                                                                                 |
|            | EyeLOpen/EyeROpen   | (0, 1) (0.05, 0) (0.16, 0) (0.28, 1) (0.95, 1)                                               |          |         |                                                                                                                                 |
|            | EyeLForm/EyeRForm   | (0, 0) (0.16, 0.5) (0.6, 0.5) (0.95, 0)                                                      |          |         |                                                                                                                                 |
|            | BrowLY/BrowRY       | (0, 0) (0.12, 0.8) (0.55, 0.6) (0.95, 0)                                                     |          |         |                                                                                                                                 |
|            | BrowLAngle          | (0, 0) (0.14, −0.6) (0.55, −0.6) (0.95, 0)                                                   |          |         |                                                                                                                                 |
|            | BrowRAngle          | (0, 0) (0.14, 0.6) (0.55, 0.6) (0.95, 0)                                                     |          |         |                                                                                                                                 |
|            | MouthForm           | (0, 0) (0.12, −0.7) (0.6, −0.6) (0.95, 0)                                                    |          |         |                                                                                                                                 |
|            | MouthWidth          | (0, 0) (0.12, −0.7) (0.6, −0.6) (0.95, 0)                                                    |          |         |                                                                                                                                 |
|            | ArmL/ArmR           | (0, 0) (0.16, 12) (0.36, 4) (0.6, 5) (0.95, 0)                                               |          |         |                                                                                                                                 |
| `Bounce`   | BodyAngleY          | (0, 0) (0.12, −9) (0.28, 7) (0.44, −9) (0.6, 7) (0.77, −5) (0.95, 2) (1.25, 0)               | 1.25 s   | 0.08 s  | "Bounces twice with excitement: cheering, celebrating, a win or big joy."                                                       |
|            | AngleY              | (0, 0) (0.16, −7) (0.32, 10) (0.48, −7) (0.64, 10) (0.82, −4) (1.25, 0)                      |          |         |                                                                                                                                 |
|            | AngleZ              | (0, 0) (0.32, 5) (0.64, −5) (1.25, 0)                                                        |          |         |                                                                                                                                 |
|            | EyeLSmile/EyeRSmile | (0, 0) (0.1, 1) (1.05, 1) (1.25, 0)                                                          |          |         |                                                                                                                                 |
|            | BrowLY/BrowRY       | (0, 0) (0.16, 0.5) (0.9, 0.5) (1.25, 0)                                                      |          |         |                                                                                                                                 |
|            | MouthForm           | (0, 0) (0.15, 0.8) (0.95, 0.8) (1.25, 0)                                                     |          |         |                                                                                                                                 |
|            | Cheek               | (0, 0) (0.2, 0.5) (0.95, 0.5) (1.25, 0)                                                      |          |         |                                                                                                                                 |
|            | ArmL/ArmR           | (0, 0) (0.14, −3) (0.32, 12) (0.46, 2) (0.64, 12) (0.82, 1) (1.25, 0)                        |          |         |                                                                                                                                 |
|            | ElbowL/ElbowR       | (0, 0) (0.34, 22) (0.66, 22) (1.25, 0)                                                       |          |         |                                                                                                                                 |
| `Droop`    | AngleY              | (0, 0) (0.35, 4) (0.95, −23) (1.9, −21) (2.8, 0)                                             | 2.8 s    | 0.25 s  | "Breathes in, then droops the head and slumps, and slowly recovers: defeat, disappointment, a deflated sigh."                   |
|            | AngleZ              | (0, 0) (0.35, 0) (1, 6) (1.9, 6) (2.8, 0)                                                    |          |         |                                                                                                                                 |
|            | BodyAngleY          | (0, 0) (0.42, 2) (1.1, −8) (2, −7) (2.8, 0)                                                  |          |         |                                                                                                                                 |
|            | EyeLOpen/EyeROpen   | (0, 1) (0.45, 1) (0.95, 0.5) (1.9, 0.55) (2.4, 1) (2.8, 1)                                   |          |         |                                                                                                                                 |
|            | EyeLForm/EyeRForm   | (0, 0) (0.45, 0) (0.95, 0.8) (1.9, 0.8) (2.6, 0) (2.8, 0)                                    |          |         |                                                                                                                                 |
|            | BrowLY/BrowRY       | (0, 0) (0.45, 0.1) (1, 0.3) (1.9, 0.3) (2.8, 0)                                              |          |         |                                                                                                                                 |
|            | BrowLAngle          | (0, 0) (0.45, 0) (1, −0.9) (1.9, −0.9) (2.8, 0)                                              |          |         |                                                                                                                                 |
|            | BrowRAngle          | (0, 0) (0.45, 0) (1, 0.9) (1.9, 0.9) (2.8, 0)                                                |          |         |                                                                                                                                 |
|            | MouthForm           | (0, 0) (0.45, 0) (1, −0.9) (1.9, −0.9) (2.6, 0) (2.8, 0)                                     |          |         |                                                                                                                                 |
|            | ArmL/ArmR           | (0, 0) (0.45, 3) (1.1, −4) (2, −4) (2.8, 0)                                                  |          |         |                                                                                                                                 |
| `Wink`     | EyeLOpen            | (0, 1) (0.12, 0) (0.72, 0) (0.9, 1) (1.2, 1)                                                 | 1.2 s    | 0.08 s  | "Winks once and smiles: playful, a shared secret, just kidding."                                                                |
|            | EyeROpen            | (0, 1) (1.2, 1)                                                                              |          |         |                                                                                                                                 |
|            | EyeLSmile           | (0, 0) (0.08, 1) (0.92, 1) (1.2, 0)                                                          |          |         |                                                                                                                                 |
|            | AngleZ              | (0, 0) (0.1, −2) (0.34, 11) (0.76, 9) (1.2, 0)                                               |          |         |                                                                                                                                 |
|            | MouthForm           | (0, 0) (0.16, 0.65) (0.8, 0.65) (1.2, 0)                                                     |          |         |                                                                                                                                 |
|            | MouthCorner         | (0, 0) (0.16, 0.2) (0.8, 0.2) (1.2, 0)                                                       |          |         |                                                                                                                                 |
|            | BrowLY              | (0, 0) (0.12, −0.35) (0.72, −0.35) (1.2, 0)                                                  |          |         |                                                                                                                                 |
|            | BrowRY              | (0, 0) (0.16, 0.4) (0.72, 0.4) (1.2, 0)                                                      |          |         |                                                                                                                                 |
|            | Cheek               | (0, 0) (0.2, 0.5) (0.8, 0.5) (1.2, 0)                                                        |          |         |                                                                                                                                 |
|            | BodyAngleZ          | (0, 0) (0.12, 0) (0.44, 3) (0.82, 2.5) (1.2, 0)                                              |          |         |                                                                                                                                 |
| `Giggle`   | AngleY              | (0, 0) (0.1, 3) (0.28, −8) (0.42, −4) (0.56, −9) (0.7, −4) (0.84, −9) (1, −4) (1.5, 0)       | 1.5 s    | 0.1 s   | "Giggles with the eyes shut and the shoulders shaking: amused, tickled, holding in a laugh."                                    |
|            | BodyAngleY          | (0, 0) (0.2, −6) (0.34, −1.5) (0.48, −7) (0.62, −2) (0.76, −7) (0.9, −2) (1.05, −4) (1.5, 0) |          |         |                                                                                                                                 |
|            | AngleZ              | (0, 0) (0.45, 7) (1, 6) (1.5, 0)                                                             |          |         |                                                                                                                                 |
|            | EyeLOpen/EyeROpen   | (0, 1) (0.18, 0) (1.05, 0) (1.25, 1) (1.5, 1)                                                |          |         |                                                                                                                                 |
|            | EyeLSmile/EyeRSmile | (0, 0) (0.1, 1) (1.25, 1) (1.5, 0)                                                           |          |         |                                                                                                                                 |
|            | MouthForm           | (0, 0) (0.18, 0.8) (1.1, 0.8) (1.5, 0)                                                       |          |         |                                                                                                                                 |
|            | Cheek               | (0, 0) (0.25, 0.5) (1.1, 0.5) (1.5, 0)                                                       |          |         |                                                                                                                                 |
| `Bow`      | AngleY              | (0, 0) (0.15, 3) (0.7, −28) (1.35, −28) (2.4, 0)                                             | 2.4 s    | 0.15 s  | "Bows with the eyes closed: a formal greeting, thanks, an apology, goodbye."                                                    |
|            | BodyAngleY          | (0, 0) (0.2, 1) (0.8, −10) (1.4, −10) (2.4, 0)                                               |          |         |                                                                                                                                 |
|            | EyeLOpen/EyeROpen   | (0, 1) (0.3, 1) (0.6, 0) (1.5, 0) (1.85, 1) (2.4, 1)                                         |          |         |                                                                                                                                 |
| `TurnAway` | EyeLOpen/EyeROpen   | (0, 1) (0.1, 1) (0.24, 0) (1.2, 0) (1.4, 0.85) (1.8, 0.85) (2.1, 1) (2.4, 1)                 | 2.4 s    | 0.12 s  | "Turns the face away with a huff, eyes shut and pouting, then peeks back: sulking, offended, embarrassed, not wanting to look." |
|            | EyeBallX            | (0, 0) (0.12, −0.5) (0.5, −0.6) (1.15, −0.6) (1.4, 0.6) (1.75, 0.5) (2.4, 0)                 |          |         |                                                                                                                                 |
|            | EyeLForm/EyeRForm   | (0, 0) (1.2, 0) (1.4, −0.5) (1.8, −0.5) (2.4, 0)                                             |          |         |                                                                                                                                 |
|            | BrowLY/BrowRY       | (0, 0) (0.3, −0.5) (1.2, −0.5) (1.45, 0.1) (1.8, 0.1) (2.4, 0)                               |          |         |                                                                                                                                 |
|            | BrowLAngle          | (0, 0) (0.3, 0.9) (1.2, 0.9) (1.5, 0.3) (1.8, 0.3) (2.4, 0)                                  |          |         |                                                                                                                                 |
|            | BrowRAngle          | (0, 0) (0.3, −0.9) (1.2, −0.9) (1.5, −0.3) (1.8, −0.3) (2.4, 0)                              |          |         |                                                                                                                                 |
|            | MouthForm           | (0, 0) (0.32, −0.8) (1.75, −0.8) (2.4, 0)                                                    |          |         |                                                                                                                                 |
|            | MouthWidth          | (0, 0) (0.32, −0.6) (1.75, −0.6) (2.4, 0)                                                    |          |         |                                                                                                                                 |
|            | Cheek               | (0, 0) (0.5, 0.6) (1.8, 0.6) (2.4, 0)                                                        |          |         |                                                                                                                                 |
|            | AngleX              | (0, 0) (0.12, 3) (0.5, −24) (0.72, −21) (1.65, −21) (2.4, 0)                                 |          |         |                                                                                                                                 |
|            | AngleY              | (0, 0) (0.5, 6) (1.65, 5) (2.4, 0)                                                           |          |         |                                                                                                                                 |
|            | BodyAngleX          | (0, 0) (0.15, 1) (0.62, −6) (1.75, −5) (2.4, 0)                                              |          |         |                                                                                                                                 |

Three loops, one clip each, which a host switches to with `IkiMotion.setLoop`.
Keys are `[t s, value]`.

| Group       | Curve      | Keys                                                                                                                                                                           | Duration | Description                                                                                                                               |
| ----------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `Listening` | AngleY     | (0, 0) (2.2, 1) (3.6, 0.6) (3.9, −5) (4.2, 1.2) (4.5, 0) (5.8, 0.8) (8, 0.2) (10, 1.2) (13.2, 0.5) (13.5, −5) (13.8, 0.8) (14.1, −3) (14.4, 1) (14.8, 0.2) (16.5, 0.8) (18, 0) | 18.0 s   | "Listening with the head tilted a little, nodding along now and then: attentive, taking it in. For while the user is speaking or typing." |
|             | AngleZ     | (0, 7.8) (2.4, 10.4) (4.8, 8.5) (7.5, 10.8) (10, 8.2) (13, 11.1) (15.6, 8.8) (18, 7.8)                                                                                         |          |                                                                                                                                           |
| `Thinking`  | AngleX     | (0, 9) (3.5, 11) (9, 9)                                                                                                                                                        | 9.0 s    | "Thinking it over, looking up and aside with the head tilted: pondering, recalling, working something out. For the wait before a reply."  |
|             | AngleY     | (0, 5) (5, 7) (9, 5)                                                                                                                                                           |          |                                                                                                                                           |
|             | AngleZ     | (0, −6) (4.5, −8) (9, −6)                                                                                                                                                      |          |                                                                                                                                           |
|             | EyeBallX   | (0, 0.55) (4, 0.65) (9, 0.55)                                                                                                                                                  |          |                                                                                                                                           |
|             | EyeBallY   | (0, 0.45) (5.5, 0.55) (9, 0.45)                                                                                                                                                |          |                                                                                                                                           |
| `Swaying`   | AngleZ     | (0, −9) (0.7, 0) (1.2, 9) (1.9, 0) (2.4, −9) (3.1, 0) (3.6, 9) (4.3, 0) (4.8, −9)                                                                                              | 4.8 s    | "Swaying side to side to a beat: singing along, humming, enjoying music. For a song, a cheerful break or waiting in a good mood."         |
|             | BodyAngleZ | (0, −6) (0.45, 0) (1.2, 6) (1.65, 0) (2.4, −6) (2.85, 0) (3.6, 6) (4.05, 0) (4.8, −6)                                                                                          |          |                                                                                                                                           |
|             | AngleY     | (0, −3) (0.6, 3) (1.2, −3) (1.8, 3) (2.4, −3) (3, 3) (3.6, −3) (4.2, 3) (4.8, −3)                                                                                              |          |                                                                                                                                           |
|             | BodyAngleY | (0, −3) (0.55, 1.5) (1.2, −3) (1.75, 1.5) (2.4, −3) (2.95, 1.5) (3.6, −3) (4.15, 1.5) (4.8, −3)                                                                                |          |                                                                                                                                           |

- **Loops.** A host switches with `IkiMotion.setLoop(group)`; `"Idle"` is the
  procedural idle, the default. A loop takes from the idle only the head and gaze parameters it
  keys, and leaves it the rest. `Listening` keys AngleY and AngleZ: a held
  tilt (7.8 to 11.1°) with small nods (5°; a single nod, later a double one)
  and a slow drift of about a degree between them. So the turn (AngleX) and
  the eyes stay the idle's: saccades, a host's gaze target and the head's turn
  toward it keep working, but the head no longer follows a target up and down
  while listening. The `Nod` motion (20°) still plays over the loop and hands
  back to it. `Thinking` keys all five head and gaze parameters, so the head
  does not chase the idle's gaze picks, which nobody sees while the loop has
  the eyes. A held `setGazeTarget` still takes the eyes under `Thinking`, but
  no longer the head, so a host calls `clearGazeTarget()` while it thinks. A
  model without the gaze parameters (no iris layer) keeps `Thinking` as a
  head-only pose. `Swaying` keys AngleZ, AngleY and the body's same two: two
  sways of 2.4 s, the body crossing the middle about a quarter of a second
  before the head, a dip on each beat; the turn and the eyes stay the idle's.
  Every curve starts and ends on one value, at a turning
  point, so a `smooth` curve, which rests at its first and last key, loops
  without a hitch. Blink, the `Breath` parameter and the ambient sway run
  under all three; the head's breath lift goes with AngleY, which they all key.
  The rig writes no `Speaking` loop, because lip-sync is the host's, and no `Idle`,
  because the procedural idle is the better default.

- **The Wave.** `defaultMotions(declared)` returns the ten groups always
  and `Wave` only when `ParamArmR`, `ParamArmPoseR` and `ParamArmPoseAngleR`
  are all declared: the validator rejects a curve on an undeclared parameter,
  and a bust has none of them. "Waves hello with the right hand: greeting,
  goodbye, getting attention.", 2.9 s: the raise from 0.1 to 0.5 s, held, lowered from 2.2 to 2.7 s;
  `ParamArmR` lifted to 14 with it and giving 3 or so against each rock;
  `ParamArmPoseAngleR` three rocks and a small last one between 0.3 and 2.2 s, 13
  out and 8 in, where the face is, dying down; the head up a little
  and tilted away from the hand (`ParamAngleY` 4, `ParamAngleZ` 8), the body after
  it (`ParamBodyAngleZ` 3). Every curve is keyed 0 at its first and last key. The fades are short (0.1 and 0.15 s): a
  clip's fade blends every curve, the raise included, and it eases by itself. The
  values are our own, picked by eye on ember.
- **Blends.** EyeOpen multiplies, so the procedural blink keeps running
  under it and at 0 the eyes stay shut. MouthOpenY overwrites, and a host's
  lip-sync, written after the expression, wins. Every other term adds onto a
  parameter that rests at 0, and the engine clamps the sum to its range.
- **The filter.** A model declares the brows, the gaze, the lids' slant, Cheek
  and MouthWidth, MouthX and MouthCorner only with the layers they move
  (`brow_L` / `brow_R`; an iris, pupil or highlight; an upper lash; a blush; the
  lip set). A kept expression keeps only its terms on parameters the model
  declares. On a mouth without a lip set `smug`, whose look the last three
  carry, is all in MouthForm (`plainForm` 1). An expression whose look rests on
  a missing part is left out, so a host never picks one the face cannot show:
  only `shy`, which needs the blush or the glance aside. The others show in the
  lids, the mouth and the head, which every rig declares, so a model with only
  the required layers keeps those ten, and none is emptied. A clip keeps only
  its curves on declared ids (a bust without a `body` layer declares no body
  ids, a bust no arms), and each keeps a head curve, so none is emptied. The
  Wave moves the right arm and its pose forearm, so it is attached only when its
  three ids are declared.
- **The head in an expression.** An expression adds a posture of a few degrees
  on AngleX, AngleY and AngleZ over what the idle, a loop or a motion does with
  them, held for as long as it shows. It is half of what tells the
  sad face from the angry one at a chat window's size.
- **How a motion is keyed.** It opens with a small move the other way (0.08 to
  0.15 s), the body follows the head by about 0.1 s, and it passes rest once
  before it settles, or comes back slowly. BodyAngleY + hardly raises the body
  and − sinks it a good deal, so what is to be seen of the body dips. The arms
  stay within ±12, the drawn arms' range, but in the Wave, which a drawn arm
  never has. A motion with a feeling in it
  (Flinch, Bounce, Droop, Wink, Giggle, TurnAway) moves the eyes and the mouth
  too, and all but Giggle the brows: on the head and the body alone TurnAway sulked under a blank
  face. An expression adds onto them. Nod, Shake, Tilt and Bow leave the mouth
  and the brows to the expression. A curve on a lid starts and ends
  open, at 1, and holds the blink off while it plays. `Nod` and `Shake` leave
  AngleZ alone, since a one-shot replaces what a loop writes: a nod while
  `Listening` keeps the tilt.
- **Brow signs.** Brow angles are raw per side and CCW-positive on screen.
  The character's left brow sits at +x, so its inner end is its screen-left
  end, which a CCW turn drops; the right brow's inner end is its screen-right
  end, which a CCW turn lifts. A mirror pair therefore takes opposite signs:
  `angry`, `smug` and `unimpressed` are L +, R − (inner ends down); `sad`,
  `shy`, `nervous` and `relieved` are L −, R + (inner ends up). EyeForm needs
  no such care: the same sign is the same look on both eyes.
- **Fades.** Without a drawn eye set no expression sets a fade, so each fades over the format's
  `DEFAULT_FADE_SECONDS` (0.4 s). Every motion sets its own fade-in (0.05 to
  0.25 s), because the default would still be damping the opening move; the
  fade-out is the default, but for Flinch (0.2 s) and Wink (0.25 s). The Wave
  fades out in 0.15 s, since its raise eases by itself. No loop sets a fade, so a
  switch into one takes the full 0.4 s, not capped by the clip. No curve
  sets an interpolation, so each is `smooth`.
- **How the values were picked.** By eye. The first set (2026-10) moved the
  brows and the mouth alone, and at the size a face has in a chat window `sad`,
  `angry` and `nervous` could not be told apart, the more so under bangs that
  hide the brows. The present one (2026-12) was picked on Stella, Kuro, Bob,
  Mint, the pink twin-tailed character and a full body, each expression beside
  the old one and beside rest: the lids, the gaze and the head carry it, the
  brows add to it. `relieved` was tried half-lidded, where it read as sleepy,
  and shut won. The motions were filmed old beside new on the full body; the
  old ones moved the head alone, and the body stood still under it. `blushRest`
  is the medium of three candidates (2026-10).
  The loops were picked in 2026-12 on the six corpus characters, judged in
  motion through Idle → Listening → Thinking → Idle → Listening → Idle. The
  first candidate was run at 0.7, 1 and 1.3 times; the three were hard to tell
  apart in motion and the tilt at 0.7 could not be told from the idle in
  stills, so Listening's tilt took 1.3 and Thinking stayed at 1. Listening was
  then tried with no nod, a 5° nod and an 8° nod: 5° won, because 8° reads as
  agreeing rather than listening. With the nods its clip grew from 10 s to
  18 s, one nod and later a double one, unevenly spaced, so the loop does not
  tick like a metronome.

## Known limits

- A bake on a declared parameter has limits of its own. The body's room is
  `BODY_GRID_PAD` (6 px) past its box, on the channels' sum: it limits how far
  a vertex leaves the box, not how far one inside it moves. The lattice
  widens for a part worn on the body, not for the body's own bakes. The head, the neck and
  the arms do not follow a body bake: they hang from the warp's cells. A
  custom part tied to a baked role part comes off it unless the channel is
  still at the tie or the part is baked with it, and the custom gate sees
  that at the channel's range ends only (a spring of `extraPhysics` passes
  through the interior values in motion, which neither reads). A role part has no re-mesh: a field
  finer than its mesh is read at its vertices. The fold report reads a
  channel at its range ends alone, so its interior stops and their crosses
  with the rig's own parameters are passed to `render_poses` as `poses`.
- `extraPhysics` has limits. Springs only: no chain, since an angle needs a
  rotation a caller can declare. An input is never a physics output, so a
  spring cannot follow the hair sway's output. A dead or pinned spring is a
  report line, not a refusal, and the report has no reading for a spring that
  has not settled (`final` is one sample of a spring that may still be
  swinging). Of the default animations only
  Shake and TurnAway move `ParamBodyAngleX`, and Tilt, Wink, Wave and the
  Swaying loop `ParamBodyAngleZ`, so a spring fed by one waits for those, a host
  or an extra animation.
- A drawn arm (`drawnArms`) has no elbow: it turns rigidly about its shoulder
  within `DRAWN_ARM_RANGE`, and a bent arm is one drawing that does not bend.
  Two drawn arms that cross, or one that crosses the body, do not know of each
  other: each is drawn after the body and turns alone. An arm is drawn under
  the face and the hair (its draw order is the hanging arm's), so one raised
  beside the head is covered where it overlaps them.
- A head tilts about its chin; a drawn one tilts about a point nearer its
  middle, so its crown goes less far and its chin the other way (bob's drawings:
  the crown 11 % of the face's width, the rig's 25). Hair ending at the jaw has
  little length to hang, so there the difference shows most.
- A stop patch fades linearly to rest and reaches neighbouring poses by the
  bilinear blend: half strength at 15°, none at the opposite corner. The fold
  check samples rest, the singles and the corners, not between stops. The
  body's own invariants (`refuseFold`, the cap bound, the far-iris bound) do
  not see a patch.
- The lips part a little over MouthOpen 0 (`lipsPartAt`, about 0.05): shut,
  the skin is tucked up under the line by one stroke. A mouth drawn as a dot, a
  single line or a `:3` has no opening to fold and stays on the legacy path.
  The seam's share, 0.4, is a constant until a character needs a knob.
- A face drawn without a neck whose chin tapers long and straight can read as
  a plateau, and the rig then holds the chin's tip still as a neck island. Nothing
  bounds the turn by a neck drawn on the torso either: the chin may slide past it,
  and only a render of the turned head shows whether its top stays hidden.
- A tilted head is covered up to about 8° where its ears are drawn. Without
  ears nothing tells the tilt, and over a neck it loses up to 5 % of its paint
  at 8°. From 12° a face with a neck, or in parallax one with a single ear,
  loses 2 to 14 % at the jaw, the ear or the temple: the neck's sides and the
  chin are looked for about an upright axis, and a steep ear no longer steps
  out of its side. In parallax a tilted face over a neck can also fold a
  triangle or two beside the head's edge on the turn, from about 4°.
- In parallax a pair of ears cuts the jaw alike on both sides of the axis, so a
  pointed chin drawn off the axis loses the tip's paint on its own side.
  Projection follows the measured jaw there and keeps it.
- An ear on one side only is missed, and a strip of the other side lost, where
  a bump on the other side steps out as an ear does, where the ear starts
  in the plate's top fifth (in projection, there and more than 0.4 hh above the
  eyes), or where its lobe slopes back to the cheek by less
  than an ear's step. The outline cannot say which bump is the ear: give such
  a face its ears as layers (`ear_L` / `ear_R`), where nothing is guessed.
  The other way round, a pair whose one ear is much the shorter, its
  lobe a long even slope, can be read as one ear over a neck, and fold.
- An ear's island is cut along a chord under it, not along the drawn
  outline where the ear meets the cheek (which the alpha does not show). The
  head island runs about 3 px past the chord, which keeps a nearly straight
  cheek's outline on the head. A cheek that bows further out than that
  leaves its outline with the ear on the far side, so there the head's edge
  slides over the ear unlined; and the few px of the ear's root the head
  carries slide with it.
- The forehead's hold reads the turn alone, and the front hair alone. A nod
  on top of the turn moves the bangs and the plate by different amounts, so a
  row's cover is then another row's; a `hair_side_*` lock or a custom part
  over the forehead's side does not count as cover, so the plate is held
  under it as if it were bare; and from the eyes' top down nothing is held,
  so a strand that only just covers the cheek beside the eye still lets it
  out. The held span narrows by up to half: flat skin there shows nothing,
  a shadow painted on the forehead's side would squeeze. The brows ride
  their own field, so a brow's tail inside that span leads the plate by the
  hold there as well. On a twin-tail
  character (bangs covering the forehead's sides by 0–17 px at rest) the
  forehead's corner showed up to 11 px past the bangs at ±30 while the back
  hair held still and the bangs' edges turned 9–22 px of the plate's 27;
  with the back hair following the head those edges turned 19–26 px and the
  hold was small; the grade turns them less above the eyes, the hold takes up
  the difference (about 5.8 px at the hero's forehead at +30, where the face
  moves 27.1 px at the centre column and 21.3 px at the far side), and what
  the plate still projects past the hair is 0.05 px at the worst row at +30,
  none at −30.
- In parallax the chin's shade slides at most 0.45 of the neck's half-width (on the hero
  0.13 of the chin's 0.19 hh), and not on a nod (looking up uncovers the
  hidden top's shade instead). The cut follows a measured stroke only where
  the art has line work under the jaw; otherwise it is a V estimated from
  the outline. The band under the stroke goes with the chin only as far as
  the waist less the chin's full-turn slide: a cast shadow drawn past that
  stays on the neck, and shows under the jaw on the near side. Past the
  band's end the cut still runs a little under the stroke — the fringe
  margin, part thinned there, and the jaw's drop over the low filter's three
  columns — and at full turn that sliver crosses the outline: about 3 px
  deep where the jaw falls 0.56 px per column, under 5 px where it falls 0.9.
- On a row where no back hair paints behind the front hair's outer edge,
  the outline it draws turns only as the back hair does, which squeezes the
  front hair's far side strand and widens the near one (less than when the
  outline held still: it now turns 0.3 of the plate's slide); with
  `outlineFollow` at `hairFollow` the strands ride whole instead, from the
  grade's end row down, and the outline moves with the face there; above it
  they ease toward the back hair's turn as the rest of the front hair does.
- A layer set whose hair layers carry no `rowRuns` (a host that does not
  measure them) turns the front hair's outer edge only as the back hair turns,
  on every row, as if no back hair painted behind it; its crown turns as the cap's top row, graded like the rest of the front hair.
- The cap's outline rides the face only where the back hair reaches past the
  front hair's edge by the cap's motion relative to it — its follow less the
  back hair's own share of the turn, about 0.08 hh — on every row it passes
  over on the nod. Where it reaches less, the cap follows less
  out toward that edge: a local cut, then a blend toward the back hair's
  motion, column by column.
- The cap's bound covers the cap only. Below a blended cap row at or below
  the plate's top the blend ramps out, column by column, evenly in distance (not per row) to nothing at the first vertex
  row at or below the eyes' top (where the far eye's lead is whole), stepped
  up a row at a time while it lies under the irises' top — so no painted iris
  row takes any of the ramp, as shallow eyes would otherwise slow the hair
  across the iris — and no further up than the row under the cap's last; the front hair's mesh gains rows between the cap's limit and the irises' top where it had fewer than three (halving its widest segment there, never outside its box and never into a cell under 4 px, so a span too thin for that keeps its rows and a shorter ramp), so the ramp has rows to fall over; from
  that row down the front hair keeps today's motion, so the strand over the
  far eye goes as far as that eye's corner and the turn solve's far-iris
  bound is untouched; a front-hair strand there can still step past a back
  hair that barely reaches past it. What ramps is the cap row's whole ease,
  the share of the way from today's hold to the back hair's motion that its
  cut and its blend give up together, taken by the rows under it as a blend
  (until the back hair followed the head only the blend ramped, and a row
  held by its cut alone handed the cut back in the one row under it). The
  ramp is even in that share, not in the motion:
  each row's own follow still rises toward the eyes, so the steps between
  rows are smaller but not even. The pixel rows between the eyes' top and
  that vertex row take a fading share of the ramp. The front hair's grade
  ends on a vertex row at or above the higher eye's top and the irises' top, so it
  touches none of the rows from the ramp's end down.
- A bound cap row (its back hair at rest paints the pixel just inside its
  edge) that passes over back rows not holding that edge on the nod, or that
  rises above the back hair's top looking up, moves its edges with the back
  hair on the turn — the nod alone already shows them outside — and so does
  every cap row above it at those columns, the crown included. The bangs
  over the face on it ride the face: from those edges in toward the axis the
  cut and the blend each lean a cell by up to a quarter of its rest width at a
  full turn, so a cap whose held edges lie only a few cells from the axis (a
  narrow dome) still lags the face near them — and its crown with it, which
  turns as the cap's top row before the grade. On a twin-tail character (a
  back dome 6–13 px wider than the bangs', notched where the tails join it)
  at `ParamAngleX` 30 the cap's top row (canvas row 238) turns 26.8 px at the
  axis, 23.4 px 120 px toward the far side, 21.9 px at 140 px and 17.5 px at
  160 px, the plate 27.1 px and the back hair behind it 11.9 px (the body's
  carry in all of them); with the grade the same row turns 18.4 / 16.9 / 16.3
  / 14.4 px there and the hair's top row (174) 15.6 / 14.8 / 14.4 / 13.3 px;
  while the back hair held still (`backShare` 0.1 against the turn) the
  ungraded rows turned 17.2 px 40 px toward the far side and 6.3 px 80 px
  toward it.
  A cap row whose back hair at rest leaves that pixel bare draws
  the outline itself and is not bound (in a cell it shares with a blended
  row it eases toward the back hair's motion, and under a blended row it
  takes the ramp too).
- The front hair's grade (`hairCrown`) shows on the corpus as the bangs
  turning less toward their top: on the hero the centre column's top row reads
  15.6 px at `ParamAngleX` 30 (17.0 px 8 % down the hair's height) where the
  plate's 27.1 and the fringe's 29.9 stay, with next to no skin past the hair
  at the forehead's far side (the forehead's hold, above), the eye-set covers within 0.15 px
  of the plate (stella; twin-picture 0.01 px), no fold, no change in any turn
  cue or the fit, and the made-up forehead between a picture's strands as it
  was. The strands between the crown and the fringe bend a little through
  their middle on a turn (more at a lower `hairCrown`: 0 read as bending
  slightly). The turn grade ends on the lowest vertex row at or above the
  higher eye's top and the irises' top. A fringe that ends above the eyes
  while its side strands hang lower keeps a share of the turn grade at its
  tips. Looking down, the arc can reach the measured fringe higher up.
  `hair.crown` sets the
  top's share per character (default 0.25 = `hairCrown`; its recommended span
  0 to 0.5 and step 0.25 are the grid of the 2026-12-14 ladder, where 1 is the
  rig before the grade and 0.75 was never rendered; one step is about 3 px near
  the hero's hair top at `ParamAngleX` 30). `render_rig_plan_ladder` read it on 2026-12-16: the hero's centre column at 30 turns 26.8 / 20.2 /
  17.0 / 13.7 px at `hair.crown` 1 / 0.5 / 0.25 / 0, and the largest
  `hair_front` vertex differs 3.8 px from the default at 0 and at 0.5 on the
  hero, 4.0 px on stella and 4.1 px on mint; on the ladder's crops and sweep
  frames the neighbours 0, 0.25 and 0.5 could not be told apart by eye on any
  of the three (only the numbers showed them), and only 1 against the others
  (11.4 px on the hero) was within reach of the eye. A three-value ladder took
  8 to 12 s, the hero's four values with sweeps 31 s, and a search call of two
  values with sweeps 16 s; the hero's search from 0.5 with the finding "the
  bangs slide as one sheet" naming 0.25 ended on its first call, 0.25 against
  0.5, as the two could not be told apart, and kept 0.5. A blind test the same day (six judges on the plugin agents' model, nine pairs of the ladder's crops at `ParamAngleX` -30 with two identical pairs among them, three judges on the two renders side by side and three with a red and cyan overlay of the two beside them) put numbers on that. Side by side, every judge saw the face's features move at `turn.featureLead` 0.8 against 1.2 (8 px on the eyes, 15 px on the nose) and none at 1 against 1.1 (2 px), and none would call any `hair.crown` pair different, 0 against 1 included; only one called an identical pair the same. With the overlay every judge called the identical pairs the same and saw the 2 px of `turn.featureLead`, and saw `hair.crown` 1 against 0 and against 0.25, but one step of it only as faint fringes that two of the three would not call a difference; the direction of the hair's move was read right three times in six. No judge in either group could say which `hair.crown` read better, and on the `turn.featureLead` pairs 0.4 or more apart eleven judgements of twelve preferred the larger value and none the smaller: the pictures show that a value moved something, not how much is right, which takes a reference. A custom part baked off `hair_front`
  is stale after the default's change, as after any retune: the corpus's
  hairpin's `ParamAngleX` stops were measured again at its tie.
- The crown binds nothing of its own: where the back hair above and beside
  it is thinner than its slide, its top edge turns or rises past the back
  hair and draws the head's top outline itself. On a twin-tail
  character that is at most 5 px looking up (AngleY +30), as far as the nod
  alone puts it, and nothing at AngleY 0.
- A cap row that the local cut cannot bring inside its back hair blends
  toward the back hair's motion at its edges, and in toward the axis only
  as far as its cells cannot take the lean.
- The hair's springs move its layers by different amounts and out of phase,
  which nothing bounds.
- The back hair swings far enough to show what a picture never drew: hair cut
  from one ends 16 px under the body's edge, and a turn can pull that end off
  the shoulder (the import skill's `hidden-paint.md`; `hair.sway` under 1
  holds it in).
- The profile's downward nod uses one measured fringe row. On uneven bangs a shorter
  strand above that row can still pull away from the eye. On a diagonal the
  eyes tilt with the turn while the hair adds its turn and nod independently.
- The front hair's strand over the far eye is kept as far over its outer
  corner as drawn, not clear of it: on the hero the lash's tip is under the
  strand at rest. The report reads the iris's painted span, not what a
  strand covers of it, so a render measures a slightly smaller farEyeRatio
  than the report.
- In projection the eyes tip less on a diagonal than in a drawn still of
  the same turn, to keep them steady in motion. Each ear follows the jaw row
  by row and its rim takes 60% of the root's vertical travel. Its height
  changes as it turns.
- A projected turn interpolates between samples spaced 5 units apart.
  A projected nod samples the curve every 10. The profile’s nod is linear
  on either side of level.
- Nothing bounds the turn by a side lock: the far-cover and tail numbers
  are report-only (`hairSide`), no bound reads them yet. The cap's turn
  counts only the back hair as cover, so a lock painted behind the cap's
  edge may leave room for a larger turn.
- A side lock's band takes up the difference between the bangs' nod at its
  root and the plate's below. A high root near the crown stretches the
  band looking down. A low root falling with the fringe can shorten it.
  On the turn the band's rows take the
  bangs' follow across the lock's columns, fading out with the weight: on
  the side-lock fixture a row 10 px under `rootEnd` turns 14 px narrower
  (far side) or wider (near side) at ±30 (of 70 px).
- The side locks swing in phase with the bangs on the shared springs, each
  tip travelling the bangs' `amp` whatever its length.
- A side lock's body is the plate's own motion, the chin's lead included:
  from the cheek row down it leads the plate as the chin does (0.22 hh at
  the chin against 0.12), so a lock reaching past the cheek bends toward
  the turn, and past the chin it follows the chin.
- The neck island rides the head rigidly, while the torso under it narrows on
  the body's follow of the turn: at AngleX ±30 a neck point lands
  `bodyNarrow` × `bodyFollowX` (0.015) times its distance from the chin's x
  further out than the torso under it, about 1–2 px across the neck on the
  bust.
- The body warp's rotations are linear keyforms, so between the stops a point
  D from the hips lies on the chord of its arc, about D·θ²/8 short of it, θ
  the roll at the extreme (`bodyRoll` on BodyAngleZ, β on the follow).
- The cap's rim line steps in by `CAP_INSET` (tapering to none at the
  seam's ends, where it meets the bands' corners at a bend), and an arm painted with a soft silhouette edge wider
  than the inset shows a faint rim at rest.
- No glue between an arm's two bands: each turns rigidly, and only the cap
  covers the joint; nothing bends the sleeve's outline round the elbow.
- The bands overlap on the inside of a bend; the upper arm draws over the
  forearm there, so the seam row shows as the crease.
- The arms draw behind the face, the front hair and the `hair_side_*` locks, so
  a raised hand can go under a lock or the front hair's strands; the pose
  forearm draws above them all.
- The raise shortens the drawings and does not turn them: midway the hand is
  squashed for a frame or two, and a host that holds `ParamArmPoseX` between its
  ends shows it so. A clip interrupted mid-wave lowers the arm over its fade.
- The legs stand still unless `legs.sway` is raised, and never step: under it the
  feet hold still, a sink shortens each leg as drawn by about a twentieth, the
  knees going apart over it, and a leg drawn crossed over the other or bent is
  moved as if it stood straight.
- `laugh` shuts into the smiling lash's arch (EyeSmile), and the eye closes
  onto it, the white and the lashes bending toward the arch with the smile.
  Only the shut eye smiles: an open eye is the same at any EyeSmile, so
  `smile` narrows the eyes and drops their outer ends a little, but its lower
  lids do not rise (that would take a keyform of the open eye).
- Mid-smile the shut eye shows a grey line, and a laugh's last frame before
  shut thickens (the smiling lash at (1 − open)^6). Tried and dropped: a lower
  exponent shows a lid crease drawn apart from the lash twice (bob, mint), and
  overlapping the two shares needs an opacity binding past 1. A fix would be
  geometric: the smiling lash following the drawn lash's keyforms until late.
- `surprised` cannot widen the eyes: EyeOpen rests at its max. That holds for
  a model without a drawn set for it (`Eye sets`), which shows the shocked
  eyes the image model drew.
- `shy`'s downward gaze barely shows on our characters: the iris travels only
  0.1 of its width up or down at full gaze, and `shy` asks for half of that. The lids and the turned head
  carry it.
- `sad` and `surprised` raise the brows under the bangs, which draw over
  them: where the bangs come down to the brows, the raise goes under them. The
  lids' slant shows there instead.
- A single closed `mouth` drawn smiling only flattens under a negative
  MouthForm, so on such art `angry` and `sad` read as a flat mouth rather than a
  frown. A lip set frowns (`frownDepth`).
- Where a cut hands the lower corner of a lash wing to the lower lash
  (`faceFeatures.lashCorner`, for a cleaner blink), the upper lid leaves that
  corner behind as it comes down, and at EyeForm +1 the wing shows a blunt end
  (the twin-tailed character's face layers).
- A drawn eye set's eyes do not blink or look around while shown (no fold,
  smile bend or gaze on them), so a blink procedurally running under
  `squeeze` or `laugh` shows nothing of it: the old eyes are hidden. The
  swap's frames are the fade table's (`Eye sets`): the old iris stays clipped
  in until weight 0.5 and the frames read as a cross-dissolve. Two sets
  written to 1 by hand, not by an expression, both show, because nothing hides
  one by the other's parameter. In real playback a direct `squeeze` to `laugh`
  change shows both sets faintly for about four frames at 60 fps, and never
  an eyeless face.
- A custom part is drawn at one fixed order, right after its `after` role's
  last part. What hides it on a turn is its `occlusion` (see Custom parts),
  and that has limits. The part is hidden only where the named roles are drawn
  at least half opaque at the pose, with a hard edge at that contour. The
  amount follows one parameter, linearly. No custom part can be the cover, only
  a role, and not a role whose part is clipped or has no mesh (the irises, a drawn arm). Where the part has left, the cover's own art shows. The gate
  does not limit where the amount starts to rise or how wide the band is;
  `HIDDEN` reports both.
- A custom part has no spring of the rig's: it moves with the head and with
  whatever parameter a bake keys it on, a hair spring's output among them. One
  baked on a declared parameter takes the spring `extraPhysics` gives it. The
  tie takes no lag.
- A custom layer must arrive canvas-sized. The composer places only its fixed
  role list, so a newly drawn part has to be put on the canvas by the caller.
- A gap that is a split between two runs each 0.1 of the crop's width that are
  not legs, such as an arm hanging beside the torso on the body layer and cut
  by the canvas's last row, is still read as the split between the legs. On
  the other side, knees that touch for more than 0.05 of the crop's height
  are no split: the hips fall to the split under them, or to rule 2 or 3.
