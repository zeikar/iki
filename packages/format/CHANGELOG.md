# @ikijs/format

## 0.21.0

### Minor Changes

- 30b6cdd: On a nod or a bounce the back hair of an auto-rigged model spreads and closes as hanging hair does, its tips after its middle, where every row used to move at once. It swings on two springs there, as it already did on a turn: `hairBackLift` is slower and heavier than it was, and the new `hairBackLiftWave` drives the new standard parameter `ParamHairBackLiftWave` (`StandardParameter.HairBackLiftWave`), a physics output a host does not set. In idle it stirs a little more than it did; a turn and a tilt swing it as before.

  Custom parts that hang with the back hair (tails) want a bake on the new parameter too, beside `ParamHairBackLift`, or on a nod they swing as one piece. `hairBackLiftWave` is now a spring id of the rig's own, so `extraPhysics` refuses it.

## 0.20.0

### Minor Changes

- 736510e: A model can name the format features it cannot be drawn right without, in `requires` (`string[]`), and a reader that does not know one refuses the model with an `IkiFormatError` that says to update. Until now a reader dropped every field it did not know, so a newer model lost a bend or a mask in an older app with no sign of why. No feature has a name yet: existing models do not change and open as they did. Releases before this one ignore the list.

## 0.19.0

### Minor Changes

- 394c9e4: A model can say more about where it comes from. `generator.models` (`{ picture?, layers?, agent? }`) names the AI models that drew the picture, split it into layers and did the rigging; `meta` (`{ author?, license?, source?, created? }`) is what its owner wants said to whoever gets the file. Both are optional and change nothing that is drawn. `auto_rig_from_layers` takes them as `models` and `meta`, and the character's name as `name` (until now every model was called `auto-rigged`); `describe_iki` shows them. The format version stays 1, and an older release reads such a model but drops the new fields on a save. A model that already had a `meta` or a `generator.models` of another shape, which were dropped until now, is refused: `meta.source` must be an http(s) address without credentials and `meta.created` a date, `YYYY-MM-DD`.

  In code: `@ikijs/format` exports `parseIkiMeta`, `IkiMeta` and `IkiGeneratorModels`, and `autoRigFromLayers` takes `name` and `meta`.

## 0.18.0

### Minor Changes

- ffa7c39: A mouth with shapes of its own. The auto-rig's lip set used to be blended in a straight line from its shut line to its open drawing, so half way it was a flat triangle with pointed corners and white teeth under the lip. Now each of seven openings has its own width, height and curve, the teeth come out from under the line as the mouth opens, the tongue lies on its floor, the outline keeps its thickness, and the chin goes down with the jaw. It is the default: a model rigged again takes it. Shut at rest the mouth is as it was, and wide open it is still the drawing.

  Three new `StandardParameter` ids, each -1 to 1 at rest 0, on a model with a lip set: `MouthWidth` (-1 purses the lips to an "o", 1 pulls them wide), `MouthX` (the mouth to one side of the face) and `MouthCorner` (one corner up). `extraParameters` now refuses them. The default expressions and motions use them: a round mouth for `surprised`, a one-sided smile for `smug`, a mouth pulled aside for `unimpressed`.

  Cleaner lines: `compose_layers_from_parts` and `cut_layers_from_illustration` also write each lip layer's crop at twice the pixels (`detail/<role>.png`), and `auto_rig_from_layers` takes them as `detailLayers`. A model's file is 8 to 25 % larger with the new shapes and these crops (5 to 10 % gzipped).

  What a caller has to look at again: a `patches` op on a lip part at `ParamMouthForm` or `ParamMouthOpenY` was made for the old shapes, and `ParamMouthOpenY` has the stops 0, 0.1, 0.2, 0.3, 0.45, 0.7 and 1 now; a custom part that follows the mouth has to follow the three new parameters too. The default expressions smile and frown a little less than before (`smile` 0.75 of `ParamMouthForm` instead of 1), while `laugh` opens wider (0.95 instead of 0.8) and `squeeze` frowns. A model with a drawn `mouth` instead of a lip set gets these values too; its rig is otherwise as it was. In `@ikijs/editor`, `mouthFold`'s function of a column and a row gives the shut mouth alone and lost its third argument, the opening. `@ikijs/editor` exports `lipsPartAt`, the opening at which the lips part, which `measure_layers` reports on its `lips:` line.

## 0.17.0

### Minor Changes

