# @ikijs/editor

## 0.65.0

### Minor Changes

- 30b6cdd: On a nod or a bounce the back hair of an auto-rigged model spreads and closes as hanging hair does, its tips after its middle, where every row used to move at once. It swings on two springs there, as it already did on a turn: `hairBackLift` is slower and heavier than it was, and the new `hairBackLiftWave` drives the new standard parameter `ParamHairBackLiftWave` (`StandardParameter.HairBackLiftWave`), a physics output a host does not set. In idle it stirs a little more than it did; a turn and a tilt swing it as before.

  Custom parts that hang with the back hair (tails) want a bake on the new parameter too, beside `ParamHairBackLift`, or on a nod they swing as one piece. `hairBackLiftWave` is now a spring id of the rig's own, so `extraPhysics` refuses it.

### Patch Changes

- Updated dependencies [30b6cdd]
  - @ikijs/format@0.21.0

## 0.64.0

### Minor Changes

- bcc1f04: `extraMotions` and `extraLoops` take a curve on a physics output (`ParamHairSwayX`, or a parameter an `extraPhysics` spring drives), which was refused because physics used to overwrite it. The keys take the output from its spring while the clip plays, on a player with `@ikijs/engine` 0.18.0 or later; an older one shows the spring's hair. A term of `extraExpressions` on a physics output is still refused. A `render_poses` sweep still shows the springs alone, whatever the model's `Idle` loop keys.

## 0.63.3

### Patch Changes

- Updated dependencies [736510e]
  - @ikijs/format@0.20.0

## 0.63.2

### Patch Changes

- Updated dependencies [394c9e4]
  - @ikijs/format@0.19.0

## 0.63.1

### Patch Changes

- c18fc7f: The near ear keeps to the cheek all through a turn. Between the front view and a full turn its root fell behind the cheek, by up to 10 px in a face about 400 px wide: an ear on a layer of its own (`ear_L`, `ear_R`) showed a gap to the hair behind it, and one painted on the face pulled a strip of the cheek along. The far ear now goes in under the cheek a little later on the way; a full turn is as it was. Rig a character with ears again to get it, and measure again any bake that pins a custom part to an ear between the front view and a full turn.

## 0.63.0

### Minor Changes

- 8b524ce: The human ears can be layers of their own: `ear_L` and `ear_R`, either or both, drawn right under the face. A rig given one no longer guesses the ears from the face's outline, where another bump on the cheek could pass for one and move the head's axis, which cost paint at the cheek on a turn. The face layer must then be drawn without its ears, each ear's root running in under the cheek. Without these layers a rig is what it was.

  `cut_layers_from_illustration`'s `decomposition` takes an optional `ears` entry: one layer holding the ears the picture shows, split into the two roles, with a `decomposition.ear_<side>.root` check for each. The hair's width and lean checks count the ears as part of the head. Bakes on a declared parameter may move the ears too. Patches and the custom-part gate read in widths of the face layer, which is narrower once the ears are off it, so check both again when you move a rig to ear layers.

  `ear_L` and `ear_R` are now role names, so a custom part may no longer use them as its id. The model format is unchanged.

## 0.62.0

### Minor Changes

- 1a5ec5c: New auto-rigs use a projected head turn and nod by default. The head turns 34° to either side and nods 22° down and 19.36° up. The raised chin keeps the drawing's taper and moves with the eyes on diagonals. When the face layer ends at the jaw, the mesh follows its painted edge and both sides of the stroke turn together. This reduces kinks on the far cheek, including on heads with no ears on the face layer. A bare cheek keeps its last half pixel where two mesh columns meet. The bangs and forehead turn along the crown together, reducing stretch at the near temple. The illustration cut carries the neck's shaded sides outward behind the face. The upper neck leans with a turn. A nod uncovers its paint without stretching it. Rigid attachments keep their shape around the moving tie when both axes rotate them.

  Separate blush marks follow the cheek without stretching across it on a diagonal. Tilted heads keep the painted crown and room for the far cheek at full turns.

  This changes the motion generated from an omitted or partial plan. Set `rigPlan.turn.angle` to 0 for the previous parallax and nod, or only `rigPlan.nod.angle` to 0 to retain projection on the turn. Re-measure pinned custom parts after changing angles. Existing `.iki` files keep their baked motion. The model format is unchanged.

  Projected nods add keyforms. MCP exports reduce their cost by omitting redundant feature controls and triangles that sample only transparent pixels. Patch targets and custom ties retain their controls. A probe in a removed transparent region can now return `null`. A rig with custom parts and no bakes keeps its full mesh, as bakes are measured on it.

## 0.61.1

### Patch Changes

- d1cb62a: The tip of the chin keeps its outline under the default turn: on a face drawn with ears and no neck, the face mesh cut a pixel or so off it.
- c4310bd: A face drawn with one ear keeps its paint: the head's axis is the middle of the head without that ear, and the face mesh follows each side's own edge, where it cut a strip off the temple and the jaw on the other side.
- bc325ee: A face drawn with its head tilted keeps its jaw and both ears: where the two ears lie on different rows, each side of the face mesh follows its own edge. Covers heads tilted by up to about 8° with their ears drawn; steeper ones still lose some.

## 0.61.0

### Minor Changes

- fa3173a: Hair that turns and hangs with the head. Under `rigPlan.turn.angle` the hair's outline used to stand still while the face turned inside it. Now it goes in beside the cheek on the side the head turns to and comes out a little on the other, and holds over the crown, as in drawings of the same characters turned. On a head tilt, long hair used to be turned back about the chin, which pushed it out over the raised shoulder and bent it at the low one. Now it falls from the tilted head, its ends staying where they lie. Under `ParamBodyAngleZ` long hair hangs too instead of leaning with the body like a board. It is the default: a model rigged again takes it. The tilt changes for every model with `hair_front` or `hair_back`, the turn only with `turn.angle` over 0.

  What a caller has to look at again: a custom part baked on the hair has to be measured again where its tie is below the eyes, or near the hair's outline under `turn.angle` (the gate's `TIE` and `SLIDE` lines say so), and one tied below the eyes needs a target on `ParamBodyAngleZ` as well. The import skill's `custom-parts.md` has the recipe. `turn.achieved.eyeShift` is read against the hair's outline, so under `turn.angle` it reads about 1.2 times what it did for the same turn of the face, `silhouetteRatio` reads about 0.97 instead of 1, and a fitted `turnTargets.eyeShift` turns the face less than before.

## 0.60.0

### Minor Changes

- ffa7c39: A mouth with shapes of its own. The auto-rig's lip set used to be blended in a straight line from its shut line to its open drawing, so half way it was a flat triangle with pointed corners and white teeth under the lip. Now each of seven openings has its own width, height and curve, the teeth come out from under the line as the mouth opens, the tongue lies on its floor, the outline keeps its thickness, and the chin goes down with the jaw. It is the default: a model rigged again takes it. Shut at rest the mouth is as it was, and wide open it is still the drawing.

  Three new `StandardParameter` ids, each -1 to 1 at rest 0, on a model with a lip set: `MouthWidth` (-1 purses the lips to an "o", 1 pulls them wide), `MouthX` (the mouth to one side of the face) and `MouthCorner` (one corner up). `extraParameters` now refuses them. The default expressions and motions use them: a round mouth for `surprised`, a one-sided smile for `smug`, a mouth pulled aside for `unimpressed`.

  Cleaner lines: `compose_layers_from_parts` and `cut_layers_from_illustration` also write each lip layer's crop at twice the pixels (`detail/<role>.png`), and `auto_rig_from_layers` takes them as `detailLayers`. A model's file is 8 to 25 % larger with the new shapes and these crops (5 to 10 % gzipped).

  What a caller has to look at again: a `patches` op on a lip part at `ParamMouthForm` or `ParamMouthOpenY` was made for the old shapes, and `ParamMouthOpenY` has the stops 0, 0.1, 0.2, 0.3, 0.45, 0.7 and 1 now; a custom part that follows the mouth has to follow the three new parameters too. The default expressions smile and frown a little less than before (`smile` 0.75 of `ParamMouthForm` instead of 1), while `laugh` opens wider (0.95 instead of 0.8) and `squeeze` frowns. A model with a drawn `mouth` instead of a lip set gets these values too; its rig is otherwise as it was. In `@ikijs/editor`, `mouthFold`'s function of a column and a row gives the shut mouth alone and lost its third argument, the opening. `@ikijs/editor` exports `lipsPartAt`, the opening at which the lips part, which `measure_layers` reports on its `lips:` line.

### Patch Changes

- Updated dependencies [ffa7c39]
  - @ikijs/format@0.18.0

## 0.59.0

### Minor Changes

