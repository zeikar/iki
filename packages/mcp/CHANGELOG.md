# @ikijs/mcp

## 0.72.0

### Minor Changes

- 30b6cdd: On a nod or a bounce the back hair of an auto-rigged model spreads and closes as hanging hair does, its tips after its middle, where every row used to move at once. It swings on two springs there, as it already did on a turn: `hairBackLift` is slower and heavier than it was, and the new `hairBackLiftWave` drives the new standard parameter `ParamHairBackLiftWave` (`StandardParameter.HairBackLiftWave`), a physics output a host does not set. In idle it stirs a little more than it did; a turn and a tilt swing it as before.

  Custom parts that hang with the back hair (tails) want a bake on the new parameter too, beside `ParamHairBackLift`, or on a nod they swing as one piece. `hairBackLiftWave` is now a spring id of the rig's own, so `extraPhysics` refuses it.

### Patch Changes

- Updated dependencies [30b6cdd]
  - @ikijs/format@0.21.0
  - @ikijs/editor@0.65.0

## 0.71.0

### Minor Changes

- bcc1f04: `extraMotions` and `extraLoops` take a curve on a physics output (`ParamHairSwayX`, or a parameter an `extraPhysics` spring drives), which was refused because physics used to overwrite it. The keys take the output from its spring while the clip plays, on a player with `@ikijs/engine` 0.18.0 or later; an older one shows the spring's hair. A term of `extraExpressions` on a physics output is still refused. A `render_poses` sweep still shows the springs alone, whatever the model's `Idle` loop keys.

### Patch Changes

- Updated dependencies [bcc1f04]
  - @ikijs/editor@0.64.0

## 0.70.4

### Patch Changes

- 74ac461: `cut_layers_from_illustration` takes about a third less time (three pictures on an M4: 6.4 s to 3.9 s, 6.3 s to 4.4 s, and 10.3 s to 7.1 s with layers drawn by an image model) and writes the same files. The masks it makes most are made in plain loops, without a call per pixel.

## 0.70.3

### Patch Changes

- 9fe6fa0: `auto_rig_from_layers` is faster with many custom parts (23 hair strands: 67 s to 23 s, with the same model and report). In its poses the custom-part gate resolves only the deformers a part, its anchor and its occluders hang from, and poses that differ only in parameters none of them follows are read once. The render page carries the engine's lighter frame.

## 0.70.2

### Patch Changes

- d11f4ba: `render_poses` still fails on a lost WebGL context now that the engine recovers from one, so a shot taken before the model is drawn again is never returned as a good one.
- Updated dependencies [736510e]
  - @ikijs/format@0.20.0
  - @ikijs/editor@0.63.3

## 0.70.1

### Patch Changes

- af2933a: `auto_rig_from_layers` checks a rig with many custom parts faster: the fold reading of each part no longer measures every other part as well. With 23 custom parts the check takes about half the time; its report is the same.

## 0.70.0

### Minor Changes

- 394c9e4: A model can say more about where it comes from. `generator.models` (`{ picture?, layers?, agent? }`) names the AI models that drew the picture, split it into layers and did the rigging; `meta` (`{ author?, license?, source?, created? }`) is what its owner wants said to whoever gets the file. Both are optional and change nothing that is drawn. `auto_rig_from_layers` takes them as `models` and `meta`, and the character's name as `name` (until now every model was called `auto-rigged`); `describe_iki` shows them. The format version stays 1, and an older release reads such a model but drops the new fields on a save. A model that already had a `meta` or a `generator.models` of another shape, which were dropped until now, is refused: `meta.source` must be an http(s) address without credentials and `meta.created` a date, `YYYY-MM-DD`.

  In code: `@ikijs/format` exports `parseIkiMeta`, `IkiMeta` and `IkiGeneratorModels`, and `autoRigFromLayers` takes `name` and `meta`.

### Patch Changes

- Updated dependencies [394c9e4]
  - @ikijs/format@0.19.0
  - @ikijs/editor@0.63.2

## 0.69.1

### Patch Changes

- c18fc7f: The near ear keeps to the cheek all through a turn. Between the front view and a full turn its root fell behind the cheek, by up to 10 px in a face about 400 px wide: an ear on a layer of its own (`ear_L`, `ear_R`) showed a gap to the hair behind it, and one painted on the face pulled a strip of the cheek along. The far ear now goes in under the cheek a little later on the way; a full turn is as it was. Rig a character with ears again to get it, and measure again any bake that pins a custom part to an ear between the front view and a full turn.
- Updated dependencies [c18fc7f]
  - @ikijs/editor@0.63.1

## 0.69.0

### Minor Changes

- 57d899e: `auto_rig_from_layers` embeds a model's textures as lossless WebP (`data:image/webp`) instead of PNG. The stored image keeps every visible pixel and is a fifth or more smaller. Code that reads a texture's `source` and expects `data:image/png` has to accept WebP too; the engine and `@ikijs/format` already do. Safari on macOS 10.15 cannot decode WebP, so a model rigged with this version shows no textures there.

## 0.68.0

### Minor Changes

- 8b524ce: The human ears can be layers of their own: `ear_L` and `ear_R`, either or both, drawn right under the face. A rig given one no longer guesses the ears from the face's outline, where another bump on the cheek could pass for one and move the head's axis, which cost paint at the cheek on a turn. The face layer must then be drawn without its ears, each ear's root running in under the cheek. Without these layers a rig is what it was.

  `cut_layers_from_illustration`'s `decomposition` takes an optional `ears` entry: one layer holding the ears the picture shows, split into the two roles, with a `decomposition.ear_<side>.root` check for each. The hair's width and lean checks count the ears as part of the head. Bakes on a declared parameter may move the ears too. Patches and the custom-part gate read in widths of the face layer, which is narrower once the ears are off it, so check both again when you move a rig to ear layers.

  `ear_L` and `ear_R` are now role names, so a custom part may no longer use them as its id. The model format is unchanged.

### Patch Changes

- Updated dependencies [8b524ce]
  - @ikijs/editor@0.63.0

## 0.67.0

### Minor Changes

- 1a5ec5c: New auto-rigs use a projected head turn and nod by default. The head turns 34° to either side and nods 22° down and 19.36° up. The raised chin keeps the drawing's taper and moves with the eyes on diagonals. When the face layer ends at the jaw, the mesh follows its painted edge and both sides of the stroke turn together. This reduces kinks on the far cheek, including on heads with no ears on the face layer. A bare cheek keeps its last half pixel where two mesh columns meet. The bangs and forehead turn along the crown together, reducing stretch at the near temple. The illustration cut carries the neck's shaded sides outward behind the face. The upper neck leans with a turn. A nod uncovers its paint without stretching it. Rigid attachments keep their shape around the moving tie when both axes rotate them.

  Separate blush marks follow the cheek without stretching across it on a diagonal. Tilted heads keep the painted crown and room for the far cheek at full turns.

  This changes the motion generated from an omitted or partial plan. Set `rigPlan.turn.angle` to 0 for the previous parallax and nod, or only `rigPlan.nod.angle` to 0 to retain projection on the turn. Re-measure pinned custom parts after changing angles. Existing `.iki` files keep their baked motion. The model format is unchanged.

  Projected nods add keyforms. MCP exports reduce their cost by omitting redundant feature controls and triangles that sample only transparent pixels. Patch targets and custom ties retain their controls. A probe in a removed transparent region can now return `null`. A rig with custom parts and no bakes keeps its full mesh, as bakes are measured on it.

### Patch Changes

- Updated dependencies [1a5ec5c]
  - @ikijs/editor@0.62.0

## 0.66.0

### Minor Changes

- fa3173a: Hair that turns and hangs with the head. Under `rigPlan.turn.angle` the hair's outline used to stand still while the face turned inside it. Now it goes in beside the cheek on the side the head turns to and comes out a little on the other, and holds over the crown, as in drawings of the same characters turned. On a head tilt, long hair used to be turned back about the chin, which pushed it out over the raised shoulder and bent it at the low one. Now it falls from the tilted head, its ends staying where they lie. Under `ParamBodyAngleZ` long hair hangs too instead of leaning with the body like a board. It is the default: a model rigged again takes it. The tilt changes for every model with `hair_front` or `hair_back`, the turn only with `turn.angle` over 0.

  What a caller has to look at again: a custom part baked on the hair has to be measured again where its tie is below the eyes, or near the hair's outline under `turn.angle` (the gate's `TIE` and `SLIDE` lines say so), and one tied below the eyes needs a target on `ParamBodyAngleZ` as well. The import skill's `custom-parts.md` has the recipe. `turn.achieved.eyeShift` is read against the hair's outline, so under `turn.angle` it reads about 1.2 times what it did for the same turn of the face, `silhouetteRatio` reads about 0.97 instead of 1, and a fitted `turnTargets.eyeShift` turns the face less than before.

### Patch Changes

- Updated dependencies [fa3173a]
  - @ikijs/editor@0.61.0

## 0.65.0

### Minor Changes

- ffa7c39: A mouth with shapes of its own. The auto-rig's lip set used to be blended in a straight line from its shut line to its open drawing, so half way it was a flat triangle with pointed corners and white teeth under the lip. Now each of seven openings has its own width, height and curve, the teeth come out from under the line as the mouth opens, the tongue lies on its floor, the outline keeps its thickness, and the chin goes down with the jaw. It is the default: a model rigged again takes it. Shut at rest the mouth is as it was, and wide open it is still the drawing.

  Three new `StandardParameter` ids, each -1 to 1 at rest 0, on a model with a lip set: `MouthWidth` (-1 purses the lips to an "o", 1 pulls them wide), `MouthX` (the mouth to one side of the face) and `MouthCorner` (one corner up). `extraParameters` now refuses them. The default expressions and motions use them: a round mouth for `surprised`, a one-sided smile for `smug`, a mouth pulled aside for `unimpressed`.

  Cleaner lines: `compose_layers_from_parts` and `cut_layers_from_illustration` also write each lip layer's crop at twice the pixels (`detail/<role>.png`), and `auto_rig_from_layers` takes them as `detailLayers`. A model's file is 8 to 25 % larger with the new shapes and these crops (5 to 10 % gzipped).

  What a caller has to look at again: a `patches` op on a lip part at `ParamMouthForm` or `ParamMouthOpenY` was made for the old shapes, and `ParamMouthOpenY` has the stops 0, 0.1, 0.2, 0.3, 0.45, 0.7 and 1 now; a custom part that follows the mouth has to follow the three new parameters too. The default expressions smile and frown a little less than before (`smile` 0.75 of `ParamMouthForm` instead of 1), while `laugh` opens wider (0.95 instead of 0.8) and `squeeze` frowns. A model with a drawn `mouth` instead of a lip set gets these values too; its rig is otherwise as it was. In `@ikijs/editor`, `mouthFold`'s function of a column and a row gives the shut mouth alone and lost its third argument, the opening. `@ikijs/editor` exports `lipsPartAt`, the opening at which the lips part, which `measure_layers` reports on its `lips:` line.

### Patch Changes

- Updated dependencies [ffa7c39]
  - @ikijs/format@0.18.0
  - @ikijs/editor@0.60.0

## 0.64.0

### Minor Changes