- aaad025: Hair that swings as hanging strands. The auto-rig's back hair used to move on one spring and one shape, so every row of it moved at the same instant and by a sixth to an eighth of what it does now, and a nod moved no hair at all. Now the back hair swings on a strand's first two shapes, its tips behind its middle, as slowly as it is drawn long; a nod sends its tips apart and up, bounces the bangs over the forehead and the side locks; and the side locks curl behind a turn. It is the default: a model rigged again takes it, and `rigPlan.hair.sway` scales all of it.

  Six new `StandardParameter` ids, all physics outputs a host leaves alone: `HairBackWave`, `HairBackLift`, `HairFrontLift`, `HairFrontLiftB`, `HairSideWave` and `HairSideLift`. The springs' ids (`hairBackWave` and so on) are now refused in `extraPhysics`, and the parameters' in `extraParameters`.

  A custom part baked on the hair has to be measured again: the back hair no longer moves on `ParamHairBackSway` above 0.35 of a head unit over the eyes, so a twin tail or a cat ear baked on its old travel there comes off its tie by a few pixels (the gate's `TIE` line says so), and hair cut to lie on the clothes also needs `ParamHairBackWave` and `ParamHairBackLift`. The import skill's `custom-parts.md` has the new recipe.

## 0.16.1

### Patch Changes

- 096ce80: A raised forearm (`forearm_pose_L` / `forearm_pose_R`) no longer fades in over the hanging one. `ParamArmPoseL` / `ParamArmPoseR` now swing the arm up: the hanging forearm shortens to the elbow over the first half and the drawn one grows from it over the second, so the arm is seen going up instead of two hands at half strength. The forearm parts carry 1D `warps` on the switch in place of the `opacity` bindings, and the pose forearm has a mesh. `RAISED_BY` names those parts for a fold check, as `SHUT_BY` does the lids. The `Wave` motion is keyed anew on it: 2.9 s, the arm up, three rocks that die down, the arm down. Rig a model again to get both.

## 0.16.0

### Minor Changes

- 3267ed5: A part can carry more than one two-parameter warp: `IkiPart.warps2d`, an optional list summed with `warps` and `warp2d` (`partWarps2d(part)` lists them all). A model that uses it is accepted by an older release, which drops the key and draws the part without that bend; `IKI_FORMAT_VERSION` stays 1. New standard parameters `EyeFormLeft` / `EyeFormRight` (`ParamEyeLForm` / `ParamEyeRForm`, −1..1): the upper lid's slant, −1 a glare, +1 a sad eye. The engine's renderer, `landParts`, `checkFolds` / `foldPoses` and `checkPhysics` read the new list.

## 0.15.0

### Minor Changes

- 75afeb1: A model declares loops, and a host switches between them.

  `@ikijs/format`: new optional `loops` map, shaped like `motions` (group name to clips). One loop is active at a time and `Idle` (`DEFAULT_LOOP`) is the one a model starts on. A loop takes over only the head and gaze parameters it animates; to still one, key it at a constant. A loop's first clip's `fadeIn` and `fadeOut` time a switch and, absent, are `DEFAULT_FADE_SECONDS` without the half-clip cap; they are not bounded by the clip's `duration`.

  Breaking, with no `IKI_FORMAT_VERSION` bump before 1.0: a model with `motions["Idle"]`, which earlier releases accepted and looped, is now refused. Declare it under `loops["Idle"]` instead. Every clip of a loop must animate the same parameters, so a multi-clip `Idle` whose clips keyed different parameters is refused even under `loops`; the fix is a one-key constant curve in the clips that lacked the parameter. `IDLE_MOTION_GROUP` is replaced by `DEFAULT_LOOP`.

  `@ikijs/engine`: new `IkiMotion.setLoop(group)`, which returns whether the loop exists, and `IkiMotion.activeLoop()`. A switch fades from the pose on screen, timed by the entering loop's first clip. `"Idle"` always exists: the model's `loops.Idle` when declared, else the procedural idle.

  Behavior change for a declared `Idle`: it used to still all five head and gaze parameters (`AngleX/Y/Z`, `EyeballX/Y`), whether it keyed them or not. Now the procedural drift and gaze continue on the ones it does not animate, and the head follows a gaze target on the axes it leaves. A model that wants one still keys it at a constant. `drivenParameterIds` always lists the head and gaze parameters.

  `@ikijs/mcp`: a model with `loops` validates and renders.

## 0.14.0

### Minor Changes

- 77caf7a: A part's mesh can be warped by two parameters at once. `IkiPart.warp2d` is the deformer's two-parameter keyform grid (`IkiGrid2DWarp`) with one offset pair per mesh vertex in each keyform, in the order of `mesh.vertices`. It requires a `mesh` and is summed with the part's `warps`, even on the same parameter; the deformer's either-or rule does not apply to a part. A part without it gains no key. `IKI_FORMAT_VERSION` is unchanged: a release before this one reads such a model, drops the key without refusing the model, and draws the part without the bend. A number array or `keyforms2d` with a missing entry (a sparse array) is now rejected with a path-qualified error instead of reaching the engine.

## 0.13.0

### Minor Changes

- 0c9a398: A laughing eye. Two standard parameters, `StandardParameter.EyeSmileLeft` (`ParamEyeLSmile`) and `EyeSmileRight` (`ParamEyeRSmile`), 0 to 1, say what shape an eye shuts into: the downward curve of a resting shut eye at 0, the upward arch of a laughing one at 1. An open eye is the same at either.

  The auto-rig declares each with its upper lash and draws it with a third part of the lash's layer, `lash_smile_L` / `lash_smile_R` (`partIdsOfRole("lash_L")` yields three ids): the lash as drawn, on the lash's own crop, laid whole on an arch. Like the closed lash it shows at (1 - open)^6, so only as the eye shuts; the smile parameter says which of the two shows, and a shut eye between 0 and 1 shows both in part. The drawn lash carries no opacity binding. The default `laugh` expression, which shuts the eyes, sets both smile parameters to 1 and so shuts into the arch.

  What it does not do: as an eye closes with the smile at 1, the white and the drawn lash still close on the resting line and the arch fades in over them, so from about a quarter open down to shut the arch shows over them, faint at first. An open eye has no happy shape.

  `@ikijs/mcp`: `list_standard_parameters` returns 32 entries, and `FOLDS expected:` names the drawn upper lash among the parts shut on purpose.

## 0.12.0

### Minor Changes

- 5bb4430: A model can say what generated it. `IkiModel.generator` is an optional `{ tool, rigger?, plugin? }`, each a label such as `@ikijs/mcp@0.39.0` (not blank, at most 128 characters, no control character); `parseIkiModel` validates it and keeps it, so it survives a load and a save, and nothing reads it to draw. It is written once: a later edit in another tool keeps it as it is. `parseIkiGenerator` validates one on its own. The format version stays 1: a model without the field loads as before, and an older `@ikijs/format` loads a model that carries it and drops the field.

  `@ikijs/editor` exports `EDITOR_VERSION`, its own version, for a host to record as the rigger.

  `@ikijs/mcp`'s `auto_rig_from_layers` tool writes `generator` into every model: itself as `tool`, the installed `@ikijs/editor` as `rigger`, and as `plugin` the label in the server's `IKI_PLUGIN` environment variable when a plugin sets it (a value that is no label refuses the rig as `INVALID`). It is not a tool input. `describe_iki` returns it in the summary. The library function `autoRigFromLayers` writes one only when passed `generator` (`toolGenerator()` builds the tool's), so the same layers still give the same bytes across releases.

## 0.11.1

### Patch Changes

- 42f4817: Docs only: the package READMEs and npm descriptions carry Iki's new tagline, "the open Live2D alternative that rigs itself", and `@ikijs/mcp`'s description and keywords name the one-picture cut. No code change.

## 0.11.0

### Minor Changes

- 36ce8a1: Add `IkiPart.occlusion`: a part can be hidden where named parts cover it, by an amount keyed linearly on a parameter (`{ by, parameter, stops }`, the types `IkiOcclusion` and `IkiOcclusionStop`). The validator refuses an occluder that is the part itself, repeated, undeclared, without a mesh, clipped or itself occluded, a part that is both clipped and occluded, an occlusion on a part that is a clip mask, and a key that is a physics output. The format version stays 1. An engine before 0.11.0 or a validator before 0.11.0 drops the field without a word and draws the part unhidden.

## 0.10.0

### Minor Changes

- 3eac58d: Add the standard id `ParamHairBackSway` (`StandardParameter.HairBackSway`), the back hair's physics output; `HairSwayX` / `HairSwayZ` are now documented as the front hair's.

## 0.9.0

### Minor Changes

- bb44a3e: A physics rig may take several inputs, each following or lagging. `IkiPhysics` carries `input` or `inputs` (a non-empty list), exactly one of the two, each entry an `IkiPhysicsInput` `{ parameter, weight, mode? }`; every input's signed-normalized value × `weight` sums into the spring's one target. `mode` is `"follow"` (also when absent, today's behavior: the output carries the spring's position, so a held value holds it displaced) or `"lag"` (the output carries `scale·(x − target)` for that input's share, so it swings while the value moves and a held value returns it to rest). `physicsInputs(rig)` returns a rig's inputs whichever form it declares.

  Both are opt-in: a rig without them parses to the same object as before. The new rules throw a path-qualified `IkiFormatError`: both forms or neither at `physics[i]`, an empty list at `physics[i].inputs`, an undeclared parameter, a non-numeric weight, a mode other than the two or a parameter repeated within the list at `physics[i].inputs[j]` (a bad mode on the single form at `physics[i].input.mode`), and an entry equal to the output as `physics[i]: inputs[j].parameter and output.parameter must differ`; no rig's output may equal any input of any rig. Earlier versions silently dropped `inputs` beside `input` and any `input.mode`, so **a rig carrying both forms, or an `input.mode` other than `"follow"` or `"lag"`, used to load and now fails to load**. `IKI_FORMAT_VERSION` is unchanged (v1 is unstable before 1.0), but **a rig with only `inputs` is rejected by an earlier `@ikijs/format`, and an earlier one drops `mode`**, so a host on an older format plays a lag input as follow.

  `StandardParameter.AmbientSway` (`ParamAmbientSway`, −1..1) is a slow zero-mean drift the idle writes for physics rigs to follow, such as the auto-rig's hair in idle; not a wind, so no bias. Like blink and breath it stays procedural under a declared `Idle` group: an `Idle` curve on it throws `motions["Idle"][i].curves[j].parameter "ParamAmbientSway" stays procedural: an Idle clip may not animate blink, breath or the ambient sway`, the message that blink and breath already threw, now naming it too. **A model whose `Idle` clip animates a parameter it declares as `ParamAmbientSway` used to load and now fails to load.**

## 0.8.1

### Patch Changes

- 9edc525: The READMEs name the plugin as a Claude Code / Codex plugin, `@ikijs/mcp`'s README shows how to register the server in Codex, and its npm keywords add `codex`. No code changes.

## 0.8.0

### Minor Changes

- e4a3dac: The full body's finishing pass 3: a second, drawn forearm swaps in at the
  elbow, rocks, and gives the character a Wave.
  - `@ikijs/format`: four `StandardParameter` ids. `ParamArmPoseL/R` (0..1) swap
    the hanging forearm for the drawn pose forearm, with a crossfade between;
    `ParamArmPoseAngleL/R` (−15..15 degrees) rock the pose forearm about the
    elbow, positive tipping the raised hand outward, mirrored per side.
  - `@ikijs/editor`: the roles `forearm_pose_L` / `forearm_pose_R`, one meshless
    part each, drawn above the face and hair on `armPoseDeformer_X` hung from
    the arm's shoulder deformer at its elbow; a complementary opacity swap
    against the arm's forearm band and elbow cap; `forearmPoseGeometry` /
    `ForearmPoseGeometry` exported; the layer measurer leaves a
    rest-hidden layer out of the head's union; `defaultMotions` with a `Wave`
    (right hand, 2.2 s), attached only where its three parameters are declared.
  - `@ikijs/mcp`: `forearm_pose.png` composed onto each arm's elbow (scaled from
    the elbow run, `mirrorParts`, `preview-pose.png` / `previewPose`), the pose
    checks in `measure_layers`, the tool descriptions and the four parameter
    entries.

  **Four new `StandardParameter` ids are a pre-1.0 contract addition.** Only a
  model with a pose forearm declares them; every other model is byte-identical.
  `IKI_FORMAT_VERSION` is unchanged.

## 0.7.0

### Minor Changes

- 81c6e64: The full body's finishing pass: the elbow cap becomes its own part, and the
  elbow bends the other way.
  - `@ikijs/editor`: the elbow cap is its own part `elbow_L` / `elbow_R`, drawn
    behind the upper arm with an outlined rim along the arm's own contour (a
    model with arms gains two parts). The arm and elbow ranges shrink around the
    drawn pose: `ParamArmL/R` −8..32 (was −30..150), `ParamElbowL/R` −10..90
    (was −30..150).
  - `@ikijs/format`: the `StandardParameter` docs for the elbow follow the new
    direction.
  - `@ikijs/mcp`: its standard-parameter descriptions follow.

  **`ParamElbowL/R` + now bends the forearm toward the body, where it bent
  outward.** The ids are unchanged, so a host driving the elbow flips its sign.
  Only models rigged with arms are affected; re-rig to get the new parts, the
  sign and the ranges. `IKI_FORMAT_VERSION` is unchanged.

## 0.6.0

### Minor Changes

- 1f7b83f: The auto-rig learns a full body: a body warp that follows the head a
  little, and arms with an elbow.
  - `@ikijs/format`: seven standard parameter ids — `ParamBodyAngleX/Y/Z`
    (±10, Live2D's convention: + turns the body to screen right / moves it up /
    tilts it clockwise) and `ParamArmL/R` and `ParamElbowL/R` (degrees; + raises
    the arm outward and bends the forearm the same way, mirrored per side).
  - `@ikijs/editor`: every layer set with a `body` now rigs one root
    `bodyWarp` in place of `bodyDeformer`. It breathes, turns on
    `ParamBodyAngleX/Y/Z`, follows the head's turn and tilt a little, and keeps
    everything below the hips planted; the head hangs from it, with its own
    breath and roll reduced so the head moves as before. New `arm_L` / `arm_R`
    roles each become an upper arm and a forearm (`forearm_L/R`) on shoulder and
    elbow rotations, and need a `body`. `partIdsOfRole` names the parts a role
    layer becomes; `LayerGeometryError` reports art the rig cannot build on (a
    body whose hips leave no row line under its pivots, or too little room for
    its motion; an arm too short for its width). The layer measurer records `rowRuns` for the body and the arms.
  - `@ikijs/mcp`: `auto_rig_from_layers` rigs arm PNGs, texturing both arm
    parts from one crop; an arm without a body, or art the rig cannot build
    on, comes back as `{ ok: false }`. `list_standard_parameters` returns 24
    ids.

  **Busts change on their next re-rig:** the torso now follows the head a
  little. Rigged models with a body use a matrix deformer under a warp and
  several 1D grid warps on one deformer, so a host needs `@ikijs/format` ≥ 0.5.0
  and `@ikijs/engine` ≥ 0.5.0 to load them. `IKI_FORMAT_VERSION` is unchanged
  (v1 is unstable before 1.0).

## 0.5.0

### Minor Changes

- d870f84: A warp deformer may carry several 1D grid warps, summed.
  - `@ikijs/format`: `warps` on a warp deformer may now hold several entries,
    one per parameter; each is clamped and interpolated on its own parameter
    and their offsets are added to the rest grid (`@ikijs/engine` already
    summed them, so the runtime is unchanged). A repeated parameter, or
    `warps` together with `warp2d`, is rejected with a path-qualified
    `IkiFormatError`. `IKI_FORMAT_VERSION` is unchanged (v1 is unstable before
    1.0), but **a model that uses this is rejected by an earlier
    `@ikijs/format`**, so a host on an older format cannot load it.
  - `@ikijs/editor`: `CaptureGridKeyform` refuses a warp deformer that carries
    several grid warps, before the model or the undo stack changes.

## 0.4.0

### Minor Changes

- 7a81d9a: A matrix deformer may hang from a warp deformer and rides it rigidly.
  - `@ikijs/format`: a matrix deformer may name a warp deformer as its
    `parent`. Its rest `pivot` must lie inside the warp's rest grid, or
    `parseIkiModel` throws a path-qualified `IkiFormatError`. A warp under a
    warp is still rejected, and a physics-chain segment output that drives a
    warp ancestor's parameter is rejected as feedback. `IKI_FORMAT_VERSION` is
    unchanged (v1 is unstable before 1.0), but **a model that uses this is
    rejected by an earlier `@ikijs/format`** ("matrix deformers cannot be
    children of a warp deformer"), so a host on an older engine or format
    cannot load it.
  - `@ikijs/engine`: matrix and warp deformers resolve in one topological
    pass. A matrix child follows its warp parent rigidly: its pivot is mapped
    through the deformed grid and it takes the warp's local rotation, with no
    scale or shear. Existing models resolve as before. A `HairChainMotion`
    anchored under a warp now follows the warp's rotation.
  - `@ikijs/editor`: `validateDeformerReparent` and `SetDeformerParent` accept
    a matrix target under a warp parent when its pivot lies inside the warp's
    rest grid; a pivot outside it, or a warp child, is refused before the model
    or the undo stack changes.

## 0.3.0

### Minor Changes

- 5ebfc15: An auto-rigged model fades its blush on `ParamCheek` and declares default
  expressions and head motions.
  - `@ikijs/format`: adds `StandardParameter.Cheek` (`ParamCheek`), the cheek
    blush's strength, 0 .. 1, raised by an expression.
  - `@ikijs/editor`: `generateIkiFromLayerSet` declares `ParamCheek` (0 .. 1,
    default 0) when a `blush_L` or `blush_R` layer is present and binds each
    blush part's opacity to it, from 0.4 at rest to 1, as drawn. **A rigged
    blush now rests at 0.4 opacity**, so an existing character with a blush
    looks fainter at rest once re-rigged; Cheek 1 shows it as before. Every
    rigged model now also carries `expressions` and `motions`: the one-clip
    head motion groups `Nod`, `Shake` and `Tilt`, and up to six described
    expressions (`smile`, `laugh`, `angry`, `sad`, `surprised`, `shy`). An
    expression whose look rests on a missing part is left out (`shy` needs a
    blush, `angry` and `sad` need brows), and a kept one keeps only its terms
    on parameters the model declares. The values were picked by eye on our own
    characters (`AUTO-RIG.md`).
  - `@ikijs/mcp`: `list_standard_parameters` lists `ParamCheek` (17 entries).
    `describe_iki` summarises a model's expressions (`{ id, description }`) and
    motion clips (each group's clip descriptions, by index); `IkiSummary` gains
    the required fields `expressions` and `motions`, empty when a model
    declares none. `auto_rig_from_layers` writes the Cheek binding and the
    default expressions and motions above.

- 0ed051c: A model can declare expressions and motion clips, and the engine plays them.
  - `@ikijs/format`: adds the optional `expressions` (parameter values blended
    `add`, `multiply` or `overwrite`, with fades) and `motions` (keyframe clips,
    grouped by name, whose curves are `smooth` monotone cubics by default or
    `linear`) fields on `IkiModel`, each entry with a required description,
    `IDLE_MOTION_GROUP` (`"Idle"`), and `DEFAULT_FADE_SECONDS`, the length of a
    fade left out (on a clip, at most half its duration; `0` is instant). A
    clip's `fadeIn` and `fadeOut` may not exceed its duration, and an `Idle`
    clip may not animate blink or breath. The change is additive, but earlier
    versions silently dropped these keys, so a model carrying malformed ones now
    fails to load (v1 is unstable before 1.0).
  - `@ikijs/engine`: `IkiMotion` gains `playExpression(id)`, `stopExpression()`
    and `playMotion(group, index)`. Replacing an expression or a running
    one-shot fades in from the current pose. Fades ease in and out along a
    smoothstep. Each frame runs idle, then clips, then expressions, then
    physics and chains; the host writes its own signals (lip-sync) after
    `update()` and wins. A declared `Idle` group replaces the procedural head
    sway and gaze, while blink and breath stay. Models without these fields
    behave as before.

## 0.2.1

### Patch Changes

- 1d2834e: The npm descriptions, keywords and READMEs now lead with what Iki is: the open Live2D alternative that AI can build — free and MIT-licensed, with an open `.iki` format and a Claude Code plugin that draws and rigs characters. No code changes.

## 0.2.0

### Minor Changes

- 64617a7: Head tilt reaches the idle motion and the hair.
  - `@ikijs/engine`: `IdleMotion` now sways `ParamAngleZ` too — the smallest and
    slowest of the three head axes (±1.1° over 11.3 s), so an idle character
    tilts as gently as it breathes. Models without the parameter ignore the
    writes, as with AngleX/Y.
  - `@ikijs/format`: adds `StandardParameter.HairSwayZ` (`ParamHairSwayZ`), a
    physics output for hair swinging behind a head tilt, alongside `HairSwayX`.
  - `@ikijs/editor`: when a `hair_front` layer is present the auto-rigger now
    emits a second spring rig, `hairTilt`, that lags `AngleZ` onto `HairSwayZ`
    and declares the parameter. Two rigs because a rig has exactly one input
    and one output. Hair sway is no longer a `rotate`/`translateX` binding on
    the front hair — parts have no pivot, so that turned the bangs about their
    centre and lifted the roots off the hairline. Both hair layers now carry
    root-pinned sway warps (`bakeHairSwayWarp`, exported) on `HairSwayX` and
    `HairSwayZ`: the top row stays put and the ends swing 9% of the part's
    height at full sway, so the long back hair swings further than the bangs.
    `hair_back` is a mesh part for this; it still hangs from `headDeformer`
    (no face-warp cylinder) and bends on the turn through its own part warp.
  - `@ikijs/mcp`: `list_standard_parameters` lists the new parameter and spells
    out AngleZ's sign convention.

### Patch Changes

- d09ec76: Add `keywords` and widen the npm descriptions.

  All four packages shipped with no `keywords` at all — the field npm search ranks
  on — so none of them was reachable by the words people actually type. The root
  manifest had a good keyword list but it is `private: true` and never reaches the
  registry.

  The descriptions leaned on `.iki`, a name nobody is searching for yet, so each
  now also says what the thing is in terms that are searched: 2D puppet models,
  Live2D-style rigs, VTuber avatar animation, MCP for AI agents.

  Metadata only — no code, no API and no `.iki` contract change.

## 0.1.0

### Minor Changes

- 11a5b64: Add atlas + UV-rect textures: optional `textures` on the model and `texture` { index, uv } on parts (back-compat, no IKI_FORMAT_VERSION bump); the engine's `load()` is now async, samples atlas sub-rects with `color` as a tint multiplier, and resolves to an `IkiLoadResult` reporting any textures that failed to load (failed parts are skipped; the rest still render).
- de09cbd: Auto-rig now generates hair-sway secondary motion. `@ikijs/format` adds a `StandardParameter.HairSwayX` id (a physics-OUTPUT sway driver). `@ikijs/editor`'s `generateIkiFromLayerSet` now emits, when a `hair_front` layer is present, a `HairSwayX` parameter, a rotate + translateX sway binding on the front-hair part, and one `IkiPhysics` rig that lags `ParamAngleX` onto `HairSwayX` — so every auto-rigged / MCP-generated / skill-built character with front hair sways on head turn out of the box (no manual rigging). `@ikijs/mcp`'s `list_standard_parameters` now advertises `HairSwayX` (annotated as physics-output). No-hair models are unchanged (no extra param, no physics). Additive — no `IKI_FORMAT_VERSION` bump.
- da7ad77: Add per-side brow expression: BrowLeftY/RightY (raise/lower) and BrowLeftAngle/RightAngle (tilt) standard parameters in @ikijs/format, emitted as translateY + rotate bindings and declared parameters by the @ikijs/editor auto-rig, and surfaced by the @ikijs/mcp `list_standard_parameters` tool.
- 2eae3fc: Reject a `canvas.width`/`canvas.height` of zero or below. Only finiteness was checked, so meaningless extents validated cleanly and then produced silently wrong output rather than an error: one zero dimension renders the model at the wrong scale (the fit `Math.min` absorbs the infinity), both zero renders nothing, and negative extents mirror the whole character.

  **Schema tightening.** This rejects models an earlier build accepted. `IKI_FORMAT_VERSION` stays at 1: before 1.0 the v1 schema may still tighten without a bump, and such changes are called out here instead.

- fddc7af: Add clip masks to the `.iki` schema: `IkiPart.clip = { masks: string[] }`. A part is rendered only inside the (union of the) alpha coverage of the referenced mask parts — e.g. an iris clipped to the eye sclera so it never spills past the eye at extreme gaze. The validator enforces reference integrity (each mask id exists, no self-clip, no duplicate refs, mask must carry a `mesh`, masks are flat with no nesting) and now also rejects duplicate part ids so clip references resolve unambiguously. Additive, non-breaking — no `IKI_FORMAT_VERSION` bump (v1 is still pre-release).
- 7def749: Rotation deformer + pivot + parent hierarchy (#4a): @ikijs/format adds matrix-only IkiDeformer types (deformers field on model, deformer binding on parts) with validated acyclic hierarchy; @ikijs/engine composes deformer world matrices into the per-part transform chain about a pivot. Additive and optional — existing color/texture-quad models stay valid. Warp mesh, keyform, and per-vertex UV deformation deferred to #4b.
- 0a910df: Editor physics-rig authoring. `@ikijs/format` now rejects duplicate physics rig ids in `parseIkiModel` (consistent with the existing parameter- and part-id uniqueness checks) so id-keyed tooling can rely on unique rig ids — an additive validation tightening, no `IKI_FORMAT_VERSION` bump. `@ikijs/editor` adds a `findPhysicsRig` accessor and three invertible commands — `AddPhysicsRig`, `DeletePhysicsRig`, `SetPhysicsRig` — for CRUD + tuning of `model.physics` spring-mass-damper rigs (deep-cloning the nested `input`/`output`, validating each edit through `parseIkiModel`, forbidding rename, and keeping the `physics` key absent when empty). These back a new model-level "Physics Rigs" panel in the editor app.
- d25f9bb: Multi-segment hair-chain secondary motion + gravity. `@ikijs/format` adds an optional `model.physicsChains` (`IkiPhysicsChain[]`): each chain anchors to a matrix deformer and carries `gravity { angle, strength }` plus ordered `segments[]`, where every segment emits a per-segment rotation output param (θ as displacement-from-rest, in degrees) — validated with path-qualified `IkiFormatError` and cross-checked against the flat `physics[]` rigs (shared id/output uniqueness + output-as-input feedback, plus an implicit anchor-deformer feedback check). `@ikijs/engine` adds a new host-agnostic `HairChainMotion` peer driver (sibling of `PhysicsMotion`; `player.ts` untouched): an angular pendulum chain where each segment is a spring toward rest plus a world-down gravity torque, integrated with the same fixed 1/60 s semi-implicit-Euler discipline + finiteness guards, so a strand bends at its joints and hangs toward world-vertical regardless of head turn. The driver self-computes its anchor's world rotation via `resolveDeformerWorlds`, so hosts only call `update(now)`. Additive — no `IKI_FORMAT_VERSION` bump. A chain follows its anchor's matrix transform only (it does not ride a warp's foreshorten — gravity hair hangs in world space).
- 3441699: Add spring-mass-damper secondary motion. `@ikijs/format` gains an optional, additive `IkiPhysics` rig schema on `IkiModel.physics` — a 1D spring (`input`/`output` parameter refs + `mass`/`stiffness`/`damping`) validated with path-qualified `IkiFormatError` (declared input/output ids, `input !== output`, no duplicate output, no output-as-input feedback, `mass > 0`/`stiffness > 0`/`damping >= 0`). `@ikijs/engine` gains a new `PhysicsMotion` host-agnostic driver — the physics peer of `IdleMotion`: it reads an input parameter, signed-normalizes it around its default × `weight`, integrates a lagging spring with semi-implicit Euler on a fixed 1/60s sub-step accumulator (clamped dt + catch-up cap), and writes `outputDefault + position × scale` onto the output parameter so it lags and overshoots (hair/accessory sway). Spring constants are seconds-based. This is an additive `.iki` change with NO `IKI_FORMAT_VERSION` bump (pre-release v1); playground/example changes are not part of this changeset.
- 279928d: Pin down which side `Left`/`Right` name in `StandardParameter`. They are the CHARACTER's own side, not the viewer's — matching Live2D, whose ids these deliberately echo — so the character's left eye/brow is the part at POSITIVE x (screen right). The frame was never stated, and the two producers in this repo had already diverged: auto-rig treats `*_L` role layers as the character's left, while both hand-authored sample models bound `EyeOpenLeft` to their screen-left eye. A host winking one eye therefore closed the opposite eye depending on where the model came from.
- f9f5dfa: Warp deformer / group warp (#4c): @ikijs/format adds an `IkiDeformer` discriminated union (`IkiMatrixDeformer` | `IkiWarpDeformer`) with `IkiWarpGrid`/`IkiGridKeyform`/`IkiGridWarp`; a part referencing a `kind:"warp"` deformer must carry a `mesh` (path-qualified validation). @ikijs/engine resolves each warp deformer's deformed control grid per frame (parent matrix affine + single-parameter grid keyforms), binds child mesh vertices to the rest grid, and renders them by bilinear-sampling the deformed grid into the dynamic VBO, bypassing the affine deformer chain. Additive — `kind` omitted means `"matrix"`, so existing #4a/#4b/texture-quad models stay valid (no version bump, pre-release). Bezier/bicubic patches, multi-parameter grid blends, nested warp deformers, and matrix-under-warp are deferred.
- e2f4a89: Warp mesh + per-vertex UV + single-parameter keyform interpolation (#4b): @ikijs/format adds optional `IkiMesh`/`IkiKeyform`/`IkiWarp` types and part `mesh`/`warps` fields (`warps` requires `mesh`) with path-qualified validation; @ikijs/engine renders mesh parts via `drawElements` with per-vertex `a_uv` and applies CPU single-parameter keyform delta interpolation into a dynamic VBO each frame. Additive — existing color/texture-quad and #4a deformer models stay valid and continue through the preserved implicit-quad draw behavior / UV formula (the shared shader gains a mesh branch; the quad branch's output is preserved). 2D parameter grid, multi-parameter warp, and SLERP/non-linear interpolation are deferred.
- 008df01: 2D parameter-grid warp (joint AngleX×AngleY) — second driver via parameter-space bilinear blend (warp2d field).

### Patch Changes

- c5714cf: Ship `LICENSE` inside each package. Every package declared `"license": "MIT"`, but npm only picks up a package-ROOT licence file and does not follow a symlink, so the repo-root `LICENSE` never reached any tarball — the published artifacts named a licence they did not carry. The pre-publish check now gates on it alongside the README.