- aaad025: Hair that swings as hanging strands. The auto-rig's back hair used to move on one spring and one shape, so every row of it moved at the same instant and by a sixth to an eighth of what it does now, and a nod moved no hair at all. Now the back hair swings on a strand's first two shapes, its tips behind its middle, as slowly as it is drawn long; a nod sends its tips apart and up, bounces the bangs over the forehead and the side locks; and the side locks curl behind a turn. It is the default: a model rigged again takes it, and `rigPlan.hair.sway` scales all of it.

  Six new `StandardParameter` ids, all physics outputs a host leaves alone: `HairBackWave`, `HairBackLift`, `HairFrontLift`, `HairFrontLiftB`, `HairSideWave` and `HairSideLift`. The springs' ids (`hairBackWave` and so on) are now refused in `extraPhysics`, and the parameters' in `extraParameters`.

  A custom part baked on the hair has to be measured again: the back hair no longer moves on `ParamHairBackSway` above 0.35 of a head unit over the eyes, so a twin tail or a cat ear baked on its old travel there comes off its tie by a few pixels (the gate's `TIE` line says so), and hair cut to lie on the clothes also needs `ParamHairBackWave` and `ParamHairBackLift`. The import skill's `custom-parts.md` has the new recipe.

### Patch Changes

- Updated dependencies [aaad025]
  - @ikijs/format@0.17.0

## 0.58.0

### Minor Changes

- 880bd67: A second hand for a bent arm. A `forearm_bent_L` / `forearm_bent_R` layer is the hanging forearm drawn again in its place on the canvas with another hand, and the rig shows it in the hanging one's place while `ParamElbowL` / `ParamElbowR` is past 30°. A hand hanging at the side shows its thumb edge and one on the hip its back, which one drawing cannot do. No parameter is added, so a host's motions and loops need no change. `BENT_BY` and `bentAway` name those parts for a fold check.

## 0.57.0

### Minor Changes

- 096ce80: A raised forearm (`forearm_pose_L` / `forearm_pose_R`) no longer fades in over the hanging one. `ParamArmPoseL` / `ParamArmPoseR` now swing the arm up: the hanging forearm shortens to the elbow over the first half and the drawn one grows from it over the second, so the arm is seen going up instead of two hands at half strength. The forearm parts carry 1D `warps` on the switch in place of the `opacity` bindings, and the pose forearm has a mesh. `RAISED_BY` names those parts for a fold check, as `SHUT_BY` does the lids. The `Wave` motion is keyed anew on it: 2.9 s, the arm up, three rocks that die down, the arm down. Rig a model again to get both.

### Patch Changes

- Updated dependencies [096ce80]
  - @ikijs/format@0.16.1

## 0.56.1

### Patch Changes

- 9d4f650: Under `legs.sway` the knees bend where they are drawn: the row where the legs stand nearest each other, between 0.6 and 0.72 of the way from the soles to the leg split, and 0.6 as before on legs that show no such row. A figure whose knees are drawn higher bent under the kneecap, and its knees showed a corner as the body sank. A knee also keeps its drawn width on a narrow gap, and one let in on a lean takes at most 0.65 of the gap. A model with `legs.sway` at 0 is the same as before.

## 0.56.0

### Minor Changes

- 784d99a: A lid crease on its own layer (`crease_L`, `crease_R`) follows the upper lash: as the eye shuts it comes down with the lash and bends to the shut lid's curve, or to the arch of a smile, and stays as a fainter line over it. It used to come down unbent and fade out, arched over a lash that curved the other way. It also slants with the lash in full on `ParamEyeLForm` / `ParamEyeRForm`. A model rigged again gets this.

## 0.55.0

### Minor Changes

- 3267ed5: A fuller default set. New expressions `wink`, `smug` and `unimpressed`, new motions `Wink`, `Giggle`, `Bow` and `TurnAway`, and a new loop, `Swaying`. The older expressions now use the eyelids, the gaze and the head as well as the brows and the mouth, and the older motions are re-keyed: a small move the other way first, the body following the head, the arms where there are any, and the face in the motions that show a feeling. `shy` needs a blush or a gaze (it needed the blush), and `angry`, `sad` and `nervous` no longer need brows.

  The rig behind them: with an upper lash, `ParamEyeLForm` / `ParamEyeRForm` slant the upper lid (−1 a glare, +1 a sad eye); a lip set's shut line now frowns at `ParamMouthForm` −1, where it only went flat; and the lower lid holds still until the eye is half shut, so a half-lidded eye keeps the bottom of its iris.

  A model rigged again gets all of this. An `extraExpressions` entry named `wink`, `smug` or `unimpressed` now merges into the default of that name, and an `extraMotions` or `extraLoops` group with one of the new names replaces it. `describe_iki` lists a part's further two-parameter warps as `moreKeyforms2d`.

### Patch Changes

- Updated dependencies [3267ed5]
  - @ikijs/format@0.16.0

## 0.54.0

### Minor Changes

- 5fa0418: Add the opt-in rig plan field `legs.sway` (0 to 1.5, default 0, 1 our own poses): on a full body the hips move over the planted feet. They shift the way the body turns at ParamBodyAngleX, shift and tilt against the lean at ParamBodyAngleZ, over one leg with the other's knee let in, and sink with the knees going out at ParamBodyAngleY -10; the head's turn and tilt take a share. It needs a `body` whose two legs are drawn apart, and is reported `clamped` at 0 without them or at the sway where a cell would fold. The default rigs the same model as before.

  A custom part on `bodyWarp` may now reach past the body, and its bakes may push it there: the body warp's lattice widens to the part's box grown by its bakes' largest pushes, so a model whose part comes out of the old lattice that way gets a wider one. Before, a part over 6 px past the body's box was refused, so a skirt could not be one.

## 0.53.0

### Minor Changes

- 7b16c17: Add the opt-in rig plan field `body.angle` (degrees, 0 to 15, default 0, about 10 a natural full turn): the torso turns as a rotation projected onto the picture instead of the profile's slide, by the angle at ParamBodyAngleX 10 and by half of it with the head at ParamAngleX 30. What lies down the middle of the chest travels further than the outline, the far half narrows and the near half opens, the shoulders only draw in, and the turn eases out toward the hips. The chest's depth and width are read off the `body` layer and the arms; a chest narrow for its depth is held short of a fold and reported `clamped`. The default rigs the same model as before.

## 0.52.0

### Minor Changes

- 1fa8fcb: A custom part can hang on the body: `deformer: "bodyWarp"` puts a bow or a brooch on the torso, where it moves with the chest and not with the head, and `bakes` with a parameter of its own gives it its sway. It needs a `body` layer and a box within 6 px of the body's.

  Add the opt-in `armsBehind` (`["L", "R"]`): the upper arm is hidden where the body covers it, at every angle, while the forearm still passes in front, for a picture that draws the jacket or the chest over the sleeve.

### Patch Changes

- 1fa8fcb: A shut eye's lash is smooth where the picture draws wide flicks or a wing on it: they are no longer read as part of the lash's body, whatever the lash's size. Models rigged again change a little in the shut eye.

## 0.51.0

### Minor Changes

- 0c07068: Add the opt-in rig plan field `nod.angle` (degrees, 0 to 30, default 0, about 18 a natural full nod): with `turn.angle` raised, the head nods as a rotation projected onto the picture instead of the profile's slide, down by the angle and up by 0.72 of it. The features, the bangs and the chin go by how far forward they stand and pass the ears, the hair's outline holds, the crown opens looking down and the jaw rounds looking up, and a turned head looking down tips its far side up a little. The default rigs the same model as before. `render_rig_plan_ladder` with `sweep: true` renders that field's `turn-nod` sweep.

## 0.50.0

### Minor Changes

- 171b0f0: Accept the optional layers `crease_L` and `crease_R`, the eyelid's fold line drawn apart from the skin. It turns and nods with the eye instead of staying on the face, comes down and fades as the eye shuts, and hides under a drawn expression's eyes. Under `quantizeColors` they keep to the lossless atlas page, beside the nose and the lip set. A layer set without them rigs the same model as before; a `customParts` entry can no longer take either name as its id.
- 77e483a: Add the opt-in rig plan field `turn.angle` (degrees, 0 to 45, default 0, about 28 a natural full turn): the head turns as a rotation projected onto the picture, round a head measured off the layers, instead of the profile's parallax. The far side of the face and of the bangs narrows, the near ear and the side of the hair come into view, and the hair's outline holds. The default rigs the same model as before. The plan report's `overriddenBy` can now name a plan field (`rigPlan.turn.angle`) as well as a `turnTargets` cue.

## 0.49.1

### Patch Changes

- ee09c3d: Reduce stretching when a character looks down. The auto-rigger rolls the parting along the curve of the head, keeps the fringe near the upper lashes and lifts the nape, except where the canvas's bottom edge cuts the hair off, which stays on that edge. Re-rig existing models to pick up the change and remeasure accessories anchored to the hair.

## 0.49.0

### Minor Changes

- 5970826: Add three rig inputs for a character's own animations, `extraExpressions`, `extraMotions` and `extraLoops`, on `GenerateOptions` and on `auto_rig_from_layers` and `render_rig_plan_ladder`, so an expression, a motion or a loop a user wrote survives a re-rig. `extraExpressions` is a list of `{ id, description?, parameters }`: an id the rig emits for the model merges into that expression (a term on a parameter it has replaces that term in place, any other term is appended, a given description replaces its own), and any other id is a new expression, appended after the rig's, which needs a description. `extraMotions` and `extraLoops` are records of the format's clips: a group the rig emits is replaced whole, any other is added, and the record enumerates in JavaScript's own-key order. `extraLoops.Idle` is the loop the model starts on; `extraMotions.Idle` is refused, as the format refuses it. Each input runs through the format's own parser, and a term or a curve on a physics output or a term on an eye set's parameter is refused, all as `ExtraAnimationError` (`INVALID: extraExpressions[i]…`, `extraMotions["<group>"][k]…`, `extraLoops["<group>"][k]…` from the tools) before any rigging. Absent or empty rigs the same model as before.

  An eye set now names any expression of the model whose id is a plain identifier (letters, digits, underscore, not starting with a digit), a default the rig kept or one `extraExpressions` adds, not only `squeeze`, `laugh` and `surprised`; its parameter is `ParamEyeSet<Expression>`.

  Changes a 0.x user can meet: `EYE_SET_EXPRESSIONS` is no longer exported from `@ikijs/editor` (`isEyeSetExpressionId` is); `extraParameters` refuses a `ParamEyeSet…` id only when an eye set of the same call declares it; `lift_eye_set` takes any plain identifier as `expression`. No `.iki` contract changes.

## 0.48.0

### Minor Changes

- ba7fdaa: Add the opt-in rig plan field `hair.surface` (0 to 1, default 0): above the eyes the front hair's ride follows the dome its own outline draws, and both hair layers roll about it, carried by the back hair's turn, so the crown turns as one surface. The default rigs the same model as before; a front hair that draws no dome reports the field clamped at 0.

### Patch Changes

- 4078026: Smooth the eyes, brows and mouth through front-facing turns while preserving the original full-turn poses and patch anchors. Let side locks sway continuously from the fringe to their tips. Keep the neck under the jaw during turns and prevent folds in short necks and fading smile lashes.

## 0.47.1

### Patch Changes

- 23af716: Give newly auto-rigged heads a gentler change in perspective on turns and nods. The near eye travels farther and widens less on a turn. The mouth follows the eye pair and narrows slightly. The jaw turns smoothly from the cheek down. Looking up lifts the chin halfway between the forehead’s and mouth’s rise, softens the jaw and lowers the ears relative to the eyes. The eyes and brows tilt together on diagonal turns. The default turn cues for eye shift and far-eye width ratio change with the profile. Existing models keep their motion until re-rigged.

## 0.47.0

### Minor Changes

- 7293151: `options.extraPhysics` drives a parameter `extraParameters` declares by a spring: a list of the format's own `IkiPhysics` (at most 16), checked before any rigging and appended to `physics` after the rig's own springs, so a channel a user hand-wrote into the model (a bangs lag driven from the head's turn) survives a re-rig. A malformed entry, an output that is not a declared parameter, an input a spring drives, or constants the 1/60 s step cannot hold are refused with `ExtraPhysicsError`, which `@ikijs/editor` exports. The default rig and the `.iki` format are unchanged.

  `auto_rig_from_layers` and `render_rig_plan_ladder` take `extraPhysics`, passed to the generator as given; its refusals carry the `extraPhysics[i]` path and write nothing (`auto_rig_from_layers` returns them as `INVALID: extraPhysics[i]…`; the ladder prefixes its field and candidate value), and in `auto_rig_from_layers` an accepted spring prints a `PHYSICS` line after the rig's own (`render_poses` prints it too; `render_rig_plan_ladder` prints none).

## 0.46.0

### Minor Changes

- db202f1: `options.extraParameters` declares parameters of the caller's own (`ExtraParameter`: `id`, `name`, `min`, `max`, `default`, at most 16), appended to the model's parameters after the rig's for a host to drive. An id that is not a plain identifier, `__proto__`, a standard parameter, an eye-set parameter, one the rig declares or a repeat is refused with `ExtraParameterError`; `@ikijs/editor` exports the class and the type. The default rig and the `.iki` format are unchanged. A `bakes` target names `hair_back`, `hair_front`, `hair_side_*` and `body` on a declared parameter, so a channel a user used to hand-write into the `.iki` survives a re-rig, and `bakes` no longer needs `customParts`: it needs custom parts or declared parameters. A role part on a rig parameter, and any other role part, is refused with `BakeError`; the body's lattice leaves 6 px of room, checked on the channels' sum.

  `@ikijs/mcp`: `auto_rig_from_layers` and `render_rig_plan_ladder` take `extraParameters`, and a `bakes` target may name the hair and body parts on one.

  Breaking, and quiet: the bake checks moved from the result's `customParts.bakes` to a top-level `bakes`, and the old field is gone, so a script reading `result.customParts?.bakes ?? []` would see no checks without an error and must read `result.bakes`; `customParts` is now `{ parts, gate }`.

## 0.45.0

### Minor Changes

- bcd7e3d: The front hair's top share on a head turn is now a per-character rig-plan field, `hair.crown`: the share of its ride over the back hair's turn the front hair keeps at its top row (absolute; default 0.25, the profile's `hairCrown`; range 0 to 1; recommended 0 to 0.5; step 0.25). 1 slides the front hair with the face as one sheet, as before the grade; 0 turns its top row as the back hair does. The default rig's geometry is unchanged and the corpus models are byte-identical (a model written through the tool server still records the new package and plugin versions in `generator`). `describe_rig_plan` lists ten fields, and the `RIGPLAN:` line and the `rigPlan.effective` echo gain `hair.crown`. A server before this release refuses `rigPlan.hair.crown` as `INVALID`. `@ikijs/mcp` gains `render_rig_plan_ladder`: it rigs ONE `rigPlan` field at several values (the generator inputs of `auto_rig_from_layers`, no `outputPath`, plus `field`, `values`, `outDir` and `sweep`) into `<outDir>/v<value>/`, renders them side by side (`sheet.png`, a `crops-<pose>.png` per pose over the region the field moves, per-value stills and with `sweep` the turn sweep) and prints what moved per part as `VALUE`, `MOVED`, `UNMEASURED`, `CUSTOM` and `BAKES` lines. It never writes the caller's model and needs a browser, as `render_poses` does. `@ikijs/editor` also exports `resolveRigPlanValues`, the catalog check of a `rigPlan` (its fields, defaults filled, no profile) that the ladder runs before it reads the plan's current value.

## 0.44.1

### Patch Changes

- 6960dae: A lip set rigged with `closedMouth.line` keeps its tips on a drawn smile: where the upper stroke droops at a corner the line rises into, the tip is lifted onto the line while the mouth is shut and through speech, and let down by full opening. Whole columns move, so the stroke keeps its thickness.

## 0.44.0

### Minor Changes

- fcfd53d: The front hair's turn grades from its crown to its fringe. It used to move as one sheet with the face over the back hair (on the hero at `ParamAngleX` 30 the top of the bangs turned 26.8 px against the back hair's 11.9 and the face's 27.1). Now, from the lowest vertex row at or above the higher eye's top and the irises' top (the hair's last row where it ends higher) up to the hair's top row, every row turns a little more like the back hair: the top row keeps a quarter of its ride over the back hair's turn (`hairCrown` 0.25, picked by eye from a ladder rendered on the whole corpus) and the ride eases evenly between, the same at every column. The hero's centre column reads 17.0 / 20.7 / 24.1 / 29.9 / 29.2 px at 0.08, 0.3, 0.5, 0.7 and 0.92 of the front hair's height (26.8 / 26.8 / 27.0 / 29.9 / 29.2 before). The nod, every `rigPlan` field's value and range, the parameters, the physics and the `.iki` format do not change; `hair.follow` and `hair.outlineFollow` keep their values and floors, and their catalog texts now say they set the ride from just above the eyes down, with the top easing toward the back hair's turn above it at every setting. A side lock's root takes the graded field, and the forehead's hold, which reads the hair's edge, grows by itself where the hair above the eyes lags. Every model whose front hair has rows above its eyes changes when it is rigged again from the same layers. A custom part whose `bakes` were measured off `hair_front` has to have them measured again: stops are total landed displacements, so ones measured before miss the bangs' new motion (the corpus's hairpin was measured again).

## 0.43.1

### Patch Changes

- 5f6b556: A hole or a notch in the body's layer, such as the transparent gaps beside a hoodie's drawstrings, is no longer read as the split between the legs. The rig refused such a body as too short between its hips and the head's and shoulders' pivots, or folded it, because the waist line landed right under the chin. The hips' line now takes a gap between two leg-wide runs as the split only when it opens downward (to the crop's last row or the exterior), closes in the crop's last tenth (feet together) or reopens within 0.05 of the crop's height (touching knees).

## 0.43.0

### Minor Changes

- 68c7aa7: `generateIkiFromLayerSet` takes `options.drawnArms` (`DrawnArms`, `DrawnArmError`): an arm layer given its shoulder pixel rigs as one rigid meshless part turning about it on `ParamArmL` / `ParamArmR` over -12..12 degrees (picked by eye), with no elbow, instead of the hanging arm's three parts. The arm layers no longer count toward the head's measured width (`createLayerSetMeasurer`), so a hand raised beside the head is not read as head. No `.iki` contract change; a set without the input and without an arm in the eye band rigs as before.

## 0.42.1

### Patch Changes

- 67d30c7: Long hair now hangs on a head tilt by how far it is under the chin, not by a share of each layer's own length. On `ParamAngleZ` the hair (`hair_front`, `hair_back`) still rolls with the head down to the chin, and from there it gives back more of the roll until, two head units (eye row to chin) under the chin, it gives back all of it: hair lying on the shoulders stays on the torso instead of swinging as one sheet, where an end of wide long hair rose about 100 px behind the shoulder at a full tilt. Both layers read the same weight at a row, so they hang together. Hair that ends above the chin and the side locks are unchanged, and a model rigged before keeps its old hang until it is re-rigged. A re-rig replays stored `bakes` and `patches` as they are: a custom part baked to follow the back hair under the chin on `ParamAngleZ` (a low tail, hair cut `over: "body"`), or a patch on the hair at `ParamAngleZ`, was fitted to the old hang, so probe the new rig and bake or patch it again.

## 0.42.0

### Minor Changes

- 30b4a10: The auto-rig takes `options.eyeSets`: eyes an image model drew for an expression (`> <`, `^^`, shocked), shown instead of the normal eyes while that expression plays. An entry is `{ expression, eyes: { L, R }, covers?: { L, R } }` with `expression` one of `squeeze`, `laugh` or `surprised`. Each set adds a `ParamEyeSet<Expression>` parameter, its eye parts on the eye lattices (which grow to hold them) and, with `covers`, parts over the face's own lid crease; the normal eye parts fade out with the parameter. `laugh` and `surprised` show their set when one is given, and a new `squeeze` expression exists exactly when its set does; a rig with a set fades every expression in over 0.12 s, and the expressions carrying a set out over 0.2 s. A malformed input throws `EyeSetError`, and `onEyeSetsApplied` reports what each set added. Without `eyeSets` (absent or `[]`) the model is unchanged. `EYE_SET_EXPRESSIONS`, `eyeSetParameter`, `EyeSet`, `EyeSetError` and `EyeSetReport` are exported.

## 0.41.0

### Minor Changes

- 1eb0f3f: Every auto-rigged model now declares two loops, `Listening` and `Thinking`, each with a description a host picks by. A host switches with `IkiMotion.setLoop` (`@ikijs/engine` 0.15.0).

  `Listening` is one 18 s clip keying AngleY and AngleZ: a held head tilt with small nods and a slow drift between them. The turn and the eyes stay the procedural idle's, so saccades, a host's gaze target and the head's turn toward it keep working; the head no longer follows a target up and down while listening. The `Nod` motion still plays over the loop. `Thinking` is one 9 s clip keying AngleX, AngleY, AngleZ, EyeballX and EyeballY: the head turned and tilted, looking up and aside. A held gaze target still takes `Thinking`'s eyes, so a host clears it while thinking. A model without gaze parameters gets `Thinking` without its eye curves.

  A model rigged before has no loops until it is re-rigged. A host on an older engine ignores the `loops` field.

  `@ikijs/mcp`: `describe_iki` lists a model's loops (name, clip count, the first clip's description, the animated parameter ids), and a rig the server writes declares the default loops.

### Patch Changes

- Updated dependencies [75afeb1]
  - @ikijs/format@0.15.0

## 0.40.0

### Minor Changes

- 25af72e: A generated lip set can now shut on the picture's own drawn mouth. When you cut a picture with a generated lip set, its closed line used to be the generated one, so the rest face no longer matched the drawing: the corners sat a few pixels off and the curve was the set's, not the artist's.

  `cut_layers_from_illustration` takes `keepDrawnLine: true` (with `mouthKeyed` and `mouthInterior`). It measures the drawn mouth's line, fits a smooth curve to it and writes the corners' dark ink as `drawn/mouth_ink.png` (a later cut without the key removes it). A new `mouthLine` check (warn) gives the fit's mean residual, limit 1 px; a high value means something besides the line was read as it, so check the corners and tighten `mouth.box`. The text adds a `MOUTHLINE:` line and a `CLOSEDMOUTH {…}` line whose JSON you pass to the rig as it is; the result carries them as `mouthLine` and `closedMouth`. A drawn mouth too pale to fit a line to, or drawn open wider than a stroke (10 px), is refused as `INVALID: keepDrawnLine: …`.

  `auto_rig_from_layers` takes that JSON as `closedMouth` (`{ line, inkPath? }`). Each lip-set part's `ParamMouthOpenY` warp then has stops at 0, 0.1, 0.2, 0.3 and 1. Shut, the set lies on the drawn line. The line's straight part (where the corners go) is held at every stop, so the corners stay put while the character talks, and its curvature eases out by 0.3 into the set's own open shape. With `inkPath`, the drawn corner ink is painted onto `lip_upper` where it lands at rest, so the corners read as dark as drawn and stay at the corners of the open mouth. The text adds `CLOSEDMOUTH:` (the span, how far the ends moved and the curvature eased out) and `MOUTHINK:` (texels painted, ink pixels covered) after the `RIGPLAN:` line; the result carries `closedMouth` and `mouthInk`. A line the rig refuses (off the canvas, x not ascending, no lip set, covering under half the opening, or further from the set's closed line than the set is tall), or an ink that is missing, empty or the wrong size, comes back as `INVALID: closedMouth…` with nothing written.

  `@ikijs/editor`: `generateIkiFromLayerSet` takes `closedMouth` (the `ClosedMouth` type: `line`, continuous canvas px, y down) and `onClosedMouthApplied`, called with a `ClosedMouthReport` (`span`, `straight`, `curvature`). A refused input throws the new `ClosedMouthError`, its message starting with the field's path. The new `mouthRestLanding(byRole, closedMouth?)` returns, per pixel, the lip's `[dx, dy]` at MouthOpen 0 as the mesh renders it (read off the rig built with `closedMouth`), so a host painting onto the closed lips lands each pixel where the mesh renders it; `mouthRestShift` is unchanged.

  No `.iki` format or engine change.