- aaad025: Hair that swings as hanging strands. The auto-rig's back hair used to move on one spring and one shape, so every row of it moved at the same instant and by a sixth to an eighth of what it does now, and a nod moved no hair at all. Now the back hair swings on a strand's first two shapes, its tips behind its middle, as slowly as it is drawn long; a nod sends its tips apart and up, bounces the bangs over the forehead and the side locks; and the side locks curl behind a turn. It is the default: a model rigged again takes it, and `rigPlan.hair.sway` scales all of it.

  Six new `StandardParameter` ids, all physics outputs a host leaves alone: `HairBackWave`, `HairBackLift`, `HairFrontLift`, `HairFrontLiftB`, `HairSideWave` and `HairSideLift`. The springs' ids (`hairBackWave` and so on) are now refused in `extraPhysics`, and the parameters' in `extraParameters`.

  A custom part baked on the hair has to be measured again: the back hair no longer moves on `ParamHairBackSway` above 0.35 of a head unit over the eyes, so a twin tail or a cat ear baked on its old travel there comes off its tie by a few pixels (the gate's `TIE` line says so), and hair cut to lie on the clothes also needs `ParamHairBackWave` and `ParamHairBackLift`. The import skill's `custom-parts.md` has the new recipe.

### Patch Changes

- Updated dependencies [aaad025]
  - @ikijs/format@0.17.0
  - @ikijs/editor@0.59.0

## 0.63.0

### Minor Changes

- 880bd67: A second hand for a bent arm. A `forearm_bent_L` / `forearm_bent_R` layer is the hanging forearm drawn again in its place on the canvas with another hand, and the rig shows it in the hanging one's place while `ParamElbowL` / `ParamElbowR` is past 30°. A hand hanging at the side shows its thumb edge and one on the hip its back, which one drawing cannot do. No parameter is added, so a host's motions and loops need no change. `BENT_BY` and `bentAway` name those parts for a fold check.

### Patch Changes

- Updated dependencies [880bd67]
  - @ikijs/editor@0.58.0

## 0.62.2

### Patch Changes

- b711ec8: `render_poses` fails with a message when the browser loses its WebGL context mid-render (its GPU process stopped), instead of writing transparent PNGs and reporting success.

## 0.62.1

### Patch Changes

- c028fd4: `cut_layers_from_illustration` no longer leaves a dotted, skin-coloured line in the hair beside the cheeks where `frontHair` splits one mass of hair: the skin it fills under the front hair now stops 2 px short of that line, with and without a `decomposition`.
- 9439b38: The description of `render_poses` no longer names the plugin's character loop, which is gone; the tool does the same as before.

## 0.62.0

### Minor Changes

- 096ce80: A raised forearm (`forearm_pose_L` / `forearm_pose_R`) no longer fades in over the hanging one. `ParamArmPoseL` / `ParamArmPoseR` now swing the arm up: the hanging forearm shortens to the elbow over the first half and the drawn one grows from it over the second, so the arm is seen going up instead of two hands at half strength. The forearm parts carry 1D `warps` on the switch in place of the `opacity` bindings, and the pose forearm has a mesh. `RAISED_BY` names those parts for a fold check, as `SHUT_BY` does the lids. The `Wave` motion is keyed anew on it: 2.9 s, the arm up, three rocks that die down, the arm down. Rig a model again to get both.
- 096ce80: One request may decode 256 Mi px of layers, twice what it could. A full body cut from a picture already filled the old budget, so a raised forearm or drawn expression eyes were refused with `total decoded pixels exceed 134217728`.

### Patch Changes

- Updated dependencies [096ce80]
  - @ikijs/editor@0.57.0
  - @ikijs/format@0.16.1

## 0.61.1

### Patch Changes

- 9d4f650: Under `legs.sway` the knees bend where they are drawn: the row where the legs stand nearest each other, between 0.6 and 0.72 of the way from the soles to the leg split, and 0.6 as before on legs that show no such row. A figure whose knees are drawn higher bent under the kneecap, and its knees showed a corner as the body sank. A knee also keeps its drawn width on a narrow gap, and one let in on a lean takes at most 0.65 of the gap. A model with `legs.sway` at 0 is the same as before.
- Updated dependencies [9d4f650]
  - @ikijs/editor@0.56.1

## 0.61.0

### Minor Changes

- 3646ebb: `cut_layers_from_illustration`'s `faceFeatures` takes layers downloaded from the Gemini web app as they are: the star the app stamps at the bottom right is cleared off them, as it already is off a `decomposition`'s, and named on a `FACEFEATURES mark cleared:` line. For both inputs the star is also found where a 1024 px download has it. Where a `faceFeatures` set is used, the cut also clears the skin 4 px round a lid crease instead of 2, so the lid's shading no longer leaves a dotted arc on the face over a shut eye.

## 0.60.0

### Minor Changes

- 784d99a: A lid crease on its own layer (`crease_L`, `crease_R`) follows the upper lash: as the eye shuts it comes down with the lash and bends to the shut lid's curve, or to the arch of a smile, and stays as a fainter line over it. It used to come down unbent and fade out, arched over a lash that curved the other way. It also slants with the lash in full on `ParamEyeLForm` / `ParamEyeRForm`. A model rigged again gets this.
- 784d99a: `cut_layers_from_illustration` with `faceFeatures` writes the lid creases as layers of their own, `crease_L` and `crease_R`, instead of painting them on the face, where they stayed in place above a shut eye. Pass the two files to `auto_rig_from_layers` as the cut lists them.

### Patch Changes

- Updated dependencies [784d99a]
  - @ikijs/editor@0.56.0

## 0.59.0

### Minor Changes

- 3267ed5: A fuller default set. New expressions `wink`, `smug` and `unimpressed`, new motions `Wink`, `Giggle`, `Bow` and `TurnAway`, and a new loop, `Swaying`. The older expressions now use the eyelids, the gaze and the head as well as the brows and the mouth, and the older motions are re-keyed: a small move the other way first, the body following the head, the arms where there are any, and the face in the motions that show a feeling. `shy` needs a blush or a gaze (it needed the blush), and `angry`, `sad` and `nervous` no longer need brows.

  The rig behind them: with an upper lash, `ParamEyeLForm` / `ParamEyeRForm` slant the upper lid (−1 a glare, +1 a sad eye); a lip set's shut line now frowns at `ParamMouthForm` −1, where it only went flat; and the lower lid holds still until the eye is half shut, so a half-lidded eye keeps the bottom of its iris.

  A model rigged again gets all of this. An `extraExpressions` entry named `wink`, `smug` or `unimpressed` now merges into the default of that name, and an `extraMotions` or `extraLoops` group with one of the new names replaces it. `describe_iki` lists a part's further two-parameter warps as `moreKeyforms2d`.

### Patch Changes

- Updated dependencies [3267ed5]
- Updated dependencies [3267ed5]
  - @ikijs/editor@0.55.0
  - @ikijs/format@0.16.0

## 0.58.0

### Minor Changes

- 5fa0418: Add the opt-in rig plan field `legs.sway` (0 to 1.5, default 0, 1 our own poses): on a full body the hips move over the planted feet. They shift the way the body turns at ParamBodyAngleX, shift and tilt against the lean at ParamBodyAngleZ, over one leg with the other's knee let in, and sink with the knees going out at ParamBodyAngleY -10; the head's turn and tilt take a share. It needs a `body` whose two legs are drawn apart, and is reported `clamped` at 0 without them or at the sway where a cell would fold. The default rigs the same model as before.

  A custom part on `bodyWarp` may now reach past the body, and its bakes may push it there: the body warp's lattice widens to the part's box grown by its bakes' largest pushes, so a model whose part comes out of the old lattice that way gets a wider one. Before, a part over 6 px past the body's box was refused, so a skirt could not be one.

### Patch Changes

- Updated dependencies [5fa0418]
  - @ikijs/editor@0.54.0

## 0.57.0

### Minor Changes

- 7b16c17: Add the opt-in rig plan field `body.angle` (degrees, 0 to 15, default 0, about 10 a natural full turn): the torso turns as a rotation projected onto the picture instead of the profile's slide, by the angle at ParamBodyAngleX 10 and by half of it with the head at ParamAngleX 30. What lies down the middle of the chest travels further than the outline, the far half narrows and the near half opens, the shoulders only draw in, and the turn eases out toward the hips. The chest's depth and width are read off the `body` layer and the arms; a chest narrow for its depth is held short of a fold and reported `clamped`. The default rigs the same model as before.

### Patch Changes

- Updated dependencies [7b16c17]
  - @ikijs/editor@0.53.0

## 0.56.0

### Minor Changes

- 1fa8fcb: A custom part can hang on the body: `deformer: "bodyWarp"` puts a bow or a brooch on the torso, where it moves with the chest and not with the head, and `bakes` with a parameter of its own gives it its sway. It needs a `body` layer and a box within 6 px of the body's.

  Add the opt-in `armsBehind` (`["L", "R"]`): the upper arm is hidden where the body covers it, at every angle, while the forearm still passes in front, for a picture that draws the jacket or the chest over the sleeve.

### Patch Changes

- 1fa8fcb: A shut eye's lash is smooth where the picture draws wide flicks or a wing on it: they are no longer read as part of the lash's body, whatever the lash's size. Models rigged again change a little in the shut eye.
- Updated dependencies [1fa8fcb]
- Updated dependencies [1fa8fcb]
  - @ikijs/editor@0.52.0

## 0.55.0

### Minor Changes

- 0c07068: Add the opt-in rig plan field `nod.angle` (degrees, 0 to 30, default 0, about 18 a natural full nod): with `turn.angle` raised, the head nods as a rotation projected onto the picture instead of the profile's slide, down by the angle and up by 0.72 of it. The features, the bangs and the chin go by how far forward they stand and pass the ears, the hair's outline holds, the crown opens looking down and the jaw rounds looking up, and a turned head looking down tips its far side up a little. The default rigs the same model as before. `render_rig_plan_ladder` with `sweep: true` renders that field's `turn-nod` sweep.

### Patch Changes

- Updated dependencies [0c07068]
  - @ikijs/editor@0.51.0

## 0.54.0

### Minor Changes

- 171b0f0: Accept the optional layers `crease_L` and `crease_R`, the eyelid's fold line drawn apart from the skin. It turns and nods with the eye instead of staying on the face, comes down and fades as the eye shuts, and hides under a drawn expression's eyes. Under `quantizeColors` they keep to the lossless atlas page, beside the nose and the lip set. A layer set without them rigs the same model as before; a `customParts` entry can no longer take either name as its id.
- 77e483a: Add the opt-in rig plan field `turn.angle` (degrees, 0 to 45, default 0, about 28 a natural full turn): the head turns as a rotation projected onto the picture, round a head measured off the layers, instead of the profile's parallax. The far side of the face and of the bangs narrows, the near ear and the side of the hair come into view, and the hair's outline holds. The default rigs the same model as before. The plan report's `overriddenBy` can now name a plan field (`rigPlan.turn.angle`) as well as a `turnTargets` cue.

### Patch Changes

- Updated dependencies [171b0f0]
- Updated dependencies [77e483a]
  - @ikijs/editor@0.50.0

## 0.53.0

### Minor Changes

- 5970826: Add three rig inputs for a character's own animations, `extraExpressions`, `extraMotions` and `extraLoops`, on `GenerateOptions` and on `auto_rig_from_layers` and `render_rig_plan_ladder`, so an expression, a motion or a loop a user wrote survives a re-rig. `extraExpressions` is a list of `{ id, description?, parameters }`: an id the rig emits for the model merges into that expression (a term on a parameter it has replaces that term in place, any other term is appended, a given description replaces its own), and any other id is a new expression, appended after the rig's, which needs a description. `extraMotions` and `extraLoops` are records of the format's clips: a group the rig emits is replaced whole, any other is added, and the record enumerates in JavaScript's own-key order. `extraLoops.Idle` is the loop the model starts on; `extraMotions.Idle` is refused, as the format refuses it. Each input runs through the format's own parser, and a term or a curve on a physics output or a term on an eye set's parameter is refused, all as `ExtraAnimationError` (`INVALID: extraExpressions[i]…`, `extraMotions["<group>"][k]…`, `extraLoops["<group>"][k]…` from the tools) before any rigging. Absent or empty rigs the same model as before.

  An eye set now names any expression of the model whose id is a plain identifier (letters, digits, underscore, not starting with a digit), a default the rig kept or one `extraExpressions` adds, not only `squeeze`, `laugh` and `surprised`; its parameter is `ParamEyeSet<Expression>`.

  Changes a 0.x user can meet: `EYE_SET_EXPRESSIONS` is no longer exported from `@ikijs/editor` (`isEyeSetExpressionId` is); `extraParameters` refuses a `ParamEyeSet…` id only when an eye set of the same call declares it; `lift_eye_set` takes any plain identifier as `expression`. No `.iki` contract changes.

### Patch Changes

- Updated dependencies [5970826]
  - @ikijs/editor@0.49.0

## 0.52.0

### Minor Changes

- ba7fdaa: Add the opt-in rig plan field `hair.surface` (0 to 1, default 0): above the eyes the front hair's ride follows the dome its own outline draws, and both hair layers roll about it, carried by the back hair's turn, so the crown turns as one surface. The default rigs the same model as before; a front hair that draws no dome reports the field clamped at 0.

### Patch Changes

- Updated dependencies [ba7fdaa]
- Updated dependencies [4078026]
  - @ikijs/editor@0.48.0

## 0.51.0

### Minor Changes

- c3b7e39: `cut_layers_from_illustration` takes the brows, eye whites, irises, upper and lower lashes and lid creases an image model drew as layers from an enlarged crop of the face. New optional input `faceFeatures`: `{ crop, layers: [{ path, part }, …], lashCorner?, accept? }`. The tool makes no request; the cut registers the six layers to the picture as one stack, reads each part against where the landmark cut found that feature, and uses them all or none: used, they are written as `brow_L/R`, `eye_L/R` (in the picture's tone), `iris_L/R`, `lash_L/R` and `lash_lower_L/R`, over the face's own skin, with the crease painted on the face; not used, every file is the landmark cut's and the text says which checks decided it. `lashCorner` names a box per side whose upper-lash paint is written as the lower lash, which follows the lower lid's fold, not the upper lash's, when the eye shuts; `accept` names the parts whose check you have looked at and found right although it read over a limit. Seven new warn-level checks (`faceFeatures.registration` and one per part), and an eighth, `faceFeatures.stack` (the layers' own share off the picture, recorded with no limit), and `FACEFEATURES` lines in the text. The limits are read off two requests and are default verdicts only.

  `view_illustration_grid` takes `outputWidth`: with `grid: false` it writes the crop resampled (Lanczos3) to that width from the picture's own pixels, the enlarged face crop to hand an image model.

  No `.iki` contract changes, and a cut without `faceFeatures` is unchanged. A server before this release drops the key and prints no `FACEFEATURES` line.

### Patch Changes

- Updated dependencies [23af716]
  - @ikijs/editor@0.47.1

## 0.50.0

### Minor Changes

- 7e9ebeb: `cut_layers_from_illustration` takes a green screen's spill out of the figure's edge. An edge pixel that mixed the backdrop, an outline and the paint behind it stayed opaque with the green in it: a green rim on hair over a dark page. On an opaque picture over a green screen this is automatic; other backdrops are cut as before. The rim of a gap that was not keyed keeps its green until a `backgroundSeeds` point keys it.

  New option `keyedFrom: "green"` does the same for a transparent picture whose green screen was removed before it came here. Left out, a transparent picture keeps its own pixels; on an opaque picture it is refused.

  Two new warn-level checks on a transparent picture, `rim.green` and `rim.pale`: the share of the silhouette's edge pixels greener, or paler, than the paint just inside them, which is what a background remover leaves of the old ground. They only measure: the cut still passes, and a pale rim is for a script of your own.

  On either, an edge beside flat green paint stays as drawn, but green paint under about three picture px wide, grainy pale green, or a green rim light that fades over a few px reads as spill and goes softer.

## 0.49.0

### Minor Changes

- 7293151: `options.extraPhysics` drives a parameter `extraParameters` declares by a spring: a list of the format's own `IkiPhysics` (at most 16), checked before any rigging and appended to `physics` after the rig's own springs, so a channel a user hand-wrote into the model (a bangs lag driven from the head's turn) survives a re-rig. A malformed entry, an output that is not a declared parameter, an input a spring drives, or constants the 1/60 s step cannot hold are refused with `ExtraPhysicsError`, which `@ikijs/editor` exports. The default rig and the `.iki` format are unchanged.

  `auto_rig_from_layers` and `render_rig_plan_ladder` take `extraPhysics`, passed to the generator as given; its refusals carry the `extraPhysics[i]` path and write nothing (`auto_rig_from_layers` returns them as `INVALID: extraPhysics[i]…`; the ladder prefixes its field and candidate value), and in `auto_rig_from_layers` an accepted spring prints a `PHYSICS` line after the rig's own (`render_poses` prints it too; `render_rig_plan_ladder` prints none).

### Patch Changes

- Updated dependencies [7293151]
  - @ikijs/editor@0.47.0

## 0.48.0

### Minor Changes

- db202f1: `options.extraParameters` declares parameters of the caller's own (`ExtraParameter`: `id`, `name`, `min`, `max`, `default`, at most 16), appended to the model's parameters after the rig's for a host to drive. An id that is not a plain identifier, `__proto__`, a standard parameter, an eye-set parameter, one the rig declares or a repeat is refused with `ExtraParameterError`; `@ikijs/editor` exports the class and the type. The default rig and the `.iki` format are unchanged. A `bakes` target names `hair_back`, `hair_front`, `hair_side_*` and `body` on a declared parameter, so a channel a user used to hand-write into the `.iki` survives a re-rig, and `bakes` no longer needs `customParts`: it needs custom parts or declared parameters. A role part on a rig parameter, and any other role part, is refused with `BakeError`; the body's lattice leaves 6 px of room, checked on the channels' sum.

  `@ikijs/mcp`: `auto_rig_from_layers` and `render_rig_plan_ladder` take `extraParameters`, and a `bakes` target may name the hair and body parts on one.

  Breaking, and quiet: the bake checks moved from the result's `customParts.bakes` to a top-level `bakes`, and the old field is gone, so a script reading `result.customParts?.bakes ?? []` would see no checks without an error and must read `result.bakes`; `customParts` is now `{ parts, gate }`.

### Patch Changes

- Updated dependencies [db202f1]
  - @ikijs/editor@0.46.0

## 0.47.0

### Minor Changes

- bcd7e3d: The front hair's top share on a head turn is now a per-character rig-plan field, `hair.crown`: the share of its ride over the back hair's turn the front hair keeps at its top row (absolute; default 0.25, the profile's `hairCrown`; range 0 to 1; recommended 0 to 0.5; step 0.25). 1 slides the front hair with the face as one sheet, as before the grade; 0 turns its top row as the back hair does. The default rig's geometry is unchanged and the corpus models are byte-identical (a model written through the tool server still records the new package and plugin versions in `generator`). `describe_rig_plan` lists ten fields, and the `RIGPLAN:` line and the `rigPlan.effective` echo gain `hair.crown`. A server before this release refuses `rigPlan.hair.crown` as `INVALID`. `@ikijs/mcp` gains `render_rig_plan_ladder`: it rigs ONE `rigPlan` field at several values (the generator inputs of `auto_rig_from_layers`, no `outputPath`, plus `field`, `values`, `outDir` and `sweep`) into `<outDir>/v<value>/`, renders them side by side (`sheet.png`, a `crops-<pose>.png` per pose over the region the field moves, per-value stills and with `sweep` the turn sweep) and prints what moved per part as `VALUE`, `MOVED`, `UNMEASURED`, `CUSTOM` and `BAKES` lines. It never writes the caller's model and needs a browser, as `render_poses` does. `@ikijs/editor` also exports `resolveRigPlanValues`, the catalog check of a `rigPlan` (its fields, defaults filled, no profile) that the ladder runs before it reads the plan's current value.

### Patch Changes

- Updated dependencies [bcd7e3d]
  - @ikijs/editor@0.45.0

## 0.46.1

### Patch Changes

- 6960dae: A lip set rigged with `closedMouth.line` keeps its tips on a drawn smile: where the upper stroke droops at a corner the line rises into, the tip is lifted onto the line while the mouth is shut and through speech, and let down by full opening. Whole columns move, so the stroke keeps its thickness.
- Updated dependencies [6960dae]
  - @ikijs/editor@0.44.1

## 0.46.0

### Minor Changes

- fcfd53d: The front hair's turn grades from its crown to its fringe. It used to move as one sheet with the face over the back hair (on the hero at `ParamAngleX` 30 the top of the bangs turned 26.8 px against the back hair's 11.9 and the face's 27.1). Now, from the lowest vertex row at or above the higher eye's top and the irises' top (the hair's last row where it ends higher) up to the hair's top row, every row turns a little more like the back hair: the top row keeps a quarter of its ride over the back hair's turn (`hairCrown` 0.25, picked by eye from a ladder rendered on the whole corpus) and the ride eases evenly between, the same at every column. The hero's centre column reads 17.0 / 20.7 / 24.1 / 29.9 / 29.2 px at 0.08, 0.3, 0.5, 0.7 and 0.92 of the front hair's height (26.8 / 26.8 / 27.0 / 29.9 / 29.2 before). The nod, every `rigPlan` field's value and range, the parameters, the physics and the `.iki` format do not change; `hair.follow` and `hair.outlineFollow` keep their values and floors, and their catalog texts now say they set the ride from just above the eyes down, with the top easing toward the back hair's turn above it at every setting. A side lock's root takes the graded field, and the forehead's hold, which reads the hair's edge, grows by itself where the hair above the eyes lags. Every model whose front hair has rows above its eyes changes when it is rigged again from the same layers. A custom part whose `bakes` were measured off `hair_front` has to have them measured again: stops are total landed displacements, so ones measured before miss the bangs' new motion (the corpus's hairpin was measured again).

### Patch Changes

- Updated dependencies [fcfd53d]
  - @ikijs/editor@0.44.0

## 0.45.1

### Patch Changes

- 13e76cd: `cut_layers_from_illustration`'s tool description is about a third of its length (2,114 words to 644), and its `decomposition`, `arms` and `keepDrawnLine` inputs' about 60%: how to call it, what comes back and how to read the checks. What each check measures, its limits and the exact ownership rules are in the README. No behaviour change.
- Updated dependencies [5f6b556]
  - @ikijs/editor@0.43.1

## 0.45.0

### Minor Changes

- fbb0861: `auto_rig_from_layers` takes `drawnArms` (`{ L?: { shoulder }, R?: { shoulder } }`, a canvas pixel per side): a side given rigs its arm layer as one rigid part turning about the shoulder, with no elbow, and the result carries `drawnArms` (each shoulder as given, its parameter and declared range) with a `DRAWNARMS:` line after the `RIGPLAN:` line; a bad value comes back as `INVALID: drawnArms…`. The tool measures every layer set with the editor's `createLayerSetMeasurer`, so the editor's change reaches it with or without the input: arm layers no longer count toward the head's measured width, and a call without `drawnArms` rigs as before unless an arm layer has paint in the eye band.
- c616648: `cut_layers_from_illustration` takes an `arms` entry in a `decomposition` (one layer holding both arms) with `landmarks.arms` (`{ L?, R?: { shoulder } }`, both for an `arms` entry): the layer is split per side by connected piece to the nearest shoulder and written as `arm_L.png` / `arm_R.png` after the body, which is written without the arms. An arm owns the picture's pixel where its layer is on top, its rim and the matte's soft edge round it; nothing fills the body under an arm. The result carries `drawnArms` and the text a `DRAWNARMS {…}` line, `auto_rig_from_layers`' `drawnArms` as it is. Three warn-only checks join the decomposition's: `decomposition.arm_L.shoulder`, `decomposition.arm_R.shoulder` and `decomposition.body.underArms`. Arms drawn touching (or a shoulder nearer the other arm's paint), a shoulder outside its arm's box, an arm with no paint once composed and an `arms` entry without both `landmarks.arms.L` and `landmarks.arms.R` (one arm to separate is not asked for with an arms layer in this version) are refused before anything is written. No `.iki` contract change; a cut without an `arms` entry writes the same layers and checks (`landmarks.arms` alone is now accepted, where 0.44.1 refused the key, and its points are drawn on `preview-landmarks.png`).

### Patch Changes

- 8abbc66: `cut_layers_from_illustration` clears the star the Gemini web app stamps at the bottom right of every image off a `decomposition`'s layers, so layers drawn there by hand can be passed as downloaded. Left in, it stretched the layer's box to the canvas's corner: the rig lost part of the jaw and clamped the turn, with every check passing. Only a star standing apart from the layer's own paint is cleared, told by its size, place and fill; the result's `decomposition.markCleared` and a `DECOMPOSITION mark cleared: …` line name the layers.
- Updated dependencies [68c7aa7]
  - @ikijs/editor@0.43.0

## 0.44.1

### Patch Changes

- 67d30c7: Long hair now hangs on a head tilt by how far it is under the chin, not by a share of each layer's own length. On `ParamAngleZ` the hair (`hair_front`, `hair_back`) still rolls with the head down to the chin, and from there it gives back more of the roll until, two head units (eye row to chin) under the chin, it gives back all of it: hair lying on the shoulders stays on the torso instead of swinging as one sheet, where an end of wide long hair rose about 100 px behind the shoulder at a full tilt. Both layers read the same weight at a row, so they hang together. Hair that ends above the chin and the side locks are unchanged, and a model rigged before keeps its old hang until it is re-rigged. A re-rig replays stored `bakes` and `patches` as they are: a custom part baked to follow the back hair under the chin on `ParamAngleZ` (a low tail, hair cut `over: "body"`), or a patch on the hair at `ParamAngleZ`, was fitted to the old hang, so probe the new rig and bake or patch it again.
- Updated dependencies [67d30c7]
  - @ikijs/editor@0.42.1

## 0.44.0

### Minor Changes

- 7c47eb2: `cut_layers_from_illustration` takes an image model's layer decomposition of the picture (new optional `decomposition` input: the back hair, body, bare face and front hair, and the custom parts, as layer files). The landmark cut is built as before, then each large layer keeps the picture's own pixels where it is the visible one and takes the decomposition's pixels only where another layer hides it, the cut's own fill standing in where a layer drew nothing. The result and the text report a `decomposition` (registration, the pixels each layer took from the picture, the layers and the cut's fill) and five warn-level `decomposition.*` checks (registration, coverage, back hair hole and below, features left on the face) that never change `passed`. The tool makes no request itself. No `.iki` contract changes, and a cut without `decomposition` is unchanged. An older server's schema has no such key, drops it and prints no `DECOMPOSITION` line.

## 0.43.0

### Minor Changes

- bf9f7aa: `auto_rig_from_layers` takes `eyeSets`: eyes an image model drew for an expression (`squeeze`, `laugh` or `surprised`), each layer a PNG path the size of the role layers, shown instead of the normal eyes while that expression plays (see `@ikijs/editor`'s `eyeSets`). The set's crops go on the atlas under the ids of the parts that carry them, on the lossless page under `quantizeColors`. The result's `eyeSets` and one `EYESET <expression>:` line per set report what each added; an empty, wrong-size or missing layer, or an entry the rig refuses, comes back as `INVALID: eyeSets[i]…` with nothing written. Without `eyeSets` the rig is unchanged.
- d576593: New tool `lift_eye_set`: lifts the four layers of one `eyeSets` entry from an image model's redraw of the face with only the eyes changed. It registers the redraw to the picture with the paint search `merge_generated_layer` uses, finds the old eye's changed region from the cut's eye-family layers, and writes per side an eye layer (the new eye's paint) and a skin cover into a new `eyes_<expression>/` directory, with the `eyeSets` entry, a numeric report and `WARN` lines. `view_illustration_grid` takes `grid: false` to write the crop alone, with no grid lines or labels, as the picture is, to hand the image model.

### Patch Changes

- Updated dependencies [30b4a10]
  - @ikijs/editor@0.42.0

## 0.42.0

### Minor Changes

- 262f73c: `render_poses` takes an optional `background`, a hex colour (`#RGB` or `#RRGGBB`) painted under every image it writes: the pose PNGs and the sweep frames, hence the sheet's cells and the kymograph. It puts a model on a dark page, where a light rim on a layer's edge stands out. A malformed string is refused as `INVALID: background …` before anything is rendered (a value that is not a string is refused by the tool's input schema). Without it the renders stay transparent, as before.

### Patch Changes

- 33ad471: `cut_layers_from_illustration`'s `pockets` check now finds and lists the enclosed backdrop-coloured regions under 200 px that lie beside clear backdrop. The likely gaps (ringed by hair, showing the backdrop itself, clear of the face, not within the key's reach of a declared paint point) are listed largest first, each at a point to copy into `landmarks.backgroundSeeds`; the other regions it left are listed beside them, and a gap narrower than a canvas pixel is named in its own clause. All are counted in the check's value, so it now warns on most flat-backdrop pictures with hair. These smaller regions are only reported: they stay in the layers as before until the agent seeds them. A `paintSeeds` point now also stops a pocket's key when it lies anywhere in the region that key floods, which can be larger than the pocket. A region (or a pocket of 200 px or more) within the key's reach of a point declared on paint is listed for a look, without a point to seed, and a region narrower than a canvas pixel is named about a pixel, with no point. Looking at cut layers on a dark ground to find leftover backdrop follows a report from Hikari's import pipeline (JayDev-27).
- 207c12e: `IdleMotion` (and `IkiMotion`, which passes the model's parameters) now keeps the arms alive on a model that declares `ParamArmL` / `ParamArmR` / `ParamElbowL` / `ParamElbowR`: it writes each every update, a shoulder sway of about ±2° and an elbow bend of up to 6° toward the body, easing in from rest over 8 s, inside each declared range. `drivenParameterIds` lists them after the existing ids. A host that poses the arms itself must write them after `update()` every frame: a value written before `update()`, or only once, is now overwritten. A model without them, and an `IdleMotion` built without `parameters`, are unchanged, and no model's rng sequence changes: the arms draw nothing. An arm parameter whose default is not finite (a model that skipped the validator) rests at 0 in the idle, clamped into its range, as it does in the player's store. `checkPhysics`'s idle run moves the declared arms too, so a physics rig or chain that reads an arm parameter gets a different idle reading; no auto-rigged model has one. `@ikijs/mcp` bundles the engine for the physics report `auto_rig_from_layers` and `render_poses` return, which changes the same way. That an idle should keep the arms alive follows a report from Hikari (JayDev-27), a downstream app that renders with Iki.

## 0.41.0

### Minor Changes

- 1eb0f3f: Every auto-rigged model now declares two loops, `Listening` and `Thinking`, each with a description a host picks by. A host switches with `IkiMotion.setLoop` (`@ikijs/engine` 0.15.0).

  `Listening` is one 18 s clip keying AngleY and AngleZ: a held head tilt with small nods and a slow drift between them. The turn and the eyes stay the procedural idle's, so saccades, a host's gaze target and the head's turn toward it keep working; the head no longer follows a target up and down while listening. The `Nod` motion still plays over the loop. `Thinking` is one 9 s clip keying AngleX, AngleY, AngleZ, EyeballX and EyeballY: the head turned and tilted, looking up and aside. A held gaze target still takes `Thinking`'s eyes, so a host clears it while thinking. A model without gaze parameters gets `Thinking` without its eye curves.

  A model rigged before has no loops until it is re-rigged. A host on an older engine ignores the `loops` field.

  `@ikijs/mcp`: `describe_iki` lists a model's loops (name, clip count, the first clip's description, the animated parameter ids), and a rig the server writes declares the default loops.

### Patch Changes

- 75afeb1: A model declares loops, and a host switches between them.

  `@ikijs/format`: new optional `loops` map, shaped like `motions` (group name to clips). One loop is active at a time and `Idle` (`DEFAULT_LOOP`) is the one a model starts on. A loop takes over only the head and gaze parameters it animates; to still one, key it at a constant. A loop's first clip's `fadeIn` and `fadeOut` time a switch and, absent, are `DEFAULT_FADE_SECONDS` without the half-clip cap; they are not bounded by the clip's `duration`.

  Breaking, with no `IKI_FORMAT_VERSION` bump before 1.0: a model with `motions["Idle"]`, which earlier releases accepted and looped, is now refused. Declare it under `loops["Idle"]` instead. Every clip of a loop must animate the same parameters, so a multi-clip `Idle` whose clips keyed different parameters is refused even under `loops`; the fix is a one-key constant curve in the clips that lacked the parameter. `IDLE_MOTION_GROUP` is replaced by `DEFAULT_LOOP`.

  `@ikijs/engine`: new `IkiMotion.setLoop(group)`, which returns whether the loop exists, and `IkiMotion.activeLoop()`. A switch fades from the pose on screen, timed by the entering loop's first clip. `"Idle"` always exists: the model's `loops.Idle` when declared, else the procedural idle.

  Behavior change for a declared `Idle`: it used to still all five head and gaze parameters (`AngleX/Y/Z`, `EyeballX/Y`), whether it keyed them or not. Now the procedural drift and gaze continue on the ones it does not animate, and the head follows a gaze target on the axes it leaves. A model that wants one still keys it at a constant. `drivenParameterIds` always lists the head and gaze parameters.

  `@ikijs/mcp`: a model with `loops` validates and renders.

- Updated dependencies [1eb0f3f]
- Updated dependencies [75afeb1]
  - @ikijs/editor@0.41.0
  - @ikijs/format@0.15.0

## 0.40.1

### Patch Changes

- 64ae7d2: `merge_generated_layer` registers a drawing on its paint: over the `fitTo` paint the picture shows, it takes the scale and shift whose luma correlates best with the picture's, where that paint is at least 1% of the canvas and the best correlation at least 0.5, and falls back to the outline match otherwise. Matching outlines landed redrawn bodies up to 8 px off their paint (a redraw's silhouette is never quite the picture's), which showed as stepped lines where the merged paint met the picture's. A searched registration's `MERGE` line now ends `matched on paint (correlation <z>)` or `matched on outline`, and the structured `registration` carries `matched` and `correlation`. A recorded `registration` passed back still lands where it did.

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

### Patch Changes

- Updated dependencies [25af72e]
- Updated dependencies [fbc6264]
  - @ikijs/editor@0.40.0

## 0.39.6

### Patch Changes

- af74f34: Under `quantizeColors`, `auto_rig_from_layers` now keeps the lip set (`mouth_inner`, `lip_lower`, `lip_upper`, `mouth_teeth`, `mouth_tongue`) on the second, lossless atlas page beside the nose. At 256 colours a lip's soft shade took palette entries from the hair, the same way a soft nose's feather did: on a character with lavender hair it drew a lavender line under the lower lip at every opening and dashes across the tongue. The parts are small: the atlas grew 13–25 KB on five of the six corpus models, about 1 % of the model, and on one it shrank, since page 0 re-quantizes without the lips. A model rigged before keeps its old atlas until it is re-rigged.
- af74f34: A lip set now opens at its drawn width. The auto-rig used to widen its five parts to 1.2× on `ParamMouthOpenY`, the same as a single mouth drawing, but the open drawing is already wider than the tapered closed line, so at full open the corpus characters' mouths came out 25–34 % wider than at rest and read as stretching sideways. Without the widening they open 4–11 % wider, all of it from the drawing. A single `mouth` drawing and the `mouth`/`mouth_open` pair still widen to 1.2× (`mouthWiden`). A model rigged before keeps its old mouth until it is re-rigged.
- Updated dependencies [af74f34]
  - @ikijs/editor@0.39.2

## 0.39.5

### Patch Changes

- 3c9445b: The teeth of a lip set (`mouth_teeth`) no longer bend into the smile with the lips. On `ParamMouthForm` above 0 their top edge still follows the upper lip line, but their bottom edge stays as straight as drawn, so an open smile shows a band of teeth, taller toward the corners, in place of a white outline curling up into them. The rig reads the teeth's edges off their own paint, so `createLayerSetMeasurer` now records `rowRuns` for `mouth_teeth`; a layer without them reads as its crop. A frown and every other part are unchanged, and a model rigged before keeps its old teeth until it is re-rigged.
- Updated dependencies [3c9445b]
  - @ikijs/editor@0.39.1

## 0.39.4

### Patch Changes

- b1e7169: Every auto-rigged model now declares up to two more default expressions, `nervous` (which needs brows or the gaze) and `relieved`, and three more motions, `Flinch`, `Bounce` and `Droop`, each with a description a host picks by. The three motions also move the body (`ParamBodyAngleY`) where the model has one; a bust without a `body` layer gets their head curves only. A model rigged before keeps its old set until it is re-rigged.
- Updated dependencies [b1e7169]
  - @ikijs/editor@0.39.0

## 0.39.3

### Patch Changes

- 056a292: The bundled engine, which draws the `render_poses` page and builds the fold and physics reports, applies a part's `warp2d`, and the fold report sweeps its stop pairs and the shut smiling eye, so its pose count grows for such a model. `describe_iki` lists a part's own `warp2d` as `keyforms2d` (`parameterX`, `parameterY`, `stopsX`, `stopsY`), absent on a part without one; it is not a patch target. The fold report keeps a part's by-design closure (an eye or the mouth shut) only while it collapses to nothing: a part turned inside out at its shut pose (a ratio under -0.01) is a `FOLD` finding, not listed under `FOLDS expected:`, so the smile keyform's shut corner can no longer hide an inversion.
- Updated dependencies [3170e2b]
- Updated dependencies [77caf7a]
- Updated dependencies [5591dad]
  - @ikijs/editor@0.38.0
  - @ikijs/format@0.14.0

## 0.39.2

### Patch Changes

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

- Updated dependencies [07166ad]
- Updated dependencies [0c9a398]
  - @ikijs/editor@0.37.0
  - @ikijs/format@0.13.0

## 0.39.1

### Patch Changes

- 7569bc2: The measure's shoulder-cap check no longer tells an arm hung on a long neck to move onto the neck. When the cap falls short and the body is much narrower on the pivot's row than below it in its upper band (a pivot row under 0.6 of the widest row there), the warning says what it measured and gives both readings: if that row is the neck, move the arm's `cy` down by the px the shoulder line, read off `preview.png`, lies under that row; if it is the shoulders over a wider garment, move its `cx` toward the body by the px. An arm that passes the cap check is never warned. The composer's default pivot is unchanged: 0.12 of the body box's height under its top for every body.
- 7569bc2: The lip set carries no green fringe. The key leaves green in an antialiased edge pixel it has no ramp to read (a halo off the line from the ink to the fill, or a share it takes for the stroke's own shading), and the resize spreads it, so `lip_upper` and `mouth_inner` showed a green rim at every opening. `compose_layers_from_parts` and `cut_layers_from_illustration` now despill the colours the split writes within 3 px of the opening (its boundary and the neighbourhood the resize spreads the key over): a pixel's green is clamped to the larger of its red and blue, alpha untouched. The split still reads the frame as keyed, so no read of its shape or the fold's contract changes, and the interior's own colours and paint the key never touched (teal lip shading away from the opening) pass through as drawn. The measure's green check reads what is drawn on the opening's edge: a line pixel within 3 px of the cavity whose excess green at its own alpha is over 16 levels, where it read only opaque pixels over 40, which passed the fringe; flat key green (opaque, over 40) is still flagged anywhere, and the interior's own fill is never read. Its remedy is recomposing (free) before regenerating, and it names `mouth_interior.png` beside `mouth_keyed.png` when `mouth_inner` is the layer flagged.

## 0.39.0

### Minor Changes

- 5bb4430: A model can say what generated it. `IkiModel.generator` is an optional `{ tool, rigger?, plugin? }`, each a label such as `@ikijs/mcp@0.39.0` (not blank, at most 128 characters, no control character); `parseIkiModel` validates it and keeps it, so it survives a load and a save, and nothing reads it to draw. It is written once: a later edit in another tool keeps it as it is. `parseIkiGenerator` validates one on its own. The format version stays 1: a model without the field loads as before, and an older `@ikijs/format` loads a model that carries it and drops the field.

  `@ikijs/editor` exports `EDITOR_VERSION`, its own version, for a host to record as the rigger.

  `@ikijs/mcp`'s `auto_rig_from_layers` tool writes `generator` into every model: itself as `tool`, the installed `@ikijs/editor` as `rigger`, and as `plugin` the label in the server's `IKI_PLUGIN` environment variable when a plugin sets it (a value that is no label refuses the rig as `INVALID`). It is not a tool input. `describe_iki` returns it in the summary. The library function `autoRigFromLayers` writes one only when passed `generator` (`toolGenerator()` builds the tool's), so the same layers still give the same bytes across releases.

### Patch Changes

- Updated dependencies [5bb4430]
  - @ikijs/format@0.12.0
  - @ikijs/editor@0.36.0

## 0.38.2

### Patch Changes

- dcdb081: The auto-rig clips a brow to the face (`clip: { masks: ["face"] }`) when every opaque pixel of the brow lies on the face's. A brow slides farther on a head turn than the face's edge does, so the end of a brow drawn out to the temple used to show over the hair beside the face at a wide turn; now the face cuts it there. A brow drawn past the face's paint, or measured without `rowRuns`, is left whole. The rest pose keeps every opaque pixel of the brow; a soft edge pixel of a brow that lies on the face's own soft edge can be cut. `createLayerSetMeasurer` records `rowRuns` for `brow_L` and `brow_R`.

  A clipped part cannot occlude, so a custom part's `occlusion.by` that names the role of a brow drawn on the face is now refused where it was accepted. `render_poses` with `hideParts: ["face"]` now asks for such brows to be hidden with it, as it does for any clip mask.

- 1db97ce: `cut_layers_from_illustration` reads the upper lash's lower edge over the iris correctly under a lash drawn with flicks, a soft top edge or a lighter streak:
  - The lash's thickness beside the iris is read from the eye's inside (the first ink above the iris's centre row), where a flick above the lash used to be taken for the lash and make it read a few px thick. Over an iris as dark as the lash at its top, the lash's lower rows then went to the iris layer, and the `iris` check's "disc found" took the lash band in: an ellipse stretched up into the lash scored higher than one on the disc, and the hint asked for the ellipse to move up.
  - The lash's run of ink passes over a flick that stands clear of the lash, and carries on through a streak of up to six rows drawn along the lash in a paint lighter than its ink (though nearer the ink than the white), both over the iris and where its thickness is read.
  - A lower lid is carried across the iris only when its line shows on every one of the four columns beside the ellipse, each within a row of the last. The iris's own outline beside an ellipse set a pixel or two inside it used to be taken for a lid, and a band of the iris went to the lower lash.

  A cut can change where the picture's lash has those features: the iris, upper lash and lower lash layers split on the corrected edge.

- Updated dependencies [dcdb081]
  - @ikijs/editor@0.35.0

## 0.38.1

### Patch Changes

- 42f4817: Docs only: the package READMEs and npm descriptions carry Iki's new tagline, "the open Live2D alternative that rigs itself", and `@ikijs/mcp`'s description and keywords name the one-picture cut. No code change.
- Updated dependencies [42f4817]
  - @ikijs/format@0.11.1
  - @ikijs/editor@0.34.1

## 0.38.0

### Minor Changes

- a84089c: Rig a character you already drew as one finished picture. Two new tools take a single front-facing illustration (PNG, JPEG or WebP) to the role layers `auto_rig_from_layers` rigs, with no generated parts and no ML.

  `view_illustration_grid` writes a zoomed view of the picture on the 1100 px wide layer canvas with a labelled grid, so an agent reads exact coordinates off it, and draws a set of landmarks over it to check them.

  `cut_layers_from_illustration` cuts the picture in place from those landmarks: the eyes, brows, nose and mouth, the front and back hair, a side lock hanging in front of each ear (`hair_side_L` / `hair_side_R`, its root carried up under the bangs), the face and the body as role layers, and parts the rig has no role for (twin tails, a ponytail) as `custom/<id>.png`. Hair is told from skin by colour samples the agent places on each, and what each layer hides when the rig moves it (the forehead under the bangs, the hair behind the face, the neck behind the chin, the skin under each feature, the cheek under a side lock) is filled from the paint around it. Given the composer's lip-set inputs (`mouthKeyed` + `mouthInterior`), it writes a mouth that opens, placed on the drawn mouth's corners, in place of the drawn closed one. It reports numbers an agent acts on, each naming the landmark to move: whether the layers stack back into the picture, whether each seed and sample sits on its paint, whether each eye box and iris ellipse fits the drawing, whether each brow's band holds its brow, how much of each fill was made up far from any paint, whether the front hair is wider than the face, and whether each side lock's polygon holds hair, hides its root under the bangs and stays off the eye's outer corner; then the `measure_layers` checks a cut can act on, and `CUT pass` or `CUT FAIL`. Bad landmarks are refused as `INVALID: landmarks.<path> …`, and a refusal writes nothing.

## 0.37.1

### Patch Changes

- a2d872d: The procedural idle moves like someone sitting still rather than a loop. `IdleMotion`, and so `IkiMotion`, drops its fixed sines: the head drifts on seeded two-octave value noise through soft springs (up to about ±6° on the turn and ±4° on the nod and roll, faded in over the first 4 s), so it settles and pauses; the gaze holds a point, then jumps on stiff springs every 0.8–3.3 s, back to the viewer on 40 % of the jumps, and the head turns and nods after it (10° per unit of gaze), so the eyes lead and the head follows; 18 % of blinks come in pairs 70 ms apart; and each breath rises over the first 40 % of its cycle, falls back to 0 by 88 % of it and rests, draws its own length in 3.2–4.6 s, and lifts the head 1° at full breath. Under a declared `Idle` group the breath lift and the gaze follow go with the rest of the procedural head.

  New `IdleMotionOptions.parameters`, the model's declared parameters. When they include `ParamBrowLY` / `ParamBrowRY`, idle writes that brow every frame: its rest, dipping 0.06 below it with each blink. `IkiMotion` passes `model.parameters`, so a model that declares brows now has them in `drivenParameterIds` and written by idle, also under an `Idle` group (an `Idle` curve on a brow is written over the dip). A host that drives the brows itself writes them after `update()`. Known limit: under an expression that holds the eyes shut, the brows still dip on each idle blink.

  New `setGazeTarget(x, y)` / `clearGazeTarget()` on `IdleMotion` and `IkiMotion`: hold the idle's gaze on a point of the host's (a pointer, a face tracker), in `EyeballX/Y` units clamped to ±1, with the head following it as it follows the idle's own picks; a non-finite pair is ignored. On clear the gaze returns to the idle's current pick. Under a declared `Idle` group it moves nothing, and a host writes `EyeballX/Y` itself after `update()` as before.

  What a host sees change: `ParamBreath` rests at 0 (was 0.5) on the first frame and between breaths. The idle head now turns well past the old sway's ±3.5°, so a host that adds its own head motion on top of the idle (a pointer turning the head) stacks it on a larger drift plus the gaze follow; send the pointer through `setGazeTarget` instead. A seeded idle draws a different sequence from the same rng. `@ikijs/mcp` bundles the engine for the physics report `auto_rig_from_layers` and `render_poses` return, whose idle run goes behind the seeded procedural idle: its idle peaks, times and moves come out different for the same model. The `customParts` occlusion guidance in the tool description now says the idle turns through a switch placed a degree off rest.

## 0.37.0

### Minor Changes

- 5f8ff1e: The back hair follows the head. The head's shell used to stand nearly still (`backShare` 0.1: a slight drift against the turn, a tenth of the face's nod), so on a turn the front hair's held top lagged its strands over the face and kinked them, and looking down the bangs dropped inside a crown that stayed, which made the head taller. `backShare` is now 0.3 and with the head on both axes: the back hair turns 0.036 hh with the face plate's 0.12 and nods 0.054 / 0.03 hh with its 0.18 / 0.10. The front hair's held edges move with it, and the outline the front hair draws never turns less than the back hair does (`hair.outlineFollow` 0 used to hold it still). Under the front hair's cap, the rows down to the eyes now ease out a cap row's whole hold, its cut as well as its blend; a row held by its cut alone used to hand the cut back in the one row under it. Every model rigged again from the same layers changes: its hair's outline shifts a little with the head, and the front hair rides the face further out. `DEFAULT_TURN_TARGETS.eyeShift`, which is read against that outline, is 0.18 (was 0.23). A custom part anchored on a hair layer has to have its `bakes` measured again: stops are total landed displacements, so ones measured before miss the anchor by its new motion and fail the gate's TIE.

### Patch Changes

- Updated dependencies [5f8ff1e]
  - @ikijs/editor@0.34.0

## 0.36.1

### Patch Changes

- 1233151: The forehead stays under the bangs on a head turn. The front hair's outer edge holds the head's outline while the face plate slides under it, so bangs that only just cover the forehead's sides let it out past them on the far side (up to 11 px at ±30 on the twin-tailed character). Above the eyes, a row where the front hair's outer edge lies at or outside the face's outline now holds the far side of the plate back, so that its outline lands no further out than that edge (within a pixel, as rendered), easing in to nothing toward the eyes' outer corner. The hold spreads to the rows within about three mesh cells of such a row, so the outline next to it turns a little less than the plate too, also where it shows. A layer set none of whose rows needs it — the hair covers the outline by more than the plate out-turns it, or the outline already shows past the hair at rest — rigs byte for byte as before; the turn fit is unchanged either way, and with a hold the report's side-lock numbers read the held plate. It needs the face's and the front hair's `rowRuns`.
- Updated dependencies [1233151]
  - @ikijs/editor@0.33.1

## 0.36.0

### Minor Changes

- 4b84c14: New rig-plan field `turn.farEar`: how far the far ear's outer edge follows the face on a head turn, as a share of the face plate's slide (0 to 1, default 0). At 0 the ear holds and the head slides over it, so about half of a default-sized ear goes under the face; at 1 it rides with the face and stays whole. The default is unchanged, so a rig with no rig plan comes out the same.

### Patch Changes

- 416cef6: An ear the face layer paints is cut off the head where the head's outline is. The ear's band ended on the first row that stepped back in, which on a lobe sloping toward the head is still on the lobe, so the line under the ear ran out over it and the head island carried a wedge of the ear (up to 10 px on the twin-tailed character) that slid over the held ear on a turn. The band now ends on the last row that steps in within an ear's least height of the first. On a face drawn without a neck the head island also runs 3 px past that line, with a mesh column where the edge ends, so a cheek's drawn outline stays whole on the head instead of being halved along the cut. A model rigged again from the same layers differs at its ears' roots, and its far ear shows less at a full turn where the wedge used to stand in for it.
- Updated dependencies [416cef6]
- Updated dependencies [4b84c14]
  - @ikijs/editor@0.33.0

## 0.35.1

### Patch Changes

- f71f38b: The far ear goes partly under the face on a head turn, about half of an ear of the default layout's size (a narrower ear goes further under). An ear the face layer paints used to keep almost all of its width at a full turn: its outer edge moved half the plate's slide and the ear narrowed to 0.8. Its outer edge now holds (`earFar` 0) while the head slides over it, and it narrows to 0.9 of its width by a value of its own (`earFore` 0.1, no longer the eyes' `fore`). A model rigged again from the same layers turns differently at its ears. One more thing moves with it: a `turnTargets.silhouetteRatio` passed for a face drawn without hair and with ears is clamped less than before, since the head now only has to stay on the held ear, not to keep up with a moving one, so such a plate can narrow further.
- Updated dependencies [f71f38b]
  - @ikijs/editor@0.32.1

## 0.35.0

### Minor Changes

- 10a8831: The custom gate excuses a reading only where it can establish that the player hides what the reading measures. For a custom part that declares `occlusion`, at a pose where the part is fully hidden across the stretches to the neighbouring sampled values of the key parameter (the default, the part's bake stops and its occlusion's stops) on both sides, `TIE` and `SLIDE` leave the pose out when the whole ring around the tie lies under the paint of an occluder the player draws at full alpha, and `EXPOSED` does not count a hidden-art pixel under that paint. An occluder that fades (an `opacity` binding, a transform opacity or a colour alpha under 1) gives no cover; an amount under 1 is judged in full; `FOLDS`, `RIGID` and `TIP` read every pose. A new `CUSTOM <id> HIDDEN:` line, after `EXPOSED`, reports the occluders and which give cover, the amount at rest, where it leaves its rest value and reaches 1, and how many poses `TIE` and `SLIDE` left out; it never fails the gate, and a part without `occlusion` reads as before. The `gate` result carries it as `hidden` on the part.
- c4125fd: `auto_rig_from_layers` takes `occlusion` on a `customParts` entry (`{ by, parameter, stops }`, `by` as roles of the set) and reports it: the result's part carries it, and its `CUSTOM <id>:` line ends with what hides it. `render_poses`'s `hideParts` refuses a part that a part which stays names in its `occlusion.by`, as it does a clip mask. An older server refuses the key as an unknown key.

### Patch Changes

- b45e95a: `render_poses` draws a part's `occlusion` through the bundled engine.
- Updated dependencies [ebf6499]
- Updated dependencies [36ce8a1]
  - @ikijs/editor@0.32.0
  - @ikijs/format@0.11.0

## 0.34.0

### Minor Changes

- 66b7333: `auto_rig_from_layers` takes `bakes`, lattices that move the custom parts when a parameter does (`RigBakes` in `@ikijs/editor`: `targets`, optional `meshes`), and `customParts[i].rigid`. A stop is the part's total landed displacement in canvas px, so a neighbour's displacement as `probe_rig` measures it is written as it is; the landing is exact at rest, at each stop and at an end key at the range end holding the outermost stop, and between keys it is interpolated (under the head's roll it bows by about a pixel per 15°). Before the file is written the rig is landed through the engine at every stop and at the range end each side holds its outermost stop to, and compared with what the generator was asked for: a stop off by 0.1 px or more is `INVALID: BAKE ERROR <part> <param>=<value>: …` and nothing is written, as is any `bakes…` input the rig refuses. Otherwise one `BAKE <part> <param>: <n> vertices, stops …, error <max> px` line per part and parameter follows the `CUSTOM` lines, and the result's `customParts.bakes` carries the same numbers. A rig with `customParts` and no `bakes` writes the same file as before.
- 471bc1b: `auto_rig_from_layers` measures each custom part after it writes the model and ends its text with the gate: `CUSTOM <id> FOLDS|TIE|SLIDE|EXPOSED|RIGID|TIP: …` lines, then `CUSTOM GATE pass` or `CUSTOM GATE FAIL: <part LINE, …>`, always the last line. Over the engine's fold poses, each of the part's own stops and every combination of the stops of each pair of parameters it is baked on, it reads the part's least triangle area ratio (≥ 0.1), the displacement of its tie against the anchor's where the head does not turn (≤ 0.005 face widths) and where it does (≤ 0.1, and the tie stays within 0.015 of the anchor's paint), the hidden art that shows where the head does not turn (≤ 0.0009 face widths²; where it turns the count is printed without a limit), and, for a `rigid` part, its bend (≤ 0.0025). `TIP` reports where a part's free end lands per baked parameter and never fails. The result's `customParts.gate` carries `ok`, the limits and each measure. The model is written whether the gate passes or not, and folds and physics for the rest of the model stay report-only. `checkCustomGate` and `formatCustomGate` are exported.
- 4967007: `auto_rig_from_layers` takes `customParts`, parts the auto-rigger has no role for (twin tails, a hairpin), each `{ id, path, anchor, tie, after, deformer? }` with `path` a canvas-sized PNG. A custom layer is never role-parsed or measured, so its name is free and it does not widen the head the turn is fitted to; it counts toward the layer and pixel limits. All custom parts share one extra atlas page, the last, quantized on a palette of its own, so the other pages keep their bytes. The result carries `customParts` (`parts`: `id`, `box`, `mesh`, `order`, `page`, present whenever the input was passed, `[]` included) and one `CUSTOM <id>: …` line per part after the `HAIRSIDE` lines. An empty or wrong-size layer, or an entry the rig refuses, is `INVALID: customParts[i]…` and writes nothing. A rig without `customParts` (absent or `[]`) writes the same file as before. `measure_turn_reference` now says a pair showing a custom part across the eye row reads a wider head than the rig fits to.
- 1fc28d8: New tool `probe_rig` measures a rigged `.iki` without rendering it, through the engine's `landParts`. A query is `{ op: "land" | "displacement", part, points, pose? }`, where each canvas-px point of a part lands in a pose (a point outside the part's mesh is `null`; unnamed parameters stay at their defaults and a value is clamped to its range), or `{ op: "paint", path }`, the opaque runs per canvas row of a canvas-sized layer PNG, read from the file and not the atlas. `outputPath` (a `.probe.json` under the working directory) writes the results to a file and returns a line per query. A refusal is `INVALID: queries[i].<field> …`. `resolveOutputPath` takes the extension it requires, `.iki` by default.
- 2456c29: `render_poses` takes a `roll` sweep preset in `sweeps` (`ParamAngleZ` on the turn's eased curve, 0 to -30 to +30 to 0 over 3 s, physics running, idle off; a nine-frame sheet labelled by angle and time, no kymograph; it adds no `SWEEP` line and changes none) and `hideParts`, part ids left out of the drawn frames of the call while the fold, physics and sweep reports still read the whole model. An id the model lacks, or one that is the clip mask of a part that stays, is `INVALID: hideParts[i] …`. `sweep` stays `turn` only.

### Patch Changes

- Updated dependencies [4fdc0fa]
- Updated dependencies [ea02df5]
  - @ikijs/editor@0.31.0

## 0.33.1

### Patch Changes

- 5ccb2e7: Side locks hang under a roll. A `hair_side_L` / `hair_side_R` lock is now turned back toward plumb about the point where it leaves the bangs, by 45 % of the roll: none on the root the bangs hide, all of it past the root band, the lock below keeping its length and width. Before, its hang developed over a head height below the chin, so a lock ending near the chin or the collar rolled with the head almost rigidly (about 3 px at the tip of one reaching the collar, now about 35). A rigged model with side locks changes at `ParamAngleZ`; one without them rigs byte-identically.
- Updated dependencies [5ccb2e7]
  - @ikijs/editor@0.30.1

## 0.33.0

### Minor Changes

- b121764: Side locks: `compose_layers_from_parts` composes one optional `hair_side.png` (the front side lock on the screen left, hanging beside the ear, its root at the image's top) into both locks — `hair_side_R` as drawn and `hair_side_L` mirrored — placed by `layout.hair_side_L` / `layout.hair_side_R`, which move and scale with the face like its features; without the file both roles are listed in `skipped`, and `mirrorParts` accepts `hair_side.png`. `measure_layers` checks a lock's placement and drawing: a root showing past `hair_front` at rest, a lock over its eye's outer corner, bare pixels behind the lock's inward lean on the turn away from it, two locks drawn in one image, and a lock without `hair_front`, each naming the free `layout` move, where one exists, before the billed one. `auto_rig_from_layers` accepts the roles (each needs `hair_front`) and, with side locks and a `nose`, prints report-only `HAIRSIDE cover <role>` / `HAIRSIDE tail <role>` lines after the `PHYSICS` lines (the result's `turn.hairSide`); `formatHairSideReport` is exported. A server before this version refuses `hair_side_*` layers and `layout.hair_side_*` keys as unknown roles.

### Patch Changes

- Updated dependencies [b121764]
  - @ikijs/editor@0.30.0

## 0.32.0

### Minor Changes

- d6ab99a: `render_poses` gains `sweeps`: more sweeps in one call, with the new `turn-nod` preset (the box through every `ParamAngleX` × `ParamAngleY` stop, its by-angle sheet, no kymograph). The sweep `manifest.json` is now version 2 (per-frame `values` for several parameters, `theta` dropped), a reused sweep dir's earlier files are cleared before a run, and every sweep object carries `nod` with the report-only `SWEEP nod` / `SWEEP corner` lines. `sweep` is unchanged on the wire; a server before this version strips `sweeps`.

## 0.31.1

### Patch Changes

- 976d362: The front hair turns with the face as one piece, its crown included, while the back hair holds only the cap's edges. On the turn the cap's blend toward the back hair's motion is now per vertex column: it holds each bound edge of a cap row (one its back hair stops holding on the nod — a twin-tail back hair's notch beside the dome, a tucked temple) and falls in toward the axis as fast as each cell can lean, so the bangs over the face keep riding the face plate. Before, one such edge held its whole row, the bangs over the face included, and the ramp below it carried that lag down to the eyes' top: on a twin-tail set the cap stayed nearly still and the bang tips moved 0.6 of the face. The crown (above the face plate's top) now turns as the cap's top row, column by column, instead of easing to the back hair's motion toward its top, so nothing leans between crown and cap and the parting moves with the face; it binds nothing of its own, so where the back hair above it is thinner than its slide its top edge draws the head's top outline. Rigs whose cap rows bind, or whose crown eased, change on re-rig.
- Updated dependencies [976d362]
  - @ikijs/editor@0.29.0

## 0.31.0

### Minor Changes

- 1efa4f1: `render_poses` takes an opt-in `sweep` (the `turn` preset): an eased ±30 `ParamAngleX` turn with the hair physics running and the idle off, written to `<outDir>/<name>/` as 90 frames, `manifest.json`, a nine-frame `sheet.png`, an eye-row `kymograph.png` and a flipbook `index.html`, framed by a fixed `crop` or the standard shots. The text lists its paths and adds report-only `SWEEP` lines (amplitude, centre-crossing kink, lead over the face plate, pop) computed from the engine's geometry with the new `landParts`, which the Node bundle now carries; the result gains `sweep`. A server before this version strips the `sweep` input and renders the stills alone.

## 0.30.0

### Minor Changes

- 33d868e: BREAKING (0.x): `auto_rig_from_layers` takes `rigPlan` in place of `style`, and refuses a passed `style` (even `{}`) as `INVALID: style was removed: pass rigPlan — …` with the old-knob-to-new-path map, rather than dropping it. The result gains `rigPlan` (`requested`, `effective`, `clamped`, `overriddenBy`) and the text prints a `RIGPLAN:` line after the path. New tool `describe_rig_plan` lists the plan's fields with their defaults, ranges, recommended spans, steps and poses.

  `rigPlan.turn` takes `eyeForeshorten` and `noseLead` (turn only); `describe_rig_plan` lists eight fields, the two new ones `provisional`, and the `RIGPLAN:` line reports them like the rest.

### Patch Changes

- Updated dependencies [33d868e]
  - @ikijs/editor@0.28.0

## 0.29.0

### Minor Changes

- 3eac58d: `list_standard_parameters` gains `ParamHairBackSway`. Models rigged with both hair layers declare it and a third `hairBack` spring, so `auto_rig_from_layers` and `render_poses` print three `PHYSICS` lines, and the front springs drive the front hair only.

  Rigged models swing the hair wider (tip travel 0.08 → 0.24 hh) with firmer springs (ζ 0.40), so `render_poses` and `auto_rig_from_layers` report larger `PHYSICS` displacements.

### Patch Changes

- 568139e: `render_poses` and the physics report bundle the engine fix that makes a lag output follow the frame's time instead of saw-toothing with the number of fixed sub-steps due that frame.
- Updated dependencies [3eac58d]
- Updated dependencies [3eac58d]
  - @ikijs/editor@0.27.0
  - @ikijs/format@0.10.0

## 0.28.0

### Minor Changes

- b4af5c3: `list_standard_parameters` lists `ParamAmbientSway` (29 entries): the slow zero-mean drift the engine's idle writes for physics rigs to follow. Rigged models declare it, and a spring's `PHYSICS` line lists every input of its rig. The bundled engine (the `render_poses` page and the physics report) plays a rig's `lag` inputs and steps each input of a multi-input spring alone, reporting the run that moves the parts most.

### Patch Changes

- Updated dependencies [b2b07a6]
- Updated dependencies [bb44a3e]
  - @ikijs/editor@0.26.0
  - @ikijs/format@0.9.0

## 0.27.0

### Minor Changes

- 19e5201: `auto_rig_from_layers` and `render_poses` report the model's physics: both results carry a new `physics` field, the engine's `checkPhysics` over the model's own rigs (a `render_poses` call's `poses` do not enter it), and both texts end with it after the fold report — one `PHYSICS` line per spring and per chain segment, reading `ok`, `frozen` or `unstable`: the rig and `input -> output`, the step's setting (the input held at its far end for 5 s) with the output's peak, when, its final value and the largest part move in model px with what it drives, then the 30 s idle's peak, when and move, and ` — <why>` when flagged (drives nothing, no input range, under 1 model px over the step, a pin outside the range for a second, a finiteness-guard reset, a spring's step map over radius 1 or on its undamped boundary) — or `PHYSICS: no rigs`. The auto-rig's two hair-sway springs, which a `hair_front` layer brings, read `ok`. A chain that grows yet stays finite and inside its range is not flagged yet; it shows in the numbers only. Report-only: nothing refuses a rig or fails a render.

  The check ships in the package's Node build, which inlines the workspace engine as it already does for the fold check. No format change.

## 0.26.1

### Patch Changes

- 74fff4b: `compose_layers_from_parts`'s eye split drops the lid's skin drawn attached above the eye white from the sclera, the iris's clip: a warm light band over the lash that meets the white at the corners, cut in the columns that have a lash (a band over a lash-free column, such as the tear duct, stays, so the white's own warm shading keeps its alpha). Half blink no longer shows a band of iris above the folding lash, and a taller iris no longer pokes above the lash at rest. The eye's frame and the lash layers are unchanged.
- Updated dependencies [0eea7b2]
  - @ikijs/editor@0.25.1

## 0.26.0

### Minor Changes

- c8b96db: `auto_rig_from_layers` takes `patches`, the editor's rig patch ops, inline: each is replayed on the fresh rig, echoed as a `PATCH` line between the path and the fold report, and returned in the result's `patches`. An op the rig refuses comes back as `INVALID: patches[i]…` and nothing is written.

  `describe_iki` takes `modelPath` (exactly one of it and `model`) and shows the patch writer's view: each part's rest `box` in model px and `bustBox` in bust-render px, its `warps` and their stops, each `warp2d`'s `stopsX` and `stopsY`, and the result's `faceWidth` and `bustScale`.

  `render_poses` takes `poses`: caller-named poses (`name`, `values`, optional `crop` in model px, clamped to the canvas) rendered instead of the standard set, and swept by the fold report after the engine's own poses.

  No engine or format change.

### Patch Changes

- Updated dependencies [c8b96db]
  - @ikijs/editor@0.25.0

## 0.25.0

### Minor Changes

- 81230b8: `auto_rig_from_layers` and `render_poses` report the model's folds: both results carry a new `folds` field, the engine's `checkFolds` over its own pose set, and both texts end with it — a `FOLD` line per warp grid or mesh part that flips or collapses at some pose (its cell or triangle, the ratio, the pose as its parameter settings, where it rests in model space and in model px from the top-left) or `FOLDS: none over N poses`, then a `FOLDS expected:` line naming the closures the auto-rig draws on purpose: `eye_L` and `lash_lower_L` shut by `ParamEyeLOpen`, `eye_R` and `lash_lower_R` by `ParamEyeROpen`, and `mouth_inner`, `mouth_tongue`, `mouth_teeth`, `lip_lower` and `lip_upper` with `ParamMouthOpenY` at 0. Report-only: a fold never refuses a rig or fails a render. `render_poses` also returns `modelCanvas`, the model's own canvas, whose top-left the fold lines' px are measured from.

  `render_poses` adds a `stress` shot after `combined`: every head angle at −30 with the mouth open, both eyes at 0.5, the brows at opposite extremes and each body angle the model declares at −10. `combined` is unchanged.

  The package's Node build now inlines the workspace engine for the fold check, as its page script already did; `@ikijs/format` stays external. No format or engine change.

## 0.24.0

### Minor Changes

- 966fc22: New `render_poses` tool: renders a rigged `.iki` into the character loop's pose PNGs with the real engine, through the installed Chrome, Edge or Chromium run headless (no Playwright). The package now bundles the workspace engine into a page script (`dist/render-page.global.js`) for it. No engine or format change. The new tool needs Node 22 or newer (the other tools still run on older Node).

## 0.23.2

### Patch Changes

- 9edc525: The READMEs name the plugin as a Claude Code / Codex plugin, `@ikijs/mcp`'s README shows how to register the server in Codex, and its npm keywords add `codex`. No code changes.
- Updated dependencies [9edc525]
  - @ikijs/format@0.8.1
  - @ikijs/editor@0.24.1

## 0.23.1

### Patch Changes

- a9c9dac: `auto_rig_from_layers` packs a tall full body wider before refusing the page (up to 4096 px a side), so a set that fits at some width up to that side, in the packer's shelf order, no longer fails on the page's height. Every set that packed before packs identically.
- Updated dependencies [a9c9dac]
  - @ikijs/editor@0.24.0

## 0.23.0

### Minor Changes

- 8d1593d: `compose_layers_from_parts` cuts the interior's light paint (luma 100 and over) into `mouth_teeth` (above each column's middle) and `mouth_tongue` (below it) on `mouth_inner`'s frame; both are listed in `skipped` when the interior has no light paint. `mouth_inner` keeps the dark cavity, with the light paint replaced by the cavity's fill and a soft edge from the key's coverage (under alpha 128, so the fold's contract reads it as before). `preview.png` and `preview-pose.png` draw the closed line as the rig shapes it, thinned and tapered; the flick's sideways pull is not previewed.

  `measure_layers` gains three checks on `mouth_teeth` / `mouth_tongue`: present without the lip set, not on the canvas size, and a box reaching outside `mouth_inner`'s.

  This is a pre-1.0 change to the composed output: recomposing the same parts with this release writes a different `mouth_inner`, the two new layers and different previews from @ikijs/mcp 0.22.0's. Layers already on disk are unchanged until recomposed. Parts drawn for 0.22.0 keep composing (an interior with no light paint writes no teeth or tongue), and every legacy parts dir composes byte-identically.

### Patch Changes

- Updated dependencies [8d1593d]
  - @ikijs/editor@0.23.0

## 0.22.0

### Minor Changes

- 877332e: `compose_layers_from_parts` takes `mouth_keyed.png` (the open mouth, its inside flat #00FF00) and `mouth_interior.png` (the cavity, teeth and tongue), and writes `mouth_inner`, `lip_lower` and `lip_upper` on one frame (`layout.mouth_inner`, in `mouth_open`'s place by default). The keyed mouth is keyed at the source size, each mixed pixel read against the far end of its own colour ramp, so the line's antialiasing becomes alpha and no opaque fringe is left. It is split at the composed size, so the fold's per-column contract holds by construction, and the composer asserts it through the editor's own reader. The outline's side wall beside the opening folds with the interior (its rows join `mouth_inner`), so the closed line ends at the line's own ends with no wall left at the corners. The interior is trimmed of any lips it drew and fitted into the opening over a cavity fill, grown sideways only under ink and never up. An opaque-on-white interior keeps its near-white teeth, since only the border-connected white ground is keyed.

  The composer refuses one file without the other, a mix with `mouth.png` or `mouth_open.png`, no green, green outside the opening, an outline that is not closed, an opening too small to fold, more than one opening, no skin under the opening, and an interior that is only lips, opaque on a non-white ground, or on a white ground too noisy or shaded to key (a fake-transparency checkerboard, for one). `preview.png` and `preview-pose.png` show the lip set closed as the rig draws the rest pose: the smooth closed line, each lip column shifted by the lip mesh's own rest field at the column's centre (`mouthRestShift` on the written layers, measured as `auto_rig_from_layers` measures them), which is what the mesh draws there.

  `measure_layers` gains the lip checks: a partial or mixed set, canvas sync, the per-column contract (gap, no line, skin gap, no interior), an opening too narrow or too short, an upper line under 2 px, green left over, and an interior with holes. It reports the opening's size and the fold's dead zone (`lips: opening W px wide, H px tall at its centre under a L px line — no slit below MouthOpen v`). The lip roles are exempt from the edge and flat-cut checks.

  This is a pre-1.0 change to the parts dir: `mouth.png` is no longer unconditionally required, and a parts dir needs `mouth.png` or the keyed pair. Every parts dir that composed before composes byte-identically.

### Patch Changes

- Updated dependencies [877332e]
  - @ikijs/editor@0.22.0

## 0.21.0

### Minor Changes

- 443fe9a: `auto_rig_from_layers` accepts a layer set with the lip set (`mouth_inner`, `lip_lower`, `lip_upper`) in place of `mouth`, and rigs it through the new `@ikijs/editor` so the mouth folds open like the eyelid. It refuses a partial lip set and a lip set mixed with `mouth` or `mouth_open`; the tool description says so. `compose_layers_from_parts` does not emit the lip set yet.

### Patch Changes

- Updated dependencies [443fe9a]
  - @ikijs/editor@0.21.0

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
  - @ikijs/editor@0.20.0

## 0.19.1

### Patch Changes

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

- Updated dependencies [81c6e64]
  - @ikijs/editor@0.19.0
  - @ikijs/format@0.7.0

## 0.19.0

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

### Patch Changes

- Updated dependencies [9e5f930]
  - @ikijs/editor@0.18.0

## 0.18.0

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
  - @ikijs/editor@0.17.0

## 0.17.2

### Patch Changes

- Updated dependencies [d870f84]
  - @ikijs/format@0.5.0
  - @ikijs/editor@0.16.1

## 0.17.1

### Patch Changes

- Updated dependencies [7a81d9a]
  - @ikijs/format@0.4.0
  - @ikijs/editor@0.16.0

## 0.17.0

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
  - @ikijs/editor@0.15.0

## 0.16.0

### Minor Changes

- e975846: `compose_layers_from_parts` places the face and its features by new defaults, so a new character's first compose starts from a placement that reads naturally. The face, eyes, irises, lashes, brows, nose and mouth take the hero character's own tuning (bob). Bob wears no blush, so the blush keeps its old rule relative to the eyes (just outside each eye's centre, below its row), picked on bob's face. The hair and torso defaults do not change.

  The features' defaults are now proportions of the face: a layout that moves or resizes the face through `face.cx`, `cy` or `w` carries the blush, nose, mouth, eyes, irises, lashes and brows with it, scaled by the face's width. A feature's own override still names canvas px, and a layout that leaves the face alone places them exactly at the values below.

  A layout that leaves one of these keys out now lands that part at its new default. To keep a character composed earlier where it was, set the old value in its layout. A layout that moved or resized the face and set its features' keys keeps them; one that moved the face and left a feature's key out now moves that feature with the face.
  - `face.cy` 437 (was 475). The face is drawn without a neck, so its box is the skull and sits above the eye row.
  - `eye_*` / `lash_*`: `cx` 636 / 464 (was 657 / 443), `w` 98 (was 128).
  - `iris_*`: `cx` 631 / 469 (was 653 / 447), `cy` 480 (was 475), `w` 50 (was 72).
  - `brow_*`: `w` 105 (was 135).
  - `nose`: `w` 20 (was 40). With no `cy`, its tip now lands 0.66 of the way from the eye row to the mouth's (was 0.86).
  - `mouth` / `mouth_open`: `cy` 594 / 596 (was 619 / 621), `w` 76 (was 68).
  - `blush_*`: `cx` 641 / 459 (was 662 / 438).

## 0.15.0

### Minor Changes

- af00e40: `compose_layers_from_parts` now gives an eye its lower lid. The dark pixels in the lower part of `eyewhite.png` were recolored white in the sclera and dropped, so a composed eye lost its lower lid line, and a lash drawn hanging below the white showed as a white flick. Those pixels now become their own layers, `lash_lower_L` / `lash_lower_R`, which draw over the iris. They are placed on the sclera's frame by the `eye_*` layout and have no `layout` key of their own. The sclera keeps those pixels as drawn, so its shape, and every placement and measurement read off it, is unchanged. An eyewhite with no dark lower lid writes no lower-lash layers and lists them in `skipped`. Recomposing an existing parts dir adds the two layers and recolors the sclera's lower edge; `auto_rig_from_layers` rigs them through the new `@ikijs/editor`.

### Patch Changes

- Updated dependencies [af00e40]
  - @ikijs/editor@0.14.0

## 0.14.0

### Minor Changes

- 037505c: Depends on the new `@ikijs/editor`, so `auto_rig_from_layers` rigs with that release's new defaults: a model it rigs from this release turns, nods, rolls, blinks, gazes, opens its mouth, raises its brows, breathes and sways by new amounts. The `style` description now names the new `hairFollow` (1) and `blink` (0.6) defaults, and the tool descriptions no longer cite a Live2D profile. The `.iki` format does not change, and models rigged earlier are untouched until they are rigged again.

### Patch Changes

- Updated dependencies [037505c]
  - @ikijs/editor@0.13.0

## 0.13.5

### Patch Changes

- 41d5dc4: Depends on the new `@ikijs/editor`, so a model it rigs from this release moves as that release's changeset describes: where its hair layers carry `rowRuns`, the front hair's cap on the turn goes no further outside the back hair than the nod alone puts it, and where its plate paints ear islands, the far ear narrows to 0.83 of its width at ±30 where the head leaves it room, and less where it does not (a fitted turn that would narrow the head too far to cover it is limited, and reported as clamped). The `.iki` format does not change, and models rigged earlier are untouched until they are rigged again.
- Updated dependencies [41d5dc4]
  - @ikijs/editor@0.12.2

## 0.13.4

### Patch Changes

- 1d2834e: The npm descriptions, keywords and READMEs now lead with what Iki is: the open Live2D alternative that AI can build — free and MIT-licensed, with an open `.iki` format and a Claude Code plugin that draws and rigs characters. No code changes.
- Updated dependencies [1d2834e]
  - @ikijs/format@0.2.1
  - @ikijs/editor@0.12.1

## 0.13.3

### Patch Changes

- Updated dependencies [09ab7bd]
  - @ikijs/editor@0.12.0

## 0.13.2

### Patch Changes

- Updated dependencies [40592b7]
  - @ikijs/editor@0.11.0

## 0.13.1

### Patch Changes

- 534156b: `compose_layers_from_parts` no longer lets a stray speck beside a part's drawing set the part's box. A faint mark detached from the drawing, one that never reaches alpha 128 and covers under 1 % of the part's pixels, such as residue a background removal left, is cut out with the margin it widened, so it can no longer pull the part off its `cx`/`cy` or shrink it under its `w`. On one generated torso it had placed the torso 32 px off centre. A part with such a speck now composes centred and at its full size. Every other part composes byte-identically, and a detached stroke that reaches alpha 128 (a wisp, a strand) is kept.

## 0.13.0

### Minor Changes

- ffe678a: `compose_layers_from_parts` composes a cheek blush pair, `blush_L` and `blush_R`, from one optional `blush.png` drawn as the screen-left blush (it is mirrored for `blush_L`; pass `mirrorParts: ["blush.png"]` if it was drawn facing the other way). Both are new `layout` keys, so the pair can be retuned per character. It draws over the face and under the nose, and a parts set without `blush.png` raises no warning.

  `compose_layers_from_parts` also drops a light mark drawn detached above the eye white, such as a double-eyelid crease, from the sclera, which is the iris's clip, so the iris no longer shows through it as a dashed line at half blink. Dark strokes there still count as lash ink, as before.

### Patch Changes

- Updated dependencies [ffe678a]
  - @ikijs/editor@0.10.1

## 0.12.1

### Patch Changes

- c8d0f83: The `measure_layers` "nose: missing" warning, the `compose_layers_from_parts` description and the README now describe the 0.12 rig: a layer set without a `nose` still turns its head on the default profile — what it lacks is the nose leading the turn and the turn fit (`turnTargets` is inert, no `turn` report).

## 0.12.0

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

### Patch Changes

- Updated dependencies [7a9b3c0]
  - @ikijs/editor@0.10.0

## 0.11.3

### Patch Changes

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

- Updated dependencies [1220ac5]
  - @ikijs/editor@0.9.0

## 0.11.2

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

- Updated dependencies [ec2bec2]
  - @ikijs/editor@0.8.1

## 0.11.1

### Patch Changes

- 2cc9fc4: `compose_layers_from_parts` now sizes and places a nose whose dense core is a
  speck — under a quarter of its trimmed part's width or height, such as a lone
  nostril mark — as a whole part, instead of blowing that speck up to
  `layout.nose.w`, and its inline report warns with that source-part verdict;
  `layout.nose`'s `w`/`h` then size the whole part, feather included. Its report also warns when the composed layer's own core is a speck of
  its crop even though the source part's was not. `measure_layers` flags a
  composed nose layer whose core is a speck of its crop — the layer
  `auto_rig_from_layers` acts on.

  `auto_rig_from_layers` hands the rig no such core: the crop stands in for the
  nose's turn landmark and tilt pivot, and `noseCore` is absent. The rig always
  succeeds. Noses whose core is not a speck — opaque line/dot noses, soft
  shaded noses — compose and rig exactly as in 0.11.0.

  The `turnTargets` description now states when a `silhouetteRatio` refusal
  offers no range: when no ratio in [0.5, 1.5] renders on the layer set, the
  refusal names the whole range rather than a narrower one, so leave the field
  out — a defaulted one clamps.

## 0.11.0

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

### Patch Changes

- Updated dependencies [a136de4]
  - @ikijs/editor@0.8.0

## 0.10.0

### Minor Changes

- 98fca40: `compose_layers_from_parts` takes a new optional `mirrorParts` — part files to
  flip left-right as they are read, e.g. `["eyewhite.png"]`. It flips the
  source, so every role cut from it flips together and an eye's sclera and lash
  stay in one frame. A part drawn facing the other way is now a free fix rather
  than a billed regeneration. An entry that is not a part file (a typo, or a role
  such as `eye_L`) is rejected as `mirrorParts[i]: unknown part …`.

  The composer reads `eyewhite.png` as the eye on the screen left (lash wing at
  the image's left end, lash-free tear duct at its right) and `brow.png` as the
  brow on the screen right (thick head at the image's left end). That was always
  the case; it is now documented in image terms, since "left eye" reads as the
  viewer's left or the character's.

  The geometry report (`measure_layers`, and inline in the compose result) gains
  a check: an eye whose lash, inside the frame it shares with the sclera, stops
  more than 2% of the eye width further short of the outer corner than of the
  nose side is reported as drawn facing the other way, naming
  `mirrorParts: ["eyewhite.png"]` as the fix. It reads the ends rather than the
  ink's centroid, so a long thin wing at the outer corner reads correctly. A
  layer set that passed before can now warn — one real run's three eyewhite
  variants all came back reversed, and composed as-is they trip it.

- e8e5952: The geometry report's lash drift check no longer flags a correctly composed
  eye, and now catches a drift it used to miss. It compared the lash's ink
  centre with the sclera's, within 3% of the eye width — but a lash stops short
  of the tear duct, so an eye drawn the right way sits 3-5% off centre and
  tripped it with a "Retune to match" nothing could act on. It now counts the
  lash's opaque pixels that land off the sclera: in sync there are none, since
  the sclera was recoloured from those very pixels, and on a real eye a 2 px
  shift, either way, moved more than 2% of them off — including a lash drifting
  in toward its bare tear duct, which stays inside the sclera's frame and which
  the centre check let through. The top-edge check stays, and still catches a
  lash scaled down inside its sclera with its aspect kept. The warning names
  only the fault that fired (`lash_L: N of its M opaque px lie off eye_L's
sclera`, or its top-edge offset) instead of always quoting the centre offset.

  A lash narrowed inside its sclera at the same height still lies on it and inks
  its top row, so no check over the layers can see it — `compose_layers_from_parts`
  now refuses the layout instead: `eye_L`/`lash_L` and `eye_R`/`lash_R` must land
  on the same frame once placed, and a pair that does not is rejected as
  `layout.lash_L places the lash at 120x86 (597,432), but layout.eye_L places its
sclera at 140x86 (587,432) — …`. It compares where the two land, not the values
  set, so an `h` equal to the one the aspect gives still composes. This rejects a
  layout an earlier 0.x composed with a drift warning — including an `h` set on
  the sclera alone that changes its height, which the docs already said to set on
  both.

  Every placement is now checked before any layer is written, so a refused
  compose — this frame mismatch, or a part placed entirely off the canvas —
  leaves `outDir` as the last compose left it instead of half overwritten.

## 0.9.0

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

### Patch Changes

- Updated dependencies [75dae0c]
  - @ikijs/editor@0.7.0

## 0.8.1

### Patch Changes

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

- Updated dependencies [3ea8080]
  - @ikijs/editor@0.6.0

## 0.8.0

### Minor Changes

- e8e7e95: New `measure_turn_reference` tool: measures how far a head turns between two
  images of the same character — one facing front, one turned — and reports it as
  three ratios, so a rigged turn can be compared against a reference turn (or an
  earlier rig) without registering the images. The pair must already share the
  same scale and framing: crop and position cancel, but scale does not, and a
  yaw never changes iris height, so a pair whose mean iris heights differ by more
  than 10% is refused rather than measured as if it were a turn. `farEyeRatio` is the
  turned far/near iris width over that same ratio at rest, `eyeShift` is how far
  the eye pair slides across the head in units of the FRONT head half-width
  (negative = toward the image's left), and `silhouetteRatio` is the head
  half-width turned over front; the raw per-image numbers come back alongside
  them, and `debugDir` writes an overlay per image with the iris boxes and head
  edges drawn. The irises are found through a colour window (violet by default,
  overridable through `iris`), and the head silhouette through one of two
  foreground rules picked per image: alpha alone for an engine render, a
  colour-keyed backdrop for opaque reference art.

  `auto_rig_from_layers` now takes those numbers. An optional `turnTargets`
  (`eyeShift`, `farEyeRatio`, `silhouetteRatio`, and the usually-derived
  `noseShift`/`mouthShift`) fits the rig's head turn to a measured reference, and
  the head half-width those shifts are fractions of is measured off the layers
  themselves — their opaque union at the eye row, under the same alpha rule and
  row band `measure_turn_reference` spans a render with, so the rig's own rest
  render measures that span back. The result carries that `headHalfWidth` and a
  `turn` report (`radius`, `holdBase`, `depths`, `achieved`, `clamped`) of what
  the solve settled on, plus a `headHalfWidthApplied` flag: a layer set whose head
  is not wider than its own face plate (a hairless one, say), or whose art is
  translucent below the opaque-union threshold (so `headHalfWidth` itself comes
  back absent), measures a head the generator will not take, so the plate stands
  in for it and a rig still comes out — the defaults always produce a model. When
  `headHalfWidth` is applied, the result also carries `headEdges`: every layer
  with an opaque pixel in that same eye-row band, per side, each with its own
  rest x there, passed to the generator's own `options.headEdges` so it can land
  each candidate through its OWN part's deformation (the bangs, the back hair, a
  face-plate or body edge move very differently on the turn) and take the
  outermost result, not just whichever one drew furthest out at rest. An omitted
  target falls back to a
  default that is clamped to what the layer set can do — `turn.clamped` names the
  ones that were — while a target the caller passed and the layer set cannot reach
  comes back as `INVALID: …` naming the field and the attainable range.

### Patch Changes

- Updated dependencies [2941ff6]
- Updated dependencies [fa07593]
  - @ikijs/editor@0.5.0

## 0.7.0

### Minor Changes

- 46fe55f: The nose is a part like the eyes and the mouth: `compose_layers_from_parts`
  places an optional `nose.png` from the parts dir (default centre between the
  eyes and above the mouth, 40 px wide, tunable through `layout.nose`) and no
  longer cuts a nose out of `face.png`. A parts dir without one composes as
  before and reports `nose` under `skipped`; `measure_layers` now warns that
  without a nose layer nothing on the face slides on the head turn. The face
  part should therefore be drawn without a nose.

## 0.6.0

### Minor Changes

- 496d4cb: `compose_layers_from_parts` cuts the nose out of the face into its own
  `nose.png` layer: within the gap between the eyes, from the eye line down to
  the mouth, every pixel that is not the face's skin colour (line art and
  shadow, judged row by row so shading across the face is not ink) moves to the
  nose layer and the face gets skin filled in behind it, so the two composite
  back to the original drawing at rest. A cut that would take a large share of
  the window, or one holding half-transparent pixels, is declined and the face
  stays whole. `auto_rig_from_layers`
  keys the new feature depth parallax on that layer — the nose leads the head
  turn, the mouth and eyes follow at their own depths — which a nose painted into
  the face plate cannot do. A face with no drawn nose composes as before and
  reports `nose` under `skipped`; a stale `nose.png` from an earlier compose is
  removed then, as for a skipped optional role.

### Patch Changes

- Updated dependencies [a92c107]
  - @ikijs/editor@0.4.0

## 0.5.0

### Minor Changes

- 73047b9: `compose_layers_from_parts` accepts a per-role `h` alongside `cx`/`cy`/`w`.

  Omitting it keeps the part's own aspect ratio, which is what every role wants until one does not. A generated eyewhite comes back flatter than its reference often enough to matter, and until now the only lever was the geometry report's advice to regenerate it taller — advice that cost three billed generations in one real run and still landed short, because the image model satisfies "taller" by tilting the almond rather than opening the eye. Stretching a flat white lens by 15% is invisible, free, and lands every time.

  The flat-sclera warning now names the `h` to set and on which two roles, since a sclera and its lash share one frame and the blink fold tears if only one of them moves.

### Patch Changes

- 6ec5a90: Stop two geometry warnings from prescribing the wrong fix.

  `measure_layers` flagged a lash as out of sync with its sclera whenever the lash's ink was asymmetric inside the frame it shares with the white — a flick that runs one way costs a pixel or two of centre drift while the layout entry is perfectly in sync, so the warning named a retune that could not be made. The centre tolerance now scales with the eye width; the top-edge check, which is the edge the blink fold actually rides, stays strict.

  An opaque canvas edge was always reported as "the art is cut off — regenerate with empty margin", but a part whose own source has margin can still be clipped by where the layout puts it, and regenerating reproduces that exactly. The report already measures what separates the cases well enough to act: an edge with margin left on that side is the drawing's own doing and is worth a regeneration, while an edge sitting flush is worth moving inward and remeasuring first, since that costs nothing and settles it.

## 0.4.0

### Minor Changes

- 3957b2f: Add two MCP tools ported from scripts (`compose.cjs`, `measure.cjs`) that shipped in the Claude Code plugin's character-generation skill. `compose_layers_from_parts` composes a directory of generated part PNGs into canvas-aligned, role-named PNG layers ready for `auto_rig_from_layers`, with a per-role `layout` override standing in for hand-editing the script, and returns the same geometry report inline. `measure_layers` re-runs that report standalone over an already-composed layers directory.

## 0.3.1

### Patch Changes

- Updated dependencies [b21b048]
- Updated dependencies [28049af]
- Updated dependencies [c6825c4]
  - @ikijs/editor@0.3.0

## 0.3.0

### Minor Changes

- 130825d: `auto_rig_from_layers` takes an optional `quantizeColors` (2..256) that
  palette-quantizes the embedded atlas PNG. Flat-shaded character art keeps its
  look at 256 colours while the model drops to roughly a quarter of its lossless
  size — the hero demo went from 3.5MB to 0.9MB — which is what makes a generated
  model shippable on a page. Omitted, the atlas is lossless as before.

### Patch Changes

- Updated dependencies [8b32275]
  - @ikijs/editor@0.2.1

## 0.2.0

### Minor Changes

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

- Updated dependencies [d09ec76]
- Updated dependencies [f16b7c1]
- Updated dependencies [fe37018]
- Updated dependencies [cda1b78]
- Updated dependencies [99e4d4c]
- Updated dependencies [5cbf157]
- Updated dependencies [588962e]
- Updated dependencies [64617a7]
- Updated dependencies [48a1f5c]
  - @ikijs/format@0.2.0
  - @ikijs/editor@0.2.0

## 0.1.0

### Minor Changes

- f8e2030: Add an `auto_rig_from_layers` MCP tool: an agent passes role-named PNG file paths (face, eye_L/eye_R, mouth required; iris/brow/hair/lash optional) and gets back a renderable, validated `.iki` written to disk. The tool decodes, alpha-bboxes, crops, and atlases the layers in Node (via a new `sharp` dependency confined to `@ikijs/mcp`), reusing the pure `@ikijs/editor` model/atlas math (`generateIkiFromLayerSet`, `packAtlas`, `uvRectFor`, `EditorDocument.applyAtlas`) so the browser and Node paths stay in sync. The atlas is embedded as a base64 `data:image/png` texture and the model is `parseIkiModel`-validated before writing; the result returns the output path + summary stats rather than inlining the multi-MB model. No `.iki` schema change (no `IKI_FORMAT_VERSION` bump).
- de09cbd: Auto-rig now generates hair-sway secondary motion. `@ikijs/format` adds a `StandardParameter.HairSwayX` id (a physics-OUTPUT sway driver). `@ikijs/editor`'s `generateIkiFromLayerSet` now emits, when a `hair_front` layer is present, a `HairSwayX` parameter, a rotate + translateX sway binding on the front-hair part, and one `IkiPhysics` rig that lags `ParamAngleX` onto `HairSwayX` — so every auto-rigged / MCP-generated / skill-built character with front hair sways on head turn out of the box (no manual rigging). `@ikijs/mcp`'s `list_standard_parameters` now advertises `HairSwayX` (annotated as physics-output). No-hair models are unchanged (no extra param, no physics). Additive — no `IKI_FORMAT_VERSION` bump.
- da7ad77: Add per-side brow expression: BrowLeftY/RightY (raise/lower) and BrowLeftAngle/RightAngle (tilt) standard parameters in @ikijs/format, emitted as translateY + rotate bindings and declared parameters by the @ikijs/editor auto-rig, and surfaced by the @ikijs/mcp `list_standard_parameters` tool.
- 29914ab: Add @ikijs/mcp: stdio MCP server with validate/describe/list tools.

### Patch Changes

- b03198b: Keep esbuild metafiles out of the published tarball. The build now emits `dist/metafile-*.json` so the pre-publish check can prove `@ikijs/format` stays external rather than being inlined into each dependent (a second copy would break `instanceof IkiFormatError` across package boundaries), but that is build introspection: it carries no value for a consumer and leaks local paths.
- 3701485: The MCP server reported a hardcoded `version: "0.0.0"` in its `serverInfo`, which every MCP client shows in its server listing — so a published `@ikijs/mcp@0.1.0` would have introduced itself as 0.0.0, and drifted further with each release. The version is now baked from `package.json` at build time, and since the release script builds after the version bump, the published artifact always reports its own version.
- 2eae3fc: `detectAlphaBbox` now delegates to the shared scan in `@ikijs/editor` instead of re-implementing it, keeping this package's `AutoRigInputError` for an empty layer. Behavior is unchanged.

  Also documents why input paths are deliberately NOT confined to the working directory while output paths are: a stray write destroys data, a read only surfaces a file the agent named and the user can already open, and confining reads would break the documented character-generation flow, which composes its layers in a scratch directory. Adds direct tests for the path-resolution rejection branches, which were the least-covered code in the package.

- c5714cf: Ship `LICENSE` inside each package. Every package declared `"license": "MIT"`, but npm only picks up a package-ROOT licence file and does not follow a symlink, so the repo-root `LICENSE` never reached any tarball — the published artifacts named a licence they did not carry. The pre-publish check now gates on it alongside the README.
- Updated dependencies [11a5b64]
- Updated dependencies [79e384c]
- Updated dependencies [de09cbd]
- Updated dependencies [43047ea]
- Updated dependencies [da7ad77]
- Updated dependencies [2eae3fc]
- Updated dependencies [4e51f08]
- Updated dependencies [fddc7af]
- Updated dependencies [279928d]
- Updated dependencies [7def749]
- Updated dependencies [6025534]
- Updated dependencies [f7fa92f]
- Updated dependencies [87a38f4]
- Updated dependencies [09197f2]
- Updated dependencies [6c85def]
- Updated dependencies [c717bb2]
- Updated dependencies [0c23219]
- Updated dependencies [0542d48]
- Updated dependencies [9489848]
- Updated dependencies [0a910df]
- Updated dependencies [88bf46b]
- Updated dependencies [87a38f4]
- Updated dependencies [b03198b]
- Updated dependencies [d25f9bb]
- Updated dependencies [3441699]
- Updated dependencies [c5714cf]
- Updated dependencies [279928d]
- Updated dependencies [f9f5dfa]
- Updated dependencies [e2f4a89]
- Updated dependencies [008df01]
  - @ikijs/format@0.1.0
  - @ikijs/editor@0.1.0
