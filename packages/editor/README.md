# @ikijs/editor

> Part of [Iki](https://github.com/zeikar/iki), the open Live2D alternative that rigs itself — free and MIT-licensed, with an open `.iki` format and a [Claude Code / Codex plugin](https://github.com/zeikar/iki/tree/main/plugin) that draws and rigs characters.

**Headless** editing core for [`.iki`](https://github.com/zeikar/iki/tree/main/packages/format) models — a document with
undo/redo, invertible edit commands, atlas layout + UV math, and the auto-rigger.

This package ships no UI. It is the model and command layer an editor is built
_on_, not an editor you can mount.

Everything here is pure logic — no DOM, no canvas, no WebGL. It depends only on
[`@ikijs/format`](https://github.com/zeikar/iki/tree/main/packages/format), so the same core backs this repo's
browser editor app (`examples/editor`), the Node MCP server
([`@ikijs/mcp`](https://github.com/zeikar/iki/tree/main/packages/mcp)), and tests.

## Install

```bash
npm install @ikijs/editor @ikijs/format
```

## Usage

```ts
import { EditorDocument, SetPartWidth } from "@ikijs/editor";

const doc = new EditorDocument(model);

doc.execute(new SetPartWidth("mouth", 160));
doc.undo();
doc.redo();

const exported = doc.toIkiModel(); // validated via parseIkiModel, or throws
```

Every command captures its prior value on the first `apply`, so `undo` always
restores the original even after a `redo`. Commands that could produce an
invalid model validate a candidate **before** mutating, so a rejected edit
leaves the document untouched.

## API

| Area               | Exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document           | `EditorDocument`, `EditCommand`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Part edits         | `AddPart`, `DeletePart`, `SetPartColor`, `SetPartWidth`, `SetPartHeight`, `SetPartOrder`, `SetPartTransform`, `SetPartBindings`, `SetPartMesh`, `SetPartDeformer`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Deformer edits     | `AddDeformer`, `DeleteDeformer`, `SetDeformerParent`, `SetDeformerTransform`, `SetDeformerBindings`, `SetDeformerPivot` (+ `X`/`Y`), `CaptureGridKeyform`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Physics edits      | `AddPhysicsRig`, `SetPhysicsRig`, `DeletePhysicsRig`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Referential guards | `validateDeformerReparent`, `validateDeformerDelete`, `validatePartAttach`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Atlas              | `packAtlas`, `uvRectFor`, `ATLAS_PADDING`, `UV_INSET_PX`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Grid keyforms      | `computeGridOffsets`, `interpolateGridOffsets`, `upsertGridKeyform`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Factories          | `createDefaultPart`, `createDefaultMatrixDeformer`, `createDefaultWarpDeformer`, `createGridMesh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Pixels             | `detectAlphaBbox`, `ALPHA_BBOX_THRESHOLD`, `AlphaBbox`, `ALPHA_OPAQUE`, `HEAD_BAND`, `SPECK_CORE_FRACTION`, `denseCoreOf`, `isSpeckCore`, `foregroundSpan`, `headHalfOf`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Auto-rig           | `generateIkiFromLayerSet`, `parseLayerRoles`, `partIdsOfRole`, `createLayerSetMeasurer`, `armGeometry`, `ArmGeometry`, `forearmPoseGeometry`, `ForearmPoseGeometry`, `mouthOpening`, `mouthFold`, `lipsPartAt`, `mouthRestShift`, `mouthRestLanding`, `columnRuns`, `LIP_ROLES`, `LipRole`, `Opening`, `OpeningColumn`, `TurnTargets`, `DEFAULT_TURN_TARGETS`, `TurnSolveReport`, `HairSideRoom`, `RigPlan`, `RigPlanError`, `resolveRigPlanValues`, `RIG_PLAN_FIELDS`, `RigPlanReport`, `RigPatch`, `PatchReport`, `PatchError`, `RigBakes`, `BakeTarget`, `BakeReport`, `BakeError`, `ExtraParameter`, `ExtraParameterError`, `ExtraPhysicsError`, `ClosedMouth`, `ClosedMouthReport`, `ClosedMouthError`, `rigidResidual`, `SHUT_BY`, `LayerGeometryError`, `EDITOR_VERSION` |
| Bindings           | `captureBindingEndpoint`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## Auto-rig

`generateIkiFromLayerSet` turns role-named layers (`face`, `eye_L`, `eye_R`,
and `mouth` — or the lip set `mouth_inner`, `lip_lower`, `lip_upper`, which folds shut like an eyelid instead of crossfading, opens through shapes of its own, purses, pulls wide, slides aside and lifts a corner, with optional `mouth_tongue` / `mouth_teeth` clipped to `mouth_inner` (only with the lip set) — plus optional `iris_*`, `brow_*`, `lash_*`, `lash_lower_*`, `crease_*` (the eyelid's fold line, apart from the skin), `hair_front`, `hair_side_*` (with `hair_front`), `hair_back`,
`body`, `arm_*`, …) into a rigged model that blinks, gazes, opens its mouth, turns its head over
a body warp that breathes, follows the head a little and turns on
`ParamBodyAngleX/Y/Z`, and emotes with its brows — including a
hair-sway physics rig when a `hair_front` layer is present. With a `blush_*`
layer it declares `ParamCheek`, which fades the blush from faint at rest to
as drawn. Every rigged model also declares the motions Nod, Shake, Tilt,
Flinch, Bounce, Droop, Wink, Giggle, Bow and TurnAway (the body and the arms
move too, where there are any), the loops Listening, Thinking and Swaying
(switched with the engine's `IkiMotion.setLoop`) and up to eleven default
expressions (smile, laugh, wink, angry, sad, surprised, shy, nervous, relieved,
smug, unimpressed; shy needs a blush or the gaze), plus `squeeze` with a drawn eye set, each with a description a host picks by (`AUTO-RIG.md`).

The rig turns the head by parallax, not a reshaped face, with values of our
own picked by eye (`auto-rig/profile.ts`, `AUTO-RIG.md`). The face plate
translates, with the chin easing ahead from the cheek down. The near eye
travels farther than the far one, each brow follows its eye and the mouth
takes the average shift and narrows a little. The nose travels farthest.
The eyes foreshorten about their centres horizontally on turns and
vertically on nods. Their spacing and the mouth's narrowing change with
the square of the turn, sampled every 5° through the front view. The front hair rides the face from its fringe down, its ride over the back hair's turn easing to a quarter of itself at its top row (`hairCrown`, tuned per character by `hair.crown`, or turning above the eyes as the dome its outline draws with `hair.surface`; `turn.angle` replaces all of this turn with a rotation of the measured head projected onto the picture), and turns the head's
outline, where it draws it, only as the back hair turns — though on its cap, with `hair.surface` at 0, the turn never carries its outer
edge further outside the back hair painted behind it than the nod alone does —
and the back hair follows 0.3 of the face's turn. Looking down rolls the
parting along the curve of the head, brings the fringe down with the upper
lashes and lifts the nape (`nod.angle`, under `turn.angle`, replaces the whole
nod with that head's rotation: the hair's outline holds, the face goes down
and up past the ears, and a turned head looking down tips its far side up). The rig reads both layers' painted outlines and
measures where the bangs end between the eyes from `hair_front`'s opaque
rows, falling back to the turn's end row without them.
The neck and the ears the face layer paints are cut off into islands of the plate's own mesh,
drawn behind the head — the neck stays (only the chin's shade slides across
it), the ears lag the face, the far one held while the head slides partly over it (about half of an ear of the default size). Looking up lifts the chin halfway between the forehead’s and mouth’s rise, softens the jaw and lowers the ears relative to the eyes.
On diagonal turns the eyes and brows tilt together. AngleZ rolls the head
14° about the chin; long hair hangs from the rolled head, its ends staying where
they lie on the back and the shoulders, and hangs under the body's lean too.
A `body` rides a body warp that breathes, follows the head's turn and tilt a
little and turns on `ParamBodyAngleX/Y/Z`, its legs planted (its feet alone
under `rigPlan.legs.sway`), and the head hangs from it. A neck painted on the torso bends toward the jaw above
the head and arm pivots. `arm_L` / `arm_R`, each a whole arm drawn hanging with its
shoulder at the top, hang from it too: each becomes an elbow cap, an upper
arm and a forearm cut from the one crop, turning about the shoulder and the
elbow on `ParamArmL/R` and `ParamElbowL/R`. An arm needs a `body`.
`forearm_pose_L` / `forearm_pose_R`, a second forearm drawn raised, take the hanging one's
place as `ParamArmPoseL/R` swings the arm up at the elbow, and rock on
`ParamArmPoseAngleL/R`; a model with them also declares a `Wave` motion.
`forearm_bent_L` / `forearm_bent_R`, the hanging forearm drawn again in its place
with the hand of a bent arm, take over while `ParamElbowL/R` is past 30°. Each
needs its arm.

On a layer set with a `nose`, `options.turnTargets` — the cues a 30° reference
measures (how far the eye pair slides, how much the far eye foreshortens,
whether the silhouette holds) — are **fitted** each by the one knob it reads:
the turn's amount, the eyes' foreshortening, the hair's width, a feature's own
shift. With none given the profile itself renders (`DEFAULT_TURN_TARGETS`
expresses it in the cues' units). `options.rigPlan` tunes a character from the
profile in six groups (`turn`, `nod`, `hair`, `eyes`, `body`, `legs`: the whole turn, the
features' lead, the far ear's follow, the projected nod, the front hair's follow, its outline's and its top's share, the blink, the
hair sway, the projected torso and the hips' sway over the feet), validated against `RIG_PLAN_FIELDS`. `options.patches` adds displacements to a generated rig's keyform
stops (`RigPatch`), replayed on every rig and reported through
`options.onPatchesApplied`. A feature-grid patch still takes −30, 0 or 30
on each axis. Its correction interpolates linearly through the intermediate
turn samples. A refused op throws `PatchError`. `options.customParts` adds parts the
auto-rigger has no role for (`CustomPart`: `id`, `layer`, `anchor`, `tie`,
`after`, and `occlusion`: roles whose parts hide it by an amount keyed on a
parameter), unrigged on `headDeformer` (or, with `deformer: "bodyWarp"`, on the
torso's warp) with a plain mesh and drawn after the `after` role's last part; the rest of the model is as without them but for
the `order` of every part after an inserted one and, under a part worn on the
body that reaches past it with its bakes' pushes added, a wider torso's warp (a set rigged without
`customParts` is byte-identical), and a malformed entry throws
`CustomPartError`. `options.eyeSets` (`EyeSet`: an `expression` of
the model with a plain-identifier id, drawn `eyes` per side and optional
`covers`) puts eyes an image model drew beside the normal ones, shown instead
of them while that expression plays (the parameter and the fade's frames are
in `AUTO-RIG.md`, "Eye sets"); absent or `[]` is byte-identical, a malformed
entry throws `EyeSetError`, and `options.onEyeSetsApplied` reports what each
set added. `options.extraParameters` (`ExtraParameter[]`: `id`, `name`,
`min`, `max`, `default`, all required, at most 16) declares parameters of the
caller's own, appended to the model's list after the rig's, for a host or a
spring of `extraPhysics` to drive; an id a standard parameter, one this call's `eyeSets` declare or the rig already
declares is refused with `ExtraParameterError`, and absent or `[]` is
byte-identical. `options.extraPhysics` (the format's `IkiPhysics[]`, at most 16) drives such a parameter by a 1D spring from parameters the model
declares, appended to `physics` after the rig's own springs; a refused entry
throws `ExtraPhysicsError`, and absent or `[]` is byte-identical (the rules
are in `AUTO-RIG.md`, "Extra physics"). `options.extraExpressions` (`ExtraExpression[]`:
`id`, `description`, `parameters` in the format's terms) merges into the rig's
expression of the same id, a term on a parameter it has replacing that term
and any other appended, or adds a new expression, which needs a
`description`. `options.extraMotions` and `options.extraLoops` (the format's
`Record<string, IkiMotionClip[]>`) replace a group the rig emits whole or add
a new one. A refused entry of any of the three throws `ExtraAnimationError`,
and absent, `[]` or `{}` is byte-identical (the rules are in `AUTO-RIG.md`,
"Extra expressions, motions and loops"). `options.bakes` (`RigBakes`: control lattices per
parameter stop, `meshes` to re-mesh) writes warps on those parts that
land them where the lattice asks, solved in closed form through the
head's frame (on a parameter `extraParameters` declares it moves
`hair_back`, `hair_front`, `hair_side_L`, `hair_side_R` and `body` too, and
`bakes` then needs custom parts or declared parameters, either being enough); a `rigid` custom part refuses a bend over 0.0025 face
widths (`rigidResidual`), a refused input throws `BakeError`, and
`options.onBakesApplied` gets what each part was asked for.
`options.closedMouth` (`ClosedMouth`: a picture's drawn closed mouth line)
shuts a lip set onto that line, its corners held while it talks, reported
through `options.onClosedMouthApplied`; a refused input throws
`ClosedMouthError`.
`options.drawnArms` (`DrawnArms`: a shoulder pixel per side) rigs an arm a
picture drew away from the body as one rigid part turning about that
shoulder, with no elbow; `options.armsBehind` (`("L" | "R")[]`) hides the
upper arm of a hanging arm where the body covers it, for a picture that draws
the jacket over the sleeve. A refused input of either throws `DrawnArmError`.
The turn
is bounded by the art: the far eye stays inside the plate's outline and, given
`options.strandEdges`, the far iris may not slide under the bangs' side strand
any further than it is painted — best effort, never a refusal. The report's
`strandOverlap` gives, per side whose far iris the bangs' run still covers at
some far stop, the covered width: how much of the iris's painted row the run
covers at the stop where that is largest, in px and head half-widths, next to
how much it covers at rest, and whether the bound held. With
side locks the report also carries `hairSide` (`left` / `right`): the far
lock's `cover` of the head's edge and the far eye's and lash's `tail` against
the lock, report-only, a metric omitted where it cannot be read and
`unavailable` for a lock without `rowRuns`.
[`AUTO-RIG.md`](./AUTO-RIG.md) describes the model, the fit and the limits.

An `eyeShift` you passed that runs past the room the art leaves the far eye —
the face plate's edge, or the bangs' strand — is **clamped** and the rig is
built, since that room is a fact about these layers, not about the reference;
so is the profile's own turn where the art has less room than it needs, and
a `silhouetteRatio` that would narrow a plate drawn without hair too far for
its head to cover the far ear's slide (see AUTO-RIG.md). Every other target
you passed that this layer set cannot reach **throws**, naming the field and
the range it could have had: a `farEyeRatio` or `silhouetteRatio`
out of the rig's reach, or a `noseShift` / `mouthShift` outside what that
feature can reach. Pass `options.onTurnSolved` to see what the turn settled on
and which targets were clamped.

`turnTargets.headHalfWidth` is what the shift targets are fractions of, when a
caller has measured the actual head (the face plate stands in otherwise).
Alongside it, `options.headEdges` names, per side, every layer with an opaque
pixel at the eye row and its own rest x there — a companion to a measured
`headHalfWidth`, absent otherwise — so the solver can land each candidate
through its OWN part's deformation (the bangs ride the face, the back hair
stays behind it, a face-plate edge slides) rather than assume the head
is centred on the face plate or that whichever part drew furthest out at rest
is still the furthest out after it turns.

`options.strandEdges` gives, per side, that side's iris and the `hair_front`
run it would slide under on the turn, as real pixel edges on the row holding
the iris's centre (`IrisStrand`: the iris's opaque span, and the run's outer
and face-side ends). One shape covers a strand outward of a clear iris, a run
over the iris centre that clears on the face side, and a fringe spanning the
face, whose `runFace` is `null` because it has no face-side end on that side.
`createLayerSetMeasurer` measures it off the RGBA a host decoded. It is always
validated against the layers, but like `headEdges` it is only read by the turn
solve, so it has no effect on the rig without a `nose`; absent or `{}`, the rig
is exactly the one built without it.

It takes **already-decoded** layer geometry (`LayerInput`), never pixels, which
is what keeps this package free of any image dependency: the editor app decodes
with canvas, `@ikijs/mcp` decodes with `sharp`, and both hand the RGBA they
decoded to `createLayerSetMeasurer` (below) and feed what it measures to the
same pure function — including the optional `rowHalfWidths` (one entry per crop
row, half that row's opaque span in canvas px), measured for the face so the
plate turns on a radius that varies by row; absent, it turns on one constant
radius. It also takes the optional `denseCore`, the tight box of a layer's alpha
≥ 128 pixels in image coords, not grown, measured for the nose: its centre and
width are the nose's turn landmark, so a shaded nose is fitted by its drawing
rather than its soft feather, and its top edge at its centre x is the bridge top
the nose tilts 6° about on the turn, its tip toward the far side; absent, the
crop stands in for both. And it takes the optional `rowRuns` (per crop row, the
row's alpha ≥ 128 runs as a flat list of canvas columns `[start, end, …]`, each
end exclusive), measured for `face`, `hair_front`, `hair_back`, `hair_side_L`
and `hair_side_R` so the turn and the nod can tell where back hair is painted
behind the front hair, where the fringe ends and where a side lock first shows
under the bangs, and so an ear drawn on one side of the face only does not move
the head's axis. Without runs the front hair's outline turns only as the
back hair does, its crown turns as the cap's top row (graded like the rest of
the front hair) and a side lock's root band ends a quarter of the way down
its box. They are measured
for `brow_L` and `brow_R` too: a brow whose every run lies inside the face's is
clipped to the face, so its end does not show past the face's edge on a turn;
a brow drawn past the face's paint, or without runs, is left whole. And for
`lash_L` and `lash_R`: the thickest run of each column is the lash's body, so a
lid crease drawn apart above it in the same layer is not; without runs the
lash's whole box is its body. And for a crease on a layer of its own, `crease_L`
and `crease_R`, counted from half its strongest alpha since it is drawn soft: the
line that comes down along the lash as the eye shuts.

Each upper lash becomes three parts on its one crop: `lash_L`, the lash as
drawn; over it `lash_closed_L`, its body mirrored about its own middle; and
`lash_smile_L`, the lash again. The eye shuts on a line that sags at its middle
along the lower lid; the drawn lash comes down onto that line and thins to
nothing, and the closed lash fades in over the end of the blink (at
(1 − open)^6, so it does not show at rest). A shut eye is then the downward
curve of a drawn one, not a ruled line, with nothing new drawn.

`ParamEyeLSmile` / `ParamEyeRSmile` (0 to 1, declared with the upper lash)
choose the shape the eye shuts into: the smiling lash is the other shut lash,
the lash whole on an arch, the upward curve of a laughing eye, and it shows in
the closed lash's place as the smile goes to 1. An open eye is the same at any
smile, and a shut eye between 0 and 1 shows both lashes in part. The eye
closes onto that shape: its white, its lower lash and both lashes bend toward
the arch with the smile (a part `warp2d` on EyeOpen × EyeSmile), so at smile 1
it bends toward the arch as it closes and lies on it shut. At smile 0 it closes as before,
and an engine without part `warp2d` draws the old closing line under a fading
arch. The default `laugh` expression shuts the eyes at 1.

`ParamEyeLForm` / `ParamEyeRForm` (−1 to 1, declared with the upper lash) slant
the upper lid: −1 brings its inner end down, a glare, and +1 its outer end, a
sad or worried eye. The lash tilts whole, with the arch it was drawn with; the
white follows it and the lower lid stays. A shut eye is the same at any slant.
It is a second two-parameter warp on the part (`warps2d`), which an older engine
ignores, drawing the lid level.

`createLayerSetMeasurer(canvas)` measures all of it — `rowHalfWidths`,
`rowRuns`, `denseCore`, `headHalfWidth`, `headEdges` and `strandEdges` — off
the RGBA a host decoded, one layer at a time: `add` each layer while its pixels
are in memory (it keeps no reference to them), then `finish` for the
`LayerInput`s and the `turnOptions` to pass the generator. A caller's own
`turnTargets` go underneath `turnOptions.turnTargets`: spread the caller's
targets first, then the measured ones.

`*_L` / `*_R` are the **character's** sides — `eye_L` is the character's left
eye, which appears on the viewer's right.

## License

MIT © Zeikar