- fbc6264: New tool `merge_generated_layer`. When you cut a finished picture into layers, the parts it hides (the body under the hair, the hair behind the head) are made-up fill, which shows as soon as the rig moves a part off them. This tool takes an image model's drawing of a hidden part and merges it into one layer of the cut. It keys the drawing off its flat green or magenta backdrop. It then registers the drawing to the cut's layers: it searches for a scale and shift, or uses one you pass. Next it matches the drawing's colour to the layer's own visible paint, and writes it only on the pixels that a layer drawn after it fully covers at rest. The layers still flatten to the same picture, byte for byte, and what the rig uncovers is drawn paint. The modes are `fill` (repaint the layer's existing paint), `over` (composite over it) and `replace`.

  `cut_layers_from_illustration` takes `customParts[i].over: "body"` for hair lying over the body (over the shoulders or a collar). Such a part is drawn right after the body instead of under it, so it no longer slides behind the clothes when it sways. It carries no made-up hair under the body's edge, and the body has no paint under it: fill that in with `merge_generated_layer`. Each part in the result now carries `after` (`body` or `hair_back`): pass it as the part's `after` to `auto_rig_from_layers` and `merge_generated_layer`.

  `@ikijs/editor` now exports `ROLE_TABLE` (the roles in the rig's draw order) and `clipMaskOf` (the role a role's part is clipped to), so a host can find what covers a layer at rest the way the rig draws it.

## 0.39.2

### Patch Changes

- af74f34: A lip set now opens at its drawn width. The auto-rig used to widen its five parts to 1.2× on `ParamMouthOpenY`, the same as a single mouth drawing, but the open drawing is already wider than the tapered closed line, so at full open the corpus characters' mouths came out 25–34 % wider than at rest and read as stretching sideways. Without the widening they open 4–11 % wider, all of it from the drawing. A single `mouth` drawing and the `mouth`/`mouth_open` pair still widen to 1.2× (`mouthWiden`). A model rigged before keeps its old mouth until it is re-rigged.

## 0.39.1

### Patch Changes

- 3c9445b: The teeth of a lip set (`mouth_teeth`) no longer bend into the smile with the lips. On `ParamMouthForm` above 0 their top edge still follows the upper lip line, but their bottom edge stays as straight as drawn, so an open smile shows a band of teeth, taller toward the corners, in place of a white outline curling up into them. The rig reads the teeth's edges off their own paint, so `createLayerSetMeasurer` now records `rowRuns` for `mouth_teeth`; a layer without them reads as its crop. A frown and every other part are unchanged, and a model rigged before keeps its old teeth until it is re-rigged.

## 0.39.0

### Minor Changes

- b1e7169: Every auto-rigged model now declares up to two more default expressions, `nervous` (which needs brows or the gaze) and `relieved`, and three more motions, `Flinch`, `Bounce` and `Droop`, each with a description a host picks by. The three motions also move the body (`ParamBodyAngleY`) where the model has one; a bust without a `body` layer gets their head curves only. A model rigged before keeps its old set until it is re-rigged.

## 0.38.0

### Minor Changes

- 5591dad: A re-rigged model with an upper lash closes its eye into the smile arch. The eye white, the lower lash, the drawn lash and the closed lash carry a `warp2d` on EyeOpen and EyeSmile, and the smiling lash one that takes back the lift its own warp already makes, so every part shuts onto one line that bends with EyeSmile: with EyeSmile above 0 the closing eye differs at every stage from before, and at 1 it bends toward the arch as it closes and lies on it shut, not on the closed line under a fading arch. EyeSmile 0, an open eye and the rest pose are unchanged, and so are the eye's lattices; the fully shut laughing eye looks as it did, since what moves there has no height or no opacity. An engine from before part `warp2d` draws the previous eye.

### Patch Changes

- 3170e2b: `SetPartMesh` refuses to remove or regenerate the mesh of a part that carries a `warp2d`, as it does for a part with `warps`. The keyform offsets are bound to the mesh's vertex order, so even a replacement with the same vertex count is refused.
- Updated dependencies [77caf7a]
  - @ikijs/format@0.14.0

## 0.37.0

### Minor Changes

- 07166ad: A shut eye is a drawn one's downward curve instead of a ruled line. The auto-rig changes how every eye closes:
  - The eye shuts on a line that sags at its middle (0.16 of the eye's width, never under the eye's bottom) instead of a level crease: the white, the lower lash and the upper lash all land on it. `eyes.blink` is how far the lid comes down at the eye's ends.
  - Each upper lash layer becomes more than one part: `lash_L`, and over it `lash_closed_L` (see `partIdsOfRole("lash_L")`; a custom part may take none of the ids it lists). The closed lash is the lash's body mirrored about its own middle, on the lash's own crop, so nothing new is drawn. The drawn lash is straightened along its middle as it comes down and thins to nothing shut (it joins `SHUT_BY`, so a patch may not land on it at eye-open 0); the closed lash rides down with it and fades in at (1 - open)^6, so it does not show at rest.
  - `createLayerSetMeasurer` records `rowRuns` for `lash_L` and `lash_R`: the thickest run of each column is the lash's body, so a lid crease drawn apart above the lash in the same layer is not mirrored. A lash measured without runs uses its whole box.

  A re-rigged model with upper lashes gains parts per upper lash, and its blink changes at every stage, most at the end: the lid's middle comes down further than its ends, so a half-shut eye opens onto the lower part of the eye. The rest pose is unchanged. A patch cannot target a closed lash. `columnRuns` is exported as before.

  `@ikijs/mcp`: a custom part's `id` may not be `lash_closed_L` or `lash_closed_R`, and the tool text names them.

- 0c9a398: A laughing eye. Two standard parameters, `StandardParameter.EyeSmileLeft` (`ParamEyeLSmile`) and `EyeSmileRight` (`ParamEyeRSmile`), 0 to 1, say what shape an eye shuts into: the downward curve of a resting shut eye at 0, the upward arch of a laughing one at 1. An open eye is the same at either.

  The auto-rig declares each with its upper lash and draws it with a third part of the lash's layer, `lash_smile_L` / `lash_smile_R` (`partIdsOfRole("lash_L")` yields three ids): the lash as drawn, on the lash's own crop, laid whole on an arch. Like the closed lash it shows at (1 - open)^6, so only as the eye shuts; the smile parameter says which of the two shows, and a shut eye between 0 and 1 shows both in part. The drawn lash carries no opacity binding. The default `laugh` expression, which shuts the eyes, sets both smile parameters to 1 and so shuts into the arch.

  What it does not do: as an eye closes with the smile at 1, the white and the drawn lash still close on the resting line and the arch fades in over them, so from about a quarter open down to shut the arch shows over them, faint at first. An open eye has no happy shape.

  `@ikijs/mcp`: `list_standard_parameters` returns 32 entries, and `FOLDS expected:` names the drawn upper lash among the parts shut on purpose.

### Patch Changes

- Updated dependencies [0c9a398]
  - @ikijs/format@0.13.0

## 0.36.0

### Minor Changes

- 5bb4430: A model can say what generated it. `IkiModel.generator` is an optional `{ tool, rigger?, plugin? }`, each a label such as `@ikijs/mcp@0.39.0` (not blank, at most 128 characters, no control character); `parseIkiModel` validates it and keeps it, so it survives a load and a save, and nothing reads it to draw. It is written once: a later edit in another tool keeps it as it is. `parseIkiGenerator` validates one on its own. The format version stays 1: a model without the field loads as before, and an older `@ikijs/format` loads a model that carries it and drops the field.

  `@ikijs/editor` exports `EDITOR_VERSION`, its own version, for a host to record as the rigger.

  `@ikijs/mcp`'s `auto_rig_from_layers` tool writes `generator` into every model: itself as `tool`, the installed `@ikijs/editor` as `rigger`, and as `plugin` the label in the server's `IKI_PLUGIN` environment variable when a plugin sets it (a value that is no label refuses the rig as `INVALID`). It is not a tool input. `describe_iki` returns it in the summary. The library function `autoRigFromLayers` writes one only when passed `generator` (`toolGenerator()` builds the tool's), so the same layers still give the same bytes across releases.

### Patch Changes

- Updated dependencies [5bb4430]
  - @ikijs/format@0.12.0

## 0.35.0

### Minor Changes

- dcdb081: The auto-rig clips a brow to the face (`clip: { masks: ["face"] }`) when every opaque pixel of the brow lies on the face's. A brow slides farther on a head turn than the face's edge does, so the end of a brow drawn out to the temple used to show over the hair beside the face at a wide turn; now the face cuts it there. A brow drawn past the face's paint, or measured without `rowRuns`, is left whole. The rest pose keeps every opaque pixel of the brow; a soft edge pixel of a brow that lies on the face's own soft edge can be cut. `createLayerSetMeasurer` records `rowRuns` for `brow_L` and `brow_R`.

  A clipped part cannot occlude, so a custom part's `occlusion.by` that names the role of a brow drawn on the face is now refused where it was accepted. `render_poses` with `hideParts: ["face"]` now asks for such brows to be hidden with it, as it does for any clip mask.

## 0.34.1

### Patch Changes

- 42f4817: Docs only: the package READMEs and npm descriptions carry Iki's new tagline, "the open Live2D alternative that rigs itself", and `@ikijs/mcp`'s description and keywords name the one-picture cut. No code change.
- Updated dependencies [42f4817]
  - @ikijs/format@0.11.1

## 0.34.0

### Minor Changes

- 5f8ff1e: The back hair follows the head. The head's shell used to stand nearly still (`backShare` 0.1: a slight drift against the turn, a tenth of the face's nod), so on a turn the front hair's held top lagged its strands over the face and kinked them, and looking down the bangs dropped inside a crown that stayed, which made the head taller. `backShare` is now 0.3 and with the head on both axes: the back hair turns 0.036 hh with the face plate's 0.12 and nods 0.054 / 0.03 hh with its 0.18 / 0.10. The front hair's held edges move with it, and the outline the front hair draws never turns less than the back hair does (`hair.outlineFollow` 0 used to hold it still). Under the front hair's cap, the rows down to the eyes now ease out a cap row's whole hold, its cut as well as its blend; a row held by its cut alone used to hand the cut back in the one row under it. Every model rigged again from the same layers changes: its hair's outline shifts a little with the head, and the front hair rides the face further out. `DEFAULT_TURN_TARGETS.eyeShift`, which is read against that outline, is 0.18 (was 0.23). A custom part anchored on a hair layer has to have its `bakes` measured again: stops are total landed displacements, so ones measured before miss the anchor by its new motion and fail the gate's TIE.

## 0.33.1

### Patch Changes

- 1233151: The forehead stays under the bangs on a head turn. The front hair's outer edge holds the head's outline while the face plate slides under it, so bangs that only just cover the forehead's sides let it out past them on the far side (up to 11 px at ±30 on the twin-tailed character). Above the eyes, a row where the front hair's outer edge lies at or outside the face's outline now holds the far side of the plate back, so that its outline lands no further out than that edge (within a pixel, as rendered), easing in to nothing toward the eyes' outer corner. The hold spreads to the rows within about three mesh cells of such a row, so the outline next to it turns a little less than the plate too, also where it shows. A layer set none of whose rows needs it — the hair covers the outline by more than the plate out-turns it, or the outline already shows past the hair at rest — rigs byte for byte as before; the turn fit is unchanged either way, and with a hold the report's side-lock numbers read the held plate. It needs the face's and the front hair's `rowRuns`.

## 0.33.0

### Minor Changes

- 4b84c14: New rig-plan field `turn.farEar`: how far the far ear's outer edge follows the face on a head turn, as a share of the face plate's slide (0 to 1, default 0). At 0 the ear holds and the head slides over it, so about half of a default-sized ear goes under the face; at 1 it rides with the face and stays whole. The default is unchanged, so a rig with no rig plan comes out the same.

### Patch Changes

- 416cef6: An ear the face layer paints is cut off the head where the head's outline is. The ear's band ended on the first row that stepped back in, which on a lobe sloping toward the head is still on the lobe, so the line under the ear ran out over it and the head island carried a wedge of the ear (up to 10 px on the twin-tailed character) that slid over the held ear on a turn. The band now ends on the last row that steps in within an ear's least height of the first. On a face drawn without a neck the head island also runs 3 px past that line, with a mesh column where the edge ends, so a cheek's drawn outline stays whole on the head instead of being halved along the cut. A model rigged again from the same layers differs at its ears' roots, and its far ear shows less at a full turn where the wedge used to stand in for it.

## 0.32.1

### Patch Changes

- f71f38b: The far ear goes partly under the face on a head turn, about half of an ear of the default layout's size (a narrower ear goes further under). An ear the face layer paints used to keep almost all of its width at a full turn: its outer edge moved half the plate's slide and the ear narrowed to 0.8. Its outer edge now holds (`earFar` 0) while the head slides over it, and it narrows to 0.9 of its width by a value of its own (`earFore` 0.1, no longer the eyes' `fore`). A model rigged again from the same layers turns differently at its ears. One more thing moves with it: a `turnTargets.silhouetteRatio` passed for a face drawn without hair and with ears is clamped less than before, since the head now only has to stay on the held ear, not to keep up with a moving one, so such a plate can narrow further.

## 0.32.0

### Minor Changes

- ebf6499: A custom part can declare `occlusion` (`{ by, parameter, stops }`): the generator writes `IkiPart.occlusion` on it, with `by` given as roles of the set and expanded to the part ids those roles yield. `CustomPartError` refuses an unknown key, an empty or repeated `by`, a role the set lacks or whose part is clipped or has no mesh, a parameter the rig does not declare or a physics rig outputs, and stops that break the format's rules. `DeletePart` and `SetPartMesh` refuse to remove a part, or its mesh, while another part names it in `occlusion.by`. A set without custom parts, and custom parts without `occlusion`, rig byte for byte as before.

### Patch Changes

- Updated dependencies [36ce8a1]
  - @ikijs/format@0.11.0

## 0.31.0

### Minor Changes

- 4fdc0fa: `options.bakes` writes the warps of a custom part from control lattices: per parameter, a lattice of displacements at each stop, read at every vertex and solved in closed form through the head's frame, so the part lands where it was asked within 0.01 px at rest, at each stop and at an end key written at the range end of a side holding its outermost stop; between keys it is interpolated, and under the head's roll it bows off the straight line. A stop is the part's total landed displacement; the head's own carry is inside it and is not counted twice. `meshes` re-meshes a custom part first, with the same box and UV map. `CustomPart.rigid` marks art that does not bend: a stop that bends it by more than 0.0025 face widths throws `BakeError`. `options.onBakesApplied` reports what each part and parameter was asked, for a model that validates. `RigBakes`, `BakeTarget`, `BakeReport`, `BakeError` and `rigidResidual` are exported. A set rigged without `bakes` is byte-identical.
- ea02df5: `options.customParts` adds a part the auto-rigger has no role for (twin tails, a hairpin). Each entry names its own layer, an `anchor` role, a `tie` point and the role it is drawn `after`; the part joins the model unrigged, on `headDeformer`, with a plain grid mesh, and nothing else in the model changes but the `order` of each part drawn after an inserted one. A malformed entry throws `CustomPartError`, path-qualified. `CustomPart` and `CustomPartError` are exported. A set rigged without `customParts` (absent or empty) is byte-identical.

## 0.30.1

### Patch Changes

- 5ccb2e7: Side locks hang under a roll. A `hair_side_L` / `hair_side_R` lock is now turned back toward plumb about the point where it leaves the bangs, by 45 % of the roll: none on the root the bangs hide, all of it past the root band, the lock below keeping its length and width. Before, its hang developed over a head height below the chin, so a lock ending near the chin or the collar rolled with the head almost rigidly (about 3 px at the tip of one reaching the collar, now about 35). A rigged model with side locks changes at `ParamAngleZ`; one without them rigs byte-identically.

## 0.30.0

### Minor Changes

- b121764: Side locks: the auto-rig takes optional `hair_side_L` / `hair_side_R` roles (family `hair_side`), front locks drawn over the face, the brows and the lashes and under `hair_front`. Each needs `hair_front`; a set with a lock and no front hair is refused (`auto-rig: hair_side_L needs a hair_front layer`). A lock is a root-hinged shear: down to the row where it first shows under the bangs it moves exactly as the front hair, then it eases over 0.2 head heights to the face plate's own motion and keeps its width below. It shares the front hair's two sway springs — the bangs' sway at the root, a root-pinned sway of its own below, each tip travelling the bangs' amplitude — and the roll's hang, which develops over at least one head height below the chin, so a lock ending near the chin rolls almost rigidly with the head. `rowRuns` are measured for both roles. `TurnSolveReport.hairSide` (the new exported `HairSideRoom`, `left` / `right` by screen side) reports, for each lock at its far stops, how far its outer edge stays outside the head's edge it covers at rest (the face plate's, but beneath an ear; `cover`, with its `rest`) and where the far eye's and lash's outer corner sit against its face-side edge and that edge (`tail`); the numbers are report-only, a metric that cannot be read is omitted, and nothing bounds the turn by them. A layer set without the roles rigs byte-identically.

## 0.29.0

### Minor Changes

- 976d362: The front hair turns with the face as one piece, its crown included, while the back hair holds only the cap's edges. On the turn the cap's blend toward the back hair's motion is now per vertex column: it holds each bound edge of a cap row (one its back hair stops holding on the nod — a twin-tail back hair's notch beside the dome, a tucked temple) and falls in toward the axis as fast as each cell can lean, so the bangs over the face keep riding the face plate. Before, one such edge held its whole row, the bangs over the face included, and the ramp below it carried that lag down to the eyes' top: on a twin-tail set the cap stayed nearly still and the bang tips moved 0.6 of the face. The crown (above the face plate's top) now turns as the cap's top row, column by column, instead of easing to the back hair's motion toward its top, so nothing leans between crown and cap and the parting moves with the face; it binds nothing of its own, so where the back hair above it is thinner than its slide its top edge draws the head's top outline. Rigs whose cap rows bind, or whose crown eased, change on re-rig.

## 0.28.0

### Minor Changes

- 33d868e: BREAKING (0.x): `GenerateOptions.style` and `RigStyle` are removed, with no alias. `GenerateOptions.rigPlan` (`RigPlan`, validated against the new `RIG_PLAN_FIELDS` catalog, a bad field throws `RigPlanError` with a path-qualified message) replaces them, carrying the six knobs over unchanged as `turn.amount`, `turn.featureLead`, `hair.follow`, `hair.outlineFollow`, `hair.sway` and `eyes.blink`. Passing `style` throws `RigPlanError` with the old-knob-to-new-path map. New `onRigPlanResolved` reports `requested`, `effective`, `clamped` and `overriddenBy` for every model that validates. A model rigged from an empty plan is byte-identical to before.

  New turn-only fields in the same plan: `turn.eyeForeshorten` (the eyes' foreshortening per turn, [0, 2]) and `turn.noseLead` (the nose's lead over the plate, [0, 3]; the nod keeps the profile's nose). Their recommended spans are provisional planner choices. `turn.amount × turn.eyeForeshorten` must stay ≤ 4 (the fit's foreshortening bound), checked on the plan before any target is read. A given `turnTargets.farEyeRatio` / `noseShift` owns its field (the plan's value has no say), and the `onRigPlanResolved` echo reports `effective`, `clamped` and `overriddenBy` for both, finite in every in-range case.

## 0.27.0

### Minor Changes

- 3eac58d: The auto-rig gives the back hair its own spring: a rigged set with `hair_front` and `hair_back` declares `ParamHairBackSway` and a third `hairBack` physics rig (slower than the front's, with a lag-mode ambient so it swings a beat behind). The two front springs now drive `hair_front` only.

  The hair swings wider and settles faster: `AMPLITUDE.sway` 0.08 → 0.24 (a hair tip travels 0.24 hh at full sway, the idle drift about 0.015 → 0.044 hh) and all three hair springs are damped to ζ 0.40 (front k 77, c 4.4 → 7, f₀ 1.40 Hz; back k 32, c 2.8 → 4.5, f₀ 0.90 Hz). Chosen from renders: at ζ 0.25 the wider hair rang twice for about 0.8 s after the Shake clip, at ζ 0.40 it settles in about 0.2 s.

  The back spring's output scale is 7 (not 11) with its `AmbientSway` lag weight at 1.73 (not 1.1), so the idle drift is unchanged (scale × weight 12.1) while a full −30 to +30 head sweep in 200 ms peaks at 18.9 instead of clipping the ±20 range at 23.6.

### Patch Changes

- Updated dependencies [3eac58d]
  - @ikijs/format@0.10.0

## 0.26.0

### Minor Changes

- b2b07a6: The auto-rig's hair swings like a pendulum. With `hair_front`, `hairSway` lags `ParamAngleX` and follows the idle's new `ParamAmbientSway` at weight 0.25 (`inputs`, scale 14), and `hairTilt` lags `ParamAngleZ` (scale 9), both at mass 1, stiffness 77, damping 4.4 (f₀ 1.4 Hz, ζ 0.25). The hair trails a turn or tilt, overshoots and settles back to rest while the head holds, where it used to stay a quarter swung toward a held turn (40 % toward a held roll); the roll's static hang stays the warps'. An instant step of the head to its end swings the sway at most 14 (the tilt, 9). The rig declares `ParamAmbientSway` ("Ambient Sway", −1..1, default 0) beside `ParamHairSwayX`/`Z`, so in idle the hair drifts on its own. `style.sway` scales the tip travel per sway unit, so the turn's swing and the idle drift alike. A rigged model therefore needs an `@ikijs/format` that reads `inputs` and `mode` to load, and an `@ikijs/engine` that plays `lag` to swing as designed.

### Patch Changes

- Updated dependencies [bb44a3e]
  - @ikijs/format@0.9.0

## 0.25.1

### Patch Changes

- 0eea7b2: The auto-rig's front hair no longer kinks at the bottom of its cap on the turn. Below a cap row at or below the plate's top that blends toward the back hair's motion, the blend ramps out evenly in distance to the eyes' top (where the far eye's lead is whole) instead of stepping to the face's ride in one vertex row, and no cap row blends less than the one under it. Blunt bangs lean across those rows on the turn instead of bending in one, and a cap row the back hair does not back takes the ramp too. The ramp ends at the first vertex row at or below the eyes' top, stepped up while that row lies under the irises' top, so no painted iris row takes any of it, and the front hair's mesh gains rows between the cap and the irises, inside its box, where it had fewer than three, so the ramp has rows to fall over. From that row down the front hair moves as before, and a model whose cap blends nothing (the hero) is unchanged. `@ikijs/mcp` picks this up through its `workspace:^` dependency, on top of its own patch.

## 0.25.0

### Minor Changes

- c8b96db: `generateIkiFromLayerSet` takes `options.patches`: the rig patch layer. A `displace` op adds a displacement to one existing keyform stop of a feature grid (`eyeWarp_L`/`_R`, `browWarp_L`/`_R`, `noseWarp`, `mouthWarp`) or of a mesh part's warp (`face`, `hair_front`, …), on the rig just generated. `region` is a rectangle in fractions of a role's rest layer box (origin top-left, y down); the target's points whose rest position lies inside take the whole of `by`, those within `falloff` of it a smooth share. `by` and `falloff` are in face widths, on screen axes (+dx right, +dy down). The ops are replayed after the parts and grids are built and before validation and the turn report, so the report describes the patched rig, and they sum in sorted order and round once, so op order never changes the model. The rest stop is refused (rest is the drawn art), and so is a part's by-design closure (`SHUT_BY` at 0, now exported), which the fold check exempts, and so is a part's `ParamAngleZ` or `ParamBodyAngleZ` stop (they roll its deformers, so a displacement there would leave the screen axes); `bodyWarp` and the matrix deformers are not targets. A refused op throws `PatchError` (`patches[i]…`) and rigs nothing. `options.onPatchesApplied` receives a `PatchReport` per op (`moved` of `of`, the grid columns and rows, `maxPx`). `RigPatch`, `PatchReport`, `PatchError` and `SHUT_BY` are exported.

  A rig without `patches` is byte-identical to before. No `.iki` format change.

## 0.24.1

### Patch Changes

- 9edc525: The READMEs name the plugin as a Claude Code / Codex plugin, `@ikijs/mcp`'s README shows how to register the server in Codex, and its npm keywords add `codex`. No code changes.
- Updated dependencies [9edc525]
  - @ikijs/format@0.8.1

## 0.24.0

### Minor Changes

- a9c9dac: `packAtlas(sources, padding?, maxSide?)` takes an optional `maxSide`: when the first shelf layout is taller than it (and not wider), the pack retries at every width from the widest padded crop up to `maxSide` and returns the first layout that fits, so a tall full body that fits at some width up to `maxSide`, in the packer's shelf order, packs instead of being refused. An invalid `maxSide` (non-finite or not positive) throws. Without `maxSide`, and for every set that packed before, the layout is identical.

  The arm draws cap, forearm, upper arm: the upper arm draws over the forearm, so a bent elbow's inside overlap shows the elbow row's edge rather than the forearm's cut rotated up the sleeve.

  The closed line is a smooth parabola from end to end, its sag — how far its centre dips below its two ends — capped at 0.10 of the opening's width, the drawn line's own arc included, so a deeply drawn opening closes into a gentle smile instead of a V. A kink drawn in the line (a V at its centre) closes away but for its offset from the line averaged over a few columns, which the cap counts in: a line whose bottom dips 10 rows in a V across a 60-column opening closes 6 px deep, its cap.

  This is a pre-1.0 change to the rig:
  - Re-rigging a full body with this release draws the forearm behind the upper arm. Busts have no arms and are unchanged.
  - Re-rigging a lip set changes its closed line's shape as well as its depth: it closes onto the parabola, so a drawn kink no longer survives shut. One whose closed curve sagged past the cap closes shallower — a line drawn deeper than the cap closes flatter than drawn — and its mouth anchor (the closed line's centre) moves with it, so the `mouthWarp` grid and the face's AngleX keys shift too: by up to about 5 px on a deep mouth (one that sagged 0.18 of its width), and by about 1 px on a mouth just past the cap (0.11). The parabola's ends sit on the line's bottom averaged over a few columns, so a line whose bottom steps at the opening's end columns (a wall a hand split left standing) moves its centre too, even under the cap: about 4 px shallower on a line stepping 3 and 6 px down at its two end columns.
  - An existing `.iki` keeps its baked keyforms and renders as it did (no engine change). Every legacy `mouth` / `mouth_open` rig is byte-identical.

## 0.23.0

### Minor Changes

- 8d1593d: A lip-set rig can carry teeth and a tongue: the optional layers `mouth_teeth` (riding the upper line) and `mouth_tongue` (riding the opening's bottom edge), clipped to `mouth_inner` and moving with their edge without deforming. Rigging throws on either without the lip set. Exports `LIP_INSIDE_ROLES`, `LipInsideRole` and `isLipInsideRole`.

  The closed line is shaped by hand. The upper line, and any interior or teeth tucked under it, is thinned to 0.7 of its height at every key (`UPPER_THIN`). The closed line's ends are tapered, and a drawn flick at an end is pulled in and thinned. The skin's overlap follows the thinned line, measured up from the closed line's bottom.

  API changes: `mouthFold` now returns `[dx, dy]` instead of a number; `mouthRestShift` takes the canvas pixel's `row` as well as its column, reads the mesh per triangle, and returns `undefined` outside the part's box; `Opening` gains `line(col)`.

  This is a pre-1.0 change to the rig: re-rigging the same lip-set layers with this release gives a different line, overlap and dead zone (the `MouthOpen` range with no slit) from the rig @ikijs/editor 0.22.0 wrote. An existing `.iki` keeps its baked keyforms and renders as it did (no engine change). Every legacy `mouth` / `mouth_open` rig is byte-identical.

## 0.22.0

### Minor Changes

- 877332e: Exports `mouthOpening`, `mouthFold`, `columnRuns`, `LIP_ROLES`, `LipRole`, `Opening` and `OpeningColumn`, so the composer's preview and `measure_layers` in `@ikijs/mcp` read the lip set's opening with the rig's own reader instead of a copy.

  The lip set closes on one smooth line. The upper line's closing travel is one cubic pinned to zero at the opening's two end columns and fitted per column to 0.4 of the interior's span (the share, picked by eye on bob's regenerated mouth against the legacy closed drawing), and the opening's end columns are mesh knots, so the closed mouth is one smooth line ending where the line was drawn. `mouthRestShift` is exported: a lip's rest translate per column as the mesh renders it, for the composer's preview.

  This is a pre-1.0 change to the rig: a lip set rigged by the released 0.21.0 closes on a different line from this release on. The fold's contract is unchanged, and the legacy `mouth` / `mouth_open` rigs are byte-identical.

## 0.21.0

### Minor Changes

- 443fe9a: New optional roles `mouth_inner`, `lip_lower` and `lip_upper`: a mouth drawn as a lip set, back to front, that folds open on `MouthOpen` the way the eyelid folds. `mouth_inner` is the interior with the opening's lower outline, `lip_lower` is the lower lip's skin, and `lip_upper` is the upper lip with its line. There is no closed drawing: closed is the lips meeting on one line, a seam 0.3 of the interior's height below its top, which also sets the closed line's curve. On open the lower outline folds with the interior, and the upper lip and the lower lip move per column on shared 4 px knots. `MouthForm` and the 1.2x widen run on one frame shared by the three parts, and the mouth anchor (head frame and solve) is the seam at the opening's centre column. `ROW_RUN_ROLES` gains the three roles, so the measurer records their row runs.

  `mouth` is no longer unconditionally required. A layer set needs `face`, `eye_L`, `eye_R`, and `mouth` or the complete lip set. A partial lip set, or a lip set mixed with `mouth` or `mouth_open`, is refused. This is a pre-1.0 change to the layer-set input: a layer set that names the lip roles needs this release, as an earlier `@ikijs/editor` refuses an unknown role. The `.iki` format is unchanged, and every layer set with `mouth` (with or without `mouth_open`) rigs byte-identically.

## 0.20.0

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

### Patch Changes

- Updated dependencies [e4a3dac]
  - @ikijs/format@0.8.0

## 0.19.0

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

### Patch Changes

- Updated dependencies [81c6e64]
  - @ikijs/format@0.7.0

## 0.18.0

### Minor Changes

- 9e5f930: The art pipeline learns a full body: a taller canvas and one mirrored arm.
  - `@ikijs/mcp`: `compose_layers_from_parts` takes an optional even
    `canvasHeight` (1100..4096, default 1100 — the output is byte-identical
    without it); the canvas grows downward, so every part keeps its place. One
    `arm.png` (the arm on the screen left) composes into `arm_R` as drawn and a
    mirrored `arm_L`, hung on the body box's shoulder corners by the rig's own
    pivot rule unless `layout.arm_L` / `layout.arm_R` place them; an arm needs
    `body.png`. `measure_layers` warns of feet cut by a tall canvas's bottom and
    of an arm whose shoulder cap does not reach under the torso's edge, and skips
    every `preview*.png`. `auto_rig_from_layers` decodes up to 128 Mi px and
    embeds an atlas up to 12 MiB.
  - `@ikijs/editor`: `armGeometry` and `ArmGeometry` are exported.

  **An atlas page over 4096 px on either side is now refused**, even where the
  old area check accepted it. `IKI_FORMAT_VERSION` and the `.iki` format are
  unchanged.

## 0.17.0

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

### Patch Changes

- Updated dependencies [1f7b83f]
  - @ikijs/format@0.6.0

## 0.16.1

### Patch Changes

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

- Updated dependencies [d870f84]
  - @ikijs/format@0.5.0

## 0.16.0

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

### Patch Changes

- Updated dependencies [7a81d9a]
  - @ikijs/format@0.4.0

## 0.15.0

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

### Patch Changes

- Updated dependencies [5ebfc15]
- Updated dependencies [0ed051c]
  - @ikijs/format@0.3.0

## 0.14.0

### Minor Changes

- af00e40: New optional roles `lash_lower_L` / `lash_lower_R`: an eye's lower lid, its dark line and lashes, drawn over the iris so it covers the iris's bottom edge the way a drawn eye does. It rides its eye's warp grid and folds onto the same crease as the eye white on the blink, so it keeps to the white's lower edge and closes into the seam under the upper lash. A layer set without these roles rigs exactly as before. A layer set that names them needs this release: an earlier `@ikijs/editor` refuses an unknown role.

## 0.13.0

### Minor Changes

- 037505c: **Every model rigged from this release moves by new amounts: it turns, nods, rolls, blinks, gazes, opens its mouth, raises its brows, breathes and sways by the auto-rig's new defaults.** Models rigged earlier are untouched until they are rigged again, and the `.iki` format does not change.

  The defaults are now our own values, picked by eye on our own characters in a blind comparison (`AUTO-RIG.md` has the values and how they were picked), replacing the previous defaults, which had been measured on third-party sample models. `profile.ts` derives what each region does from a short list of them (`PROFILE_VALUES`, `deriveProfile`); the rules — a turn is parallax, the nose leads most, the neck and the torso stay — are unchanged.
  - The face plate keeps its width on the turn, the mouth stays level, and the eyes keep their height on the nod; the brows sit at the eyes' depth, and the near ear rides the head.
  - The roll is 14° at AngleZ ±30 (was 10°), and the brows raise and lower further.
  - The head unit `hh` is now exactly the eye row → the chin tip.
  - `RigStyle`'s defaults: `hairFollow` 1 (was 1.1), `blink` 0.6 (was 0.58). The knobs and their accepted ranges do not change; `AUTO-RIG.md` lists the ranges that read well.
  - `DEFAULT_TURN_TARGETS` is now `{ eyeShift: 0.23, farEyeRatio: 0.73, silhouetteRatio: 1 }` (was 0.22 / 0.78 / 1).

## 0.12.2

### Patch Changes

- 41d5dc4: **A model rigged from this release moves differently on the head turn in two cases: its front hair's cap, when its hair layers carry `rowRuns` (as the layer measurer gives them) and the bound bites, and its far ear, when its plate paints ear islands.** Models rigged earlier are untouched until they are rigged again, and the `.iki` format does not change. A layer set without `rowRuns` keeps its front hair, and a plate without ear islands keeps its face.
  - **The cap.** On the front hair's cap (the rows above the far eye's), the turn never carries the outer edge further outside the back hair painted behind it than the nod alone puts it. That holds at every angle of the turn, the nod and the roll (the hair's sway springs are not bounded). The cap follows less than before where that back hair reaches less, and where the nod alone keeps the cap inside the back hair, it now never leaves it. The nod's own motion is unchanged. Rows the nod alone already shows outside the back hair, and rows whose back hair does not paint just inside their edge, are exempt; see AUTO-RIG.md. Below the cap the front hair moves as before.
  - **The far ear.** It narrows to 0.83 of its width at ±30 where the head leaves it room, while its outer edge keeps its lag; where the room runs out (as at a clamped fit's limit) it narrows less, and it never widens. Where a fitted turn would narrow a head too far to cover the far ear's slide, the turn solve narrows it only as far as the head still covers it, and reports the limit as clamped.

## 0.12.1

### Patch Changes

- 1d2834e: The npm descriptions, keywords and READMEs now lead with what Iki is: the open Live2D alternative that AI can build — free and MIT-licensed, with an open `.iki` format and a Claude Code plugin that draws and rigs characters. No code changes.
- Updated dependencies [1d2834e]
  - @ikijs/format@0.2.1

## 0.12.0

### Minor Changes

- 09ab7bd: **Every model rigged from this release with a `hair_front` turns its front hair's crown differently wherever the layer measurer gives the hair layers' runs.** Models rigged earlier are untouched until they are rigged again, the `.iki` format does not change, and a layer set whose hair layers carry no `rowRuns` rigs exactly as before (one with hair runs but none for the face falls back to the face's crop box).
  - `createLayerSetMeasurer` now records `rowRuns` for the face as well as the hair layers.
  - On the head turn, the front hair's crown rides with the face as far as back hair is painted behind its edges and its gaps, at every angle of the turn and across the nod, with no crown row riding further than the one under it. It never rides where the face lies behind a gap, so no skin is bared. Elsewhere it eases to the back hair's motion as before.
  - The cap's outline turns with the face only where the back hair reaches past the front hair's edge by the cap's motion relative to it — about 0.16 hh, more on the crown's rows. A front hair drawn about face-wide over a back hair of the hairstyle's natural size leaves that room; a front hair as wide as the whole hairstyle holds its outline still.

## 0.11.0

### Minor Changes

- 40592b7: **Every model rigged from this release with a `hair_front` moves its front hair differently.** Its cap's top now rises with the face looking up. Where the layer measurer gives the hair layers' opaque runs, its outer edge also rides with the face on the turn, and its top slides with the face on the nod, as far as back hair is painted behind them. Models rigged earlier are untouched until they are rigged again, and the `.iki` format does not change.
  - `createLayerSetMeasurer` records `LayerInput.rowRuns` for `hair_front` and `hair_back`: each crop row's opaque runs (alpha ≥ 128) as canvas columns. It is a new optional field, validated like `rowHalfWidths`. A layer set without it keeps today's turn and down-nod; only the up-nod change applies.
  - **Turn.** On each row, the front hair's outer edge rides with the face only as far as the back hair's connected run behind that edge reaches, at every angle of the turn, up to the front hair's own follow there (over the far eye, as far as that eye's corner goes). A row nothing covers keeps the hold the profile's `outlineFollow` gives.
  - **Nod.** The cap's top slides with the face as one value for the whole cap: up to 0.174 hh looking down and 0.035 hh looking up. The down value is capped so that no crown column bares more than 0.01 hh of rows the back hair leaves empty, beyond what the back hair's own 0.025 nod already bares. A back hair that falls short of the cap's top near the crown, such as at a parting dip, holds the slide near 0.025; one drawn up past the front hair's top earns the full slide.

## 0.10.1

### Patch Changes

- ffe678a: **Every model rigged from this release on differs in the face plate's ear and jaw mesh and keyforms, and models rigged earlier are untouched until they are rigged again.** There is no `.iki` format change.

  Two seams at the ±30° turn are fixed in the auto-rig:
  - The near ear widens from the head's edge instead of sliding out from under it. Its root rides the head, the 0.87 lag applies at the ear's widest reach, and the far ear is unchanged. The ear island's tucked copy of the cheek's outline no longer shows as a doubled cheek outline and a pale notch.
  - The chin's shade band thins to nothing where the full turn would carry its end past the neck's outline, so at ±30° the far side no longer drags an unlined neck-toned wedge past the neck. A dark cast shadow drawn beyond that reach stays on the neck.

## 0.10.0

### Minor Changes

- 7a9b3c0: **Every model rigged from this release on turns, nods, rolls, blinks and
  sways differently, and models rigged earlier are untouched until they are
  rigged again.** The auto-rig (`generateIkiFromLayerSet`, and so
  `auto_rig_from_layers`) is rewritten to the parallax model described in
  [`packages/editor/AUTO-RIG.md`](packages/editor/AUTO-RIG.md). There is no
  `.iki` format change.

  What moves:
  - The parallax turn: the face plate translates, the chin and features lead
    it, the front hair rides the face and holds the outline it draws, and the
    back hair counter-drifts.
  - The face layer's neck and ears become islands: the neck stays, the chin's
    shade slides over it, and the ears lag.
  - AngleZ rolls the head about 10° around the chin.
  - `body` only breathes; it no longer takes AngleX.
  - Gaze, blink, mouth, brow, breath and sway amplitudes come from the profile.

  Model structure a host may notice: `faceWarp` and `blushWarp_L/R` are no
  longer emitted. The face, blush and both hair layers carry their own
  AngleX/AngleY keyforms under `headDeformer`. `eyeWarp_L/R`, `browWarp_L/R`,
  `noseWarp` and `mouthWarp` remain. Turn and nod keyforms sit at 0 and ±30
  only.

  API changes:
  - `DEFAULT_TURN_TARGETS.farEyeRatio` goes from 0.67 to 0.78. `eyeShift` 0.22
    and `silhouetteRatio` 1 are unchanged. With no `turnTargets`, the rig
    renders the profile, and the report says what the cues read.
  - A passed `eyeShift` is fitted by the turn's amount, up to 3×, so a small
    one is fitted rather than refused. The "every silhouetteRatio in
    [0.5, 1.5]" refusal is gone.
  - `clamped` names the turn (passed, or the profile's own) where the art's
    room cut it, and a profile `noseShift` / `mouthShift` past its room.
  - `strandEdges` without `hair_front` now throws `TurnTargetError`.
  - `TurnSolveReport.radius` and `depths` keep their fields, with new meanings
    documented on the types.

  Input changes (0.x, so no bump, but a call that worked before can now be
  refused):
  - Signed `eyeShift` / `noseShift` / `mouthShift` are still accepted, as
    before; the magnitude is used.
  - A face layer under 24 px is refused, naming the file.
  - An unknown `style` or `turnTargets` key is refused, and so is a `style` or
    `turnTargets` that is not a plain object. In `@ikijs/mcp`, `autoRigFromLayers`
    returns all of these, and a `turnTargets.headHalfWidth` (which the tool
    measures off the layers), as an `INVALID` result instead of dropping them or
    rigging on the defaults. Over MCP, the tool's input schema still rejects a
    non-object before the tool runs, which the SDK answers with an `isError`
    "Input validation error" result.
  - `parseLayerRoles` keeps its name normalisation; directory prefixes are
    still not accepted.

  New API:
  - `options.style` and the exported `RigStyle`: six knobs (`turn`,
    `featureLead`, `hairFollow`, `outlineFollow`, `blink`, `sway`) with
    defaults and ranges. A knob out of range throws `TurnTargetError` naming
    `style.<knob>`. `style.turn` is ignored under a caller `eyeShift`.
  - `LayerInput.jawRows`, measured by `createLayerSetMeasurer`.
  - `@ikijs/mcp`: the `style` input on `auto_rig_from_layers`, and the
    rewritten tool text. The result shape is unchanged.

  The playground hero was re-rigged as an example.

## 0.9.0

### Minor Changes

- 1220ac5: `@ikijs/editor` now exports `createLayerSetMeasurer`, along with `RgbaLayer`,
  `LayerSetMeasurer` and `LayerSetMeasurement`, and the seven pixel rules it
  shares with `@ikijs/mcp`'s other tools — `ALPHA_OPAQUE`, `HEAD_BAND`,
  `SPECK_CORE_FRACTION`, `denseCoreOf`, `isSpeckCore`, `foregroundSpan` and
  `headHalfOf` — moved from `@ikijs/mcp`, where they lived beside the
  pre-rig measurement they were tuned for.

  `auto_rig_from_layers` now measures through it instead of its own inline
  steps, with unchanged results: the playground hero re-rigs byte-identical,
  and its turn report is unchanged. `measure-turn.ts` re-exports the moved
  rules, so `compose_layers_from_parts`, `measure_layers` and mcp's own tests
  keep importing them from the same place. This release raises mcp's
  `@ikijs/editor` dependency to `^0.9.0`.

  The editor example app's layer import now measures its layers the same
  way, through the same accumulator, so a model it builds and one
  `auto_rig_from_layers` builds from the same layers rig identically.

  No `.iki` format change.

## 0.8.1

### Patch Changes

- ec2bec2: Models rigged from this release turn differently in two places; a model
  already rigged is untouched until it is rigged again.

  `mouthWarp` gains columns over the mouth drawings' own extent, capping each
  cell there at 32 px, whenever a cell was wider — its outer columns, tilt and
  width are unchanged. A cell 133.8 px wide let a mouth's chord miss the
  jaw-tapered turn surface it should sit on, drawing the mouth toward the near
  side; the hero's grid goes from 5×5 to 9×5 nodes (`describe_iki` now reports
  `gridX` 8 for it), its worst mouth-vertex miss on the turn falls from 5.29 to
  0.22 model px at ±30 and from 2.74 to 0.11 at ±15, and its far/near
  half-widths at ±30 go from 26.7/39.8 to 31.3/35.1 px (the surface's own
  31.45/34.98). Wherever the two mouth drawings share a
  centre x the turn cues are unchanged.

  With a face row profile — which every `auto_rig_from_layers` rig measures —
  bangs hanging below the face's widest row now hold as that row does, instead
  of reading their own (jaw-tapered) row. A side lock that follows the jaw
  below that row no longer creases there: the hero's crease at ±30 falls from
  ≈12° to 0.3°, and its below-chin slide moves from −35/+36 to −64/+64 render
  px at −30/+30. Hair below the chin or on the chest now follows the head as
  the widest row does, and a lock that hugs the jaw no longer rides it below
  the widest row (up to ≈12 px of drift at ±30 on a test fixture; nothing on
  the hero, whose locks keep ≥ 72 px of margin there). The hero's turn cues:
  eyeShift 0.1803 → 0.1829 (farEyeRatio 0.670 and silhouetteRatio 1.000
  unchanged), the solve's radius 351.40 → 352.03.

  No public API and no `.iki` format change.

  `@ikijs/mcp`'s `auto_rig_from_layers` rigs with both fixes, since this
  release raises its `@ikijs/editor` floor to `^0.8.1`.

## 0.8.0

### Minor Changes

- a136de4: Every model rigged from this release with a `nose` layer turns its nose
  differently: at full turn the nose tilts 6° about its bridge top, tip toward
  the far side, and foreshortens as the face does at its own rest position — the
  mouth's rule since 0.7. Already-rigged models are untouched; they change only
  when they are rigged again.

  The optional `LayerInput.denseCore` — the tight box of the layer's pixels at
  alpha ≥ 128 — becomes the nose's landmark and pivot; the crop stands in when it is
  absent.

  Unchanged: `DEFAULT_TURN_TARGETS`, `TurnSolveReport`'s fields, the iris–strand
  bound, the mouth, and every render at AngleX 0.

  `compose_layers_from_parts` now sizes and places the nose by its dense core
  instead of its trimmed crop. `layout.nose.w`/`h` size the core (default 40 px
  wide), and `cx`/`cy` place its centre; with `cy` omitted, the tip lands 0.86 of
  the way from the eye row to the mouth. A LAYOUT TUNED AGAINST 0.10 MOVES ITS
  NOSE.

  `auto_rig_from_layers` hands the nose's dense core to the rig and reports it
  as `noseCore`. With `quantizeColors`, the nose lands on a second, lossless
  atlas page instead of the shared quantized one: the model carries two
  `textures`, and `atlasBytes` counts both. The nose's own lossless page adds a
  content-dependent amount to the model's size, since removing the nose from
  page 0 also changes how that page re-quantizes — on the playground hero the
  split model came to 1.28MB, about the same as the all-quantized 1.29MB and
  well under the 3.18MB lossless model. Because the 256-colour page is now
  chosen without the nose, the other parts' edge pixels can shift slightly
  against a 0.10 rig of the same layers.

  On the playground hero (before → after): the nose depth moves 0.1679 →
  0.1442, with `noseCore` measuring {x 530, y 549, w 39, h 63}; the tilt against
  the untilted rig reads −6.2° at AngleX −30 and +6.0° at +30; the nose's
  feather-ring rim metric reads 0.181 against a lossless render, where an
  all-quantized atlas reads 2.819; and the model grows from 1 276 713 to
  1 279 354 bytes for its second page. The turn report's other fields — radius
  351.397, holdBase 262, eye/mouth depths 0.0928/0.1363, achieved
  eyeShift/farEyeRatio/silhouetteRatio 0.1803/0.670/1.000, `clamped:
["eyeShift"]`, headEdges and strandEdges — and the eye and silhouette cues at
  ±30 are unchanged.

## 0.7.0

### Minor Changes

- 75dae0c: Every model rigged from this release turns its mouth differently, and its eyes
  too wherever `strandEdges` is passed; already-rigged models are untouched.

  The mouth now slides across the face by its solved depth but foreshortens as
  the face does at its own rest position (≈ cos 30° on the face axis, since it
  sits centred there), and tilts up to 5° near end down at full turn — a style
  prior read off the 3/4 reference, since `measure_turn_reference` reads no
  mouth.

  A new option, `generateIkiFromLayerSet`'s `options.strandEdges` (type
  `IrisStrand`), gives each side's iris span and the bangs' side strand as real
  pixel edges on the iris row. When present, the turn keeps the far iris from
  sliding any further under that strand than it is painted — best effort, never
  a refusal: the fit prefers radii where some eye depth holds the bound, and
  where none does (including a fringe spanning the face, `runFace: null`) the
  rig is still built with the eyes' depth at 0. The new
  `TurnSolveReport.strandOverlap` (`StrandOverlap = { deg, px, hh, restPx, held }`)
  reports, per side, how much of the far iris the bangs cover at its worst stop
  in px and head half-widths, next to the painted coverage at rest, and whether
  the bound held. The option is always validated when passed, but has no effect
  on the rig without a `nose` layer — only the turn solve reads it.

  A CALLER `eyeShift` past the room the art leaves the far eye — the face
  plate's edge, or now the strand — is CLAMPED and listed in `clamped`, exactly
  like a defaulted one, where an earlier 0.x release refused it with
  `TurnTargetError`: THIS CHANGES WHICH MEASURED TARGETS RIG. Still refused: a
  caller `eyeShift` below the slide the face's own turn already gives the eyes,
  every other field (`farEyeRatio`, `silhouetteRatio`, `noseShift`,
  `mouthShift`, `headHalfWidth`), and `resolveTurnTargets`'s own range checks. A
  caller shift also no longer steers which radius the far/near ratio is fitted
  at — the radius is fitted across the same radii a defaulted shift allows, and
  the shift is cut to that radius's own room only where it has to be.

  Follow-on: the derived nose and mouth shares follow the lower achieved eye
  shift, and a refitted radius moves the bangs' lead. Unchanged:
  `TurnSolveReport`'s existing fields, `DEFAULT_TURN_TARGETS`, and the rest,
  nod, tilt, blink, mouth-open and sway renders.

  On the playground hero (before → after): the report reads eyeShift 0.22
  unclamped → 0.180 clamped (`clamped: ["eyeShift"]`) on a 360.99 → 351.40 px
  radius; a −30° render reads farEyeRatio / eyeShift / silhouetteRatio 0.591 /
  −0.210 / 1.000 → 0.658 / −0.176 / 1.002, and a +30° render 0.658 / +0.209 /
  1.000 → 0.640 / +0.168 / 1.000 (declared, not a regression: whole-pixel
  rounding, the turned far/near iris is 48/74 px on both sides, and the rest
  widths differ by 1 px that a wisp hides). The far iris's coverage moves from
  all hair covering 20.6% / 10.1% of it at −30° / +30° to the strand alone
  covering 0.15% / 0%; thin wisps still cross the iris edge, covering 8.4% /
  3.3% counting all hair. The mouth at −30° now spans ×0.853 of its rest width
  (was ×0.76) and tilts 3.6° near end down measured against its own rest line
  (5.0° at +30°; was −1.1°). The model's size moves from 1 274 307 to
  1 276 713 bytes. Rest, tilt, blink, mouth-open, sway and nod renders are
  pixel-identical.

  `auto_rig_from_layers` now measures each iris's opaque span and the bangs run
  it would slide under on the iris's own row, hands them to the generator as
  `strandEdges`, and returns them in the result. A bangs-covered iris is measured,
  not dropped — except that a `hair_front` run narrower than half of that iris's
  painted width on the row is treated as hair detail and skipped — a
  thin wisp crossing the iris on the turn is intended, not the strand meant to
  hold it clear — and the run taken is the next wide one. Its `turn` report now
  carries `strandOverlap` through, and a passed `eyeShift` past the art's room
  comes back clamped in `turn.clamped` instead of `INVALID`.

## 0.6.0

### Minor Changes

- 3ea8080: Every model rigged from this release on turns differently: the head no longer
  turns on one grid. The face plate and each feature family ride a warp deformer
  of their own under `headDeformer` — `faceWarp` keeps its id and carries the
  plate alone, and the features get `eyeWarp_L/R`, `mouthWarp`, `noseWarp`,
  `browWarp_L/R` and `blushWarp_L/R` — every one of them baked from the same head
  surface at its own grid's resolution, so each part bends where it actually is
  instead of on the chords of a lattice sized for the whole head. Already-rigged
  models are untouched; they change only when they are rigged again.

  Each family's solved depth is grid geometry now rather than an `AngleX`
  translate on its parts (`bodyDeformer`'s is the model's only turn binding
  left), and the solve reads every cue — the eye pair's shift, the far eye's
  foreshortening, the silhouette — through the very grid and mesh those parts
  render with, so `onTurnSolved` reports the landings the engine will compute
  rather than those of a surface the parts only approximately sit on.
  `hair_front` comes off the shared grid entirely: it rides the head on its own
  per-vertex hold, lead and nod warps.

  Three renders move with the carrier, all of them declared. The nod is the same
  cylinder, sampled where each part is instead of on a six-row grid's chords, so
  the nod RENDER MOVES by that grid's chord error — on the playground hero ≈ 4–5
  px at the bangs' crown and tips and ≈ 2 px at the plate's top and chin rows.
  The far eye's rendered width ratio moves by about one pixel of iris for the
  same reason, the per-vertex eye grid replacing the shared grid's chord: the
  hero's -30° render reads farEyeRatio 0.591 where it read 0.579, toward the 0.67
  the reference measures rather than away from it. And bang tips swayed past the
  old shared grid's edge are no longer clamped flat, because the bangs bind to no
  grid at all now.

  A rig with no `nose` layer has no feature slide to fit and so no solve behind
  its cylinder; it falls back to a radius read off the turn lattice, and that
  lattice is the group grids' own reach now rather than the union of every turn
  layer's extent. The bangs no longer widen it, so a nose-less layer set turns on
  a tighter cylinder than 0.5 gave it.

  The new optional `LayerInput.rowHalfWidths` — one entry per crop row, half that
  row's opaque span in canvas px — gives the FACE plate a radius that varies by
  row and a small swing at the chin, so a jaw narrower than the cheekbones turns
  in rather than sweeping around the cylinder the eyes turn on; absent, the plate
  turns on the one constant radius it always did. `@ikijs/mcp` measures it: for
  the face layer only, `auto_rig_from_layers` hands the generator the per-row
  opaque half-widths it already decodes. Its schema, its arguments and its result
  are unchanged, and it inherits the editor's new turn.

  What stays: `TurnSolveReport` and `onTurnSolved` keep their shape,
  `DEFAULT_TURN_TARGETS` its values, `hair_back` static through the turn, and the
  tilt, the blink, the mouth and the rest-pose sway render as they did. On the
  playground hero the report reads eyeShift 0.2200 / farEyeRatio 0.670 /
  silhouetteRatio 1.000 on a 361 px radius — the eye shift reaching the default
  target now instead of clamping just under it — and a render of that rig at -30°
  measures farEyeRatio 0.591, eyeShift -0.210 and the silhouette holding at
  1.000, with the near jaw in and the chin ≈ 17–18 px toward the near side over a
  cranium that does not move. The extra grids cost bytes: the hero's model goes
  1.09 MB → 1.27 MB.

## 0.5.0

### Minor Changes

- 2941ff6: Every model rigged from this release on turns differently: the head no longer
  travels sideways as a block. The hair silhouette holds still and everything
  inside it moves — the face plate foreshortens and slides, and its features and
  the bangs slide with it — which is what the 30° reference the turn is fitted to
  actually shows, and what a real head does. Already-rigged models are untouched;
  they change only when they are rigged again.

  That travel now rides the face warp's own turn map instead of the head's rigid
  translate, so only the parts on that grid carry it — the turn bake and the
  column map the silhouette hold is built on both take it as an input, and the
  head deformer has no turn translate left. It is a fraction of the face plate's
  own half-width rather than a fixed number of pixels, so it scales with the
  character, and when `turnTargets.headHalfWidth` was measured the solve caps it
  to the room the held silhouette actually has on the side the face slides toward
  — each side's own room, when `options.headEdges` measured a shell that does not
  sit centred on the face. `hair_back` goes static on the
  turn to BE that silhouette: its depth counter-shift and its turn bend and bulge
  are gone, and it holds the head's outline while the face slides inside it. Its
  nod tuck and the hair-sway warps are unchanged, and the torso still follows the
  turn at its own light share of the travel.

  A face that moves against a silhouette that does not reaches those cues far
  better, so `turnTargets.eyeShift` now reaches much further than it could: on the
  playground hero the eye pair lands at -0.22 head half-widths at -30°, the cue
  the reference measures, where the rig that shipped before clamped at -0.10. Two
  things follow for a caller fitting its own targets. The floor under the shift
  cues is that slide rather than the bend's own drift, so a target asking for LESS
  shift than the slide already produces is out of reach the same way one asking
  for more than the plate allows is. And `turnTargets.silhouetteRatio` is now a
  measurement of the RENDER — the outermost edge on each side, which is the static
  hair shell wherever that shell owns it — rather than of the destination the
  bangs' hold is sent to. The two are different numbers whenever a part that does
  not move with the hold draws an edge, or the bangs' own turn lead carries the
  edge that does, so the solve FITS the hold until a render of the rig measures
  the ratio asked for, defaulted and measured alike: the rigs this ships hold a
  silhouette a reference can check rather than one only the hold's own
  destinations agree with. A measured ratio the layer set cannot render is
  refused, and the refusal message names the ratios a render of it can show
  (`attainable a…b`), both ends included and both inside the range the field
  itself accepts — with an explicit refusal of its own when nothing inside that
  range renders at all. A DEFAULTED one is never refused: it is fitted where it can be, and cut to
  the nearest ratio a render can show where it cannot, which `onTurnSolved`
  reports in `clamped`. The playground hero holds its silhouette exactly now,
  where the rig that shipped before measured 0.977 and said nothing.

  The head-turn report keeps its shape and `auto_rig_from_layers` takes the same
  arguments, so `@ikijs/mcp` has no release of its own here. The plugin's role
  text and its version bump ride this change's own commits (it is not an npm
  package), and the playground hero was re-rigged as an example.

- fa07593: The head-turn cylinder's radius is an explicit input to the face-warp bake and
  to the depth-parallax unit, instead of being re-derived from how far the warp
  grid happens to reach. The bend is bounded with it, so columns the radius
  cannot carry follow the silhouette rigidly rather than folding. Internal to
  auto-rig generation: the generated rig passes the radius it derived before, so
  that refactor on its own leaves rigged models unchanged.

  Auto-rigged front hair now holds the head's silhouette through that turn. The
  bangs carry a per-vertex warp that inverts the face grid's own column map, so
  the side strands keep their rest outline — as far out as the turned grid
  reaches — while the plate beneath them foreshortens, instead of the whole head
  narrowing with it. Rigs generated from now on carry the extra warp on
  hair_front; already-rigged models change only when they are rigged again.

  The head turn is now solved from a measured 30° reference instead of tuned
  constants. `generateIkiFromLayerSet` takes `options.turnTargets` — how far the
  eye pair slides, how much the far eye foreshortens, how much the silhouette
  narrows, and the head's measured half-width — and fits the cylinder's radius
  and every feature's depth to them on the same column map the rig renders with,
  defaulting to `DEFAULT_TURN_TARGETS` (a 3/4 portrait's own cues). The slide is
  bounded by the face plate — a feature past the contour is drawn over the side
  hair, which bends with the plate and swallows it — and by the held silhouette.
  A target the CALLER passed that the layer set cannot reach throws, naming the
  field and the range it could have had; one that came from the defaults is
  clamped to what the layer set can do, so a rig is always produced. Rigs
  generated from now on turn to those cues; already-rigged models change only
  when they are rigged again.

## 0.4.0

### Minor Changes

- a92c107: Auto-rigged facial features slide across the face on the head turn and nod
  (depth parallax) whenever the layer set has a `nose` role. The face contour
  rides the pinned cylinder bake as before — its silhouette stays put and only
  foreshortens — but the eye stack, lashes, brows, both mouths, blush and the
  nose each carry an `AngleX` `translateX` and an `AngleY` `translateY` binding
  worth their `FEATURE_DEPTH` share of the bulk slide the bake pins out: the
  nose 0.08 of the cylinder radius, everything else 0.04 — so the nose leads
  and the features slide across the contour, which only foreshortens. The
  shares are deliberately small: the contour does not turn, so a 3/4 view's
  feature layout at the 30° stop read as features sliding on a plate. The bangs
  slide with the brows on the nod at the same depth; their turn lead is
  unchanged. Without a `nose` layer nothing
  slides: a nose painted into the face plate that stays put while the eyes and
  mouth move reads worse than no parallax (a blind review ranked it below the
  static rig), and `@ikijs/mcp`'s composer now cuts the nose out of the face so
  generated characters get the layer. The rest pose is unchanged (the bindings
  are symmetric about zero). The nod unit is now `headNodParallaxUnit` — the
  bulk pinned at the nod's own half-angle bend — instead of a turn-sized scale;
  `hair_back`'s nod follow is converted to it and moves the same pixels. Rigs
  are regenerated, not migrated.

## 0.3.1

### Patch Changes

- bc8156b: The back hair (`hair_back`) now keys its turn bend at the same five stops as the
  face (`HEAD_TURN_STOPS`, 15° apart) instead of ±30 only, and its far side now
  moves linearly with the angle. On the near side the bend is the same sin-based
  cylinder the face uses, sampled analytically at every stop: with three stops the
  engine's linear blend diverged from it by 12.5 model units at the near outer
  column at half turn, where the face's five stops keep it under 4 model units —
  at 15° the two silhouettes disagreed. The far side instead takes the chord of
  its own ±30 keyform, because a cylinder's far column wraps back past ~12° and,
  net of the bulge, the far edge moved 52 model units through the first 15° and
  only 24 through the second: it swung out and then stalled, where it should swing
  out at one speed (now 38 and 38). The ±30 keyforms, the rest keyform and the
  far-side bulge ramp are unchanged at every angle. Rigs are regenerated, not
  migrated.

## 0.3.0

### Minor Changes

- 28049af: The torso (`body`) now rides a `bodyDeformer` that follows the turn at 30 % of
  the head's travel and its breath bob at half amplitude — no more shoulders bolted
  to the canvas while the head breathes; the head's own motion is unchanged
  (sibling deformers, as in the hand-authored sample). Turn/nod bakes key
  at 15° stops (five per axis): the engine blends linearly between stops and
  the cylinder bend is sin-based, so the old ±30-only lattice over-bent the
  far columns by up to 15 px at 15° on the hero — now under 4 px at any
  angle. Meshes are
  sized to their art (`meshCellsFor`: 64 px cells, 4–8 per axis) and the
  face-warp grid is 6×6, so the bend renders as a curve instead of ~4
  facets across the head. Rigs are regenerated, not migrated: an existing
  `.iki` is untouched until re-rigged.

### Patch Changes

- b21b048: Auto-rigged bangs (`hair_front`) lead the head turn from their tips, not their
  crown: the depth lead is now a root-pinned warp instead of a rigid translate,
  so the crown no longer runs ahead of the back hair on a turn and the far-side
  strands slide far less across the cheek. Rigs are regenerated, not migrated.
- c6825c4: Auto-rigged heads no longer roll with the turn. The ±6° "lean into the turn"
  on `AngleX`, inherited from the hand-authored sample, rotated the whole head
  about the neck pivot — which sits about a head below the crown — so on every
  turn the top of the head swung far further than the chin and read as lunging
  ahead of the face. The turn is now a pure yaw (translate + face warp); roll is
  `AngleZ`'s alone.

## 0.2.1

### Patch Changes

- 8b32275: Keep the bangs' sway inside the face-warp grid. `hair_front`'s vertices are
  swayed and parallax-shifted before they bind to the grid, and past its edge
  they clamp to the edge column, flattening the tips into a line on a wide
  fringe or a hard turn. The swing is now capped so one hair spring at its peak
  stays inside; layouts with normal headroom are unchanged. The head-turn bakes
  also take their cylinder radius from the grid's reach about the axis rather
  than its outer columns, so the no-fold guarantee no longer assumes a grid
  symmetric about the face.

## 0.2.0

### Minor Changes

- f16b7c1: Auto-rigged models can now nod. `generateIkiFromLayerSet` declares
  `ParamAngleY` and drives `faceWarp` with one 2D grid warp over AngleX × AngleY
  (the new exported `bakeHeadTurnGridWarp2DCentered`), so the face foreshortens
  vertically as the head pitches; `headDeformer` gains a symmetric `AngleY`
  `translateY`, and `hair_back` an `AngleY` `translateY` that keeps its crown
  tucked under the bent front hair. The AngleY = 0 row of the 2D bake is exactly
  the old 1D turn bake, so the head turn is unchanged, and the rest pose renders
  identically.

  The nod is deliberately gentler than the turn (`NOD_BEND` = 0.5): the face-warp
  grid reaches the hair crown, where a full 30° bend dropped the bangs ~140px and
  exposed the rigid back hair above them as a second silhouette.

  `bindingsForRole` takes a new `parallaxUnitY` option alongside `parallaxUnit`.

  Because a warp deformer carries either `warps` or `warp2d`, auto-rigged models
  now emit `warp2d` and no `warps`. Anything that reads `faceWarp.warps[0]`
  directly — the example editor's grid-keyform drag authoring and its grid
  overlay — sees no 1D warp on these models until it learns `warp2d`; the engine
  plays them unchanged.

- fe37018: Add a `mouth_open` role so a rigged mouth can actually open.

  With only a closed-mouth drawing, mouth-open was `scaleY` 0..3 on art that is
  typically a ~15px-tall line. Stretching it four times over produces a blurred
  band, not an open mouth — fine for a portrait, useless for lip-sync.

  A layer set that also supplies `mouth_open` now cross-fades the two drawings on
  `ParamMouthOpenY` through the `opacity` channel, which the format and engine
  already supported, and the closed mouth is no longer stretched. `MouthForm`
  still drives `scaleX` on whichever drawing is showing.

  Layer sets without a `mouth_open` layer keep the stretch and produce exactly the
  model they did before.

- cda1b78: Add a `body` role to the auto-rigger for a character's torso.

  Every existing role hangs from either `faceWarp` or `headDeformer`, and
  `headDeformer` rotates the whole head about the neck pivot — so there was no way
  to rig shoulders that stay put while the head turns, and a generated character
  read as a floating head. `body` is the one role attached to no deformer at all:
  it is emitted as a static quad with `part.deformer` omitted, drawn over
  `hair_back` and under `face`.

  `RoleSpec.deformer` widens to `"faceWarp" | "headDeformer" | "none"`.
  `auto_rig_from_layers` accepts `body.png` in its layer set as a result.

  A layer set without a `body` produces exactly the model it did before.

- 99e4d4c: Auto-rig the head turn with depth parallax. `hair_front` and `hair_back` no
  longer track the face plane exactly: each gets an `AngleX` `translateX` sized by
  its depth from the head cylinder's axis, so the bangs lead the face and the back
  hair follows it at a distance. The back hair also bends on the turn through its
  own part warp (`bakeHairBackTurnWarp`, exported): the near side tucks behind the
  face at a far flatter radius than the face's, and the far side bulges out as
  the hair volume hidden behind it swings into view.
  Without these both layers were glued flat to the face and a turn read as a
  cutout sliding sideways.

  Adds the exported `headTurnParallaxUnit(gridHalfWidth)`, the shared unit both the
  warp bake and the hair bindings derive from. `bindingsForRole` takes it through a
  new `parallaxUnit` option and emits no parallax without it, so existing callers
  are unaffected.

  Also fixes a latent bug this surfaced: parts with no mesh dropped their bindings
  during assembly. Only `hair_back` and `body` take that path and neither had any
  until now, so no released model changed.

- 5cbf157: Pin the cylinder axis in the head-turn warp bake.

  Rotating a cylinder slides its whole visible surface sideways by
  `RADIUS * sin(theta)` on top of foreshortening it — 170px on a 430px-wide face
  at 30 degrees. That bulk slide is what pushed a generated head off its
  shoulders, dragged the neck with it, and left the back hair trailing as a
  separate mass; the foreshortening on its own is what reads as a turn.

  The bake now subtracts the axis column's own displacement, so the centre of the
  face holds still and only the differential remains. Offsets stay monotonic, so
  no grid cell folds. Deliberate lateral head motion is unaffected — it lives on
  `headDeformer`'s `translateX` binding, where it can be tuned on its own.

  Generated models turn less far sideways than before. Shrinking `RADIUS` was the
  other candidate and is a trap: below the grid's half-width the outer columns
  saturate at `asin(±1)` and cross over their neighbours, inverting the mesh.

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

- 48a1f5c: Auto-rigged models can now tilt their head. `generateIkiFromLayerSet` declares
  `ParamAngleZ` (−30..30) and gives `headDeformer` a `rotate` binding of one
  degree per degree about the neck pivot. Positive AngleZ rolls the head
  clockwise on screen — the top of the head toward the viewer's right — which is
  Live2D's convention and the same sense as the rig's existing lean into a turn, so a
  host's head-tracking roll maps onto AngleZ 1:1. The two rotations sum, as two
  rolls about one pivot should.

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

- 588962e: Fully close the sclera clip during blinks when a matching separate lash layer is present, preventing a visible strip of iris beneath the closed eyelid. Eyes without separate lashes retain their existing closed-eye line.
- Updated dependencies [d09ec76]
- Updated dependencies [64617a7]
  - @ikijs/format@0.2.0

## 0.1.0

### Minor Changes

- 79e384c: Auto-rig: front hair (`hair_front`) now rides the face warp (as a mesh part) so it follows the head-turn curvature together with the face, instead of staying a rigid blob that detaches on turn. Its bbox joins the faceWarp grid union so the grid covers it. `hair_back` stays rigid (per-layer depth parallax is a later slice).
- de09cbd: Auto-rig now generates hair-sway secondary motion. `@ikijs/format` adds a `StandardParameter.HairSwayX` id (a physics-OUTPUT sway driver). `@ikijs/editor`'s `generateIkiFromLayerSet` now emits, when a `hair_front` layer is present, a `HairSwayX` parameter, a rotate + translateX sway binding on the front-hair part, and one `IkiPhysics` rig that lags `ParamAngleX` onto `HairSwayX` — so every auto-rigged / MCP-generated / skill-built character with front hair sways on head turn out of the box (no manual rigging). `@ikijs/mcp`'s `list_standard_parameters` now advertises `HairSwayX` (annotated as physics-output). No-hair models are unchanged (no extra param, no physics). Additive — no `IKI_FORMAT_VERSION` bump.
- 43047ea: Auto-rig: replace the scaleY-collapse blink with a Live2D-style eyelid FOLD. The eye-white (`eye_L`/`eye_R`) now carries two `EyeOpen` `IkiWarp` keyforms (via a new `bakeEyelidFoldWarp`) that collapse it toward a crease as the eye shuts, and `iris_/pupil_/highlight_` parts now clip to the white instead of blinking. As the white folds closed its clip region shuts, so the round iris is **cut away** (not vertically squashed) — the eyeball no longer deforms. An OPTIONAL `lash_L`/`lash_R` role (the upper lashes, drawn above the iris) folds down to the same crease to cover the closed seam cleanly. No `IKI_FORMAT_VERSION` bump (`IkiWarp` and clip are already v1).
- da7ad77: Add per-side brow expression: BrowLeftY/RightY (raise/lower) and BrowLeftAngle/RightAngle (tilt) standard parameters in @ikijs/format, emitted as translateY + rotate bindings and declared parameters by the @ikijs/editor auto-rig, and surfaced by the @ikijs/mcp `list_standard_parameters` tool.
- 279928d: Deformer commands no longer strand a document in a state `toIkiModel()` refuses.
  - `validateDeformerDelete` takes a new `physicsChains` argument (positional, before `deformerId`) and rejects deleting a deformer a chain still anchors to. The format validator rejects a dangling `anchorDeformer`, so such a delete previously succeeded and only failed later, at export.
  - `SetDeformerBindings` validates a narrow synthetic candidate before mutating, the way `SetPartBindings` and `SetPartMesh` already do, so an undeclared parameter, a non-finite endpoint, or a non-matrix channel is rejected up front with the deformer's own id in the message. The candidate is deliberately narrow rather than a clone of the whole document: a host editor UI may hold a non-finite value in an unrelated part while a numeric field is being edited, and validating that would refuse the edit and report it against the wrong object.
  - A binding or reparent that feeds a physics chain's output into its own anchor stays an export-time error in `toIkiModel()`. Detecting it needs the whole deformer hierarchy, which cannot be checked without also validating the unrelated parts above.

  `DeleteDeformer.invert` no longer fabricates a missing `deformers` array; `apply` only captures after `validateDeformerDelete` passes, so the defensive `??=` could only ever mask a broken undo stack.

- 6025534: Export `detectAlphaBbox` (plus `ALPHA_BBOX_THRESHOLD` and the `AlphaBbox` type): the alpha bounding-box scan every auto-rig ingestion path needs. It was implemented twice — once over canvas `ImageData` in this repo's browser editor app, once over a `sharp` buffer in `@ikijs/mcp`, with a comment on each asking the other to stay byte-identical by hand. The scan only needs indexable RGBA bytes, so both now call this and only the decode differs.
- f7fa92f: Atlas layout/UV helpers + non-undoable `applyAtlas` (roadmap 5b). Adds DOM-free `packAtlas`/`uvRectFor` + `AtlasSource`/`AtlasPlacement`/`AtlasLayout` types and `ATLAS_PADDING`/`UV_INSET_PX` constants, plus a non-undoable `EditorDocument.applyAtlas({ textures, partTextureAssignments })` method (validate-all-then-apply: replaces the texture table and sets/clears each part's `texture` atomically) with `AtlasAssignment`/`ApplyAtlasInput` types.
- 87a38f4: Add the auto-rig layer-set generator: `generateIkiFromLayerSet` turns a labelled set of canvas-sized layer descriptors (role + alpha bbox + crop dims) into a valid, standard-rigged `.iki` model — parts placed at their source positions with a head-turn warp, neck pivot, and per-role blink/gaze/mouth/breath bindings. Also exports the `parseLayerRoles` filename→role helper and the `LayerInput` type. The editor app consumes these to import a named PNG layer set into a rigged model (roadmap #6 first slice).
- 09197f2: Add `SetPartBindings` command (whole-array replace; validates written bindings against declared parameters via a narrow synthetic `parseIkiModel` candidate; absent-vs-empty key discipline), the pure `captureBindingEndpoint` capture-math helper (additive delta; multiplicative opacity ratio with a documented base-opacity-0 degenerate case), and non-undoable ephemeral transform setters (`setPartTransformEphemeral` / `setDeformerTransformEphemeral`) for a host editor's transient capture pose.
- 6c85def: Add undoable create/delete commands for parts and deformers (AddPart, AddDeformer, DeletePart, DeleteDeformer). Add commands validate the full candidate model through the format validator before mutating, so the working model stays parseable after every op. Includes default part/deformer factories and a deformer-delete structural validator. `EditorDocument` gains a non-undoable method to clear model-committed textures, consistent with the atlas layer.
- c717bb2: Warp-deformer grid keyform authoring helpers + command (roadmap 5d). Adds three DOM-free, grid-size-agnostic pure helpers — `interpolateGridOffsets` (clamp + linear interpolation of grid offsets between the bracketing keyforms at a parameter value), `computeGridOffsets` (derive offsets from a dragged-point array relative to its rest positions), and `upsertGridKeyform` (replace-or-insert a keyform at a parameter value, maintaining strictly ascending order) — plus the undoable `CaptureGridKeyform` command and `EditorDocument.findWarpDeformer`. `CaptureGridKeyform.apply` validates that `offsets.length === deformer.grid.points.length` (fail fast) and that the captured `value` is within the driving parameter's min/max range (fail fast). Format and engine are unchanged; no `IKI_FORMAT_VERSION` bump.
- 0c23219: Add the `createGridMesh` factory and `SetPartMesh` command (add / regenerate / remove a regular grid mesh on a part), unblocking warp-deformer attachment for from-scratch parts. `SetPartMesh` validates the new mesh against the format before mutating, keeps the `applyAtlas` base-UV side-table consistent across undo/redo, and fails fast (rather than silently invalidating warps) when removing or regenerating a mesh under authored per-vertex warps or a warp-deformer attachment.
- 0542d48: Matrix-deformer hierarchy authoring (roadmap 5e). Adds DOM-free, undoable commands to author the deformer rig numerically — `SetDeformerPivotX` / `SetDeformerPivotY` / `SetDeformerTransform` (whole-transform capture; an identity `{x,y}` base is created when editing a transform-less deformer, since `IkiDeformerTransform` requires finite `x`/`y`) / `SetDeformerBindings` (whole-array replace with deep-copy capture/invert) / `SetDeformerParent` / `SetPartDeformer`. Adds the `findMatrixDeformer` / `findDeformer` document accessors and the pure `validateDeformerReparent` / `validatePartAttach` helpers, which fail fast (path-qualified `Error`) on a self-reference, a cycle, a non-matrix parent, an undeclared id, or attaching a meshless part to a warp deformer — so a bad reparent never mutates the model or reaches `parseIkiModel`. Format and engine are unchanged; no `IKI_FORMAT_VERSION` bump.
- 9489848: `EditorDocument.applyAtlas` now textures MESH parts (roadmap 5c): for an assigned mesh part it remaps each per-vertex `mesh.uvs` into the part's atlas UV-rect (and sets `texture`), and restores the original UVs + clears `texture` when a part is untextured. The remap derives from a base-UV snapshot captured at construction, so re-texturing/repacking never compounds. The public `applyAtlas` input shape is unchanged (`{ partId, uv }`) — the mesh remap is internal; no new barrel export.
- 0a910df: Editor physics-rig authoring. `@ikijs/format` now rejects duplicate physics rig ids in `parseIkiModel` (consistent with the existing parameter- and part-id uniqueness checks) so id-keyed tooling can rely on unique rig ids — an additive validation tightening, no `IKI_FORMAT_VERSION` bump. `@ikijs/editor` adds a `findPhysicsRig` accessor and three invertible commands — `AddPhysicsRig`, `DeletePhysicsRig`, `SetPhysicsRig` — for CRUD + tuning of `model.physics` spring-mass-damper rigs (deep-cloning the nested `input`/`output`, validating each edit through `parseIkiModel`, forbidding rename, and keeping the `physics` key absent when empty). These back a new model-level "Physics Rigs" panel in the editor app.
- 88bf46b: Add the atomic `SetDeformerPivot` command for a canvas pivot gizmo: it sets a matrix deformer's pivot x/y in one step so a single canvas drag is a single undo step. `SetDeformerPivotX`/`SetDeformerPivotY` stay for single-axis numeric inputs.
- 87a38f4: Introduce `@ikijs/editor` (lean 5a editor foundation): a DOM-free editing core that depends only on `@ikijs/format`. Provides `EditorDocument` (wraps an `IkiModel`, structured-cloned on construction), invertible part-edit commands with an undo/redo stack (`SetPartColor`/`SetPartWidth`/`SetPartHeight`/`SetPartOrder`/`SetPartTransform`, capture-once prior values, RGBA tuple cloning, optional-channel delete-on-undo), and `toIkiModel()`/`serialize()` round-trip validation via `parseIkiModel` (path-qualified `IkiFormatError` propagates unchanged). No gizmos, mesh, atlas, or deformer authoring yet.

### Patch Changes

- 4e51f08: `DeletePart` and `SetPartMesh` now refuse to invalidate a part that is used as another part's clip mask (`clip.masks`): `DeletePart` won't delete the mask part, and `SetPartMesh` won't strip its mesh (masks must be mesh parts). Both mirror the existing texture-reference guard. Clip masks are the first part→part reference in the model contract; without these guards, deleting a mask part or removing its mesh would leave dangling references that fail `toIkiModel()` and break preview/export.
- b03198b: Keep esbuild metafiles out of the published tarball. The build now emits `dist/metafile-*.json` so the pre-publish check can prove `@ikijs/format` stays external rather than being inlined into each dependent (a second copy would break `instanceof IkiFormatError` across package boundaries), but that is build introspection: it carries no value for a consumer and leaks local paths.
- c5714cf: Ship `LICENSE` inside each package. Every package declared `"license": "MIT"`, but npm only picks up a package-ROOT licence file and does not follow a symlink, so the repo-root `LICENSE` never reached any tarball — the published artifacts named a licence they did not carry. The pre-publish check now gates on it alongside the README.
- Updated dependencies [11a5b64]
- Updated dependencies [de09cbd]
- Updated dependencies [da7ad77]
- Updated dependencies [2eae3fc]
- Updated dependencies [fddc7af]
- Updated dependencies [7def749]
- Updated dependencies [0a910df]
- Updated dependencies [d25f9bb]
- Updated dependencies [3441699]
- Updated dependencies [c5714cf]
- Updated dependencies [279928d]
- Updated dependencies [f9f5dfa]
- Updated dependencies [e2f4a89]
- Updated dependencies [008df01]
  - @ikijs/format@0.1.0
