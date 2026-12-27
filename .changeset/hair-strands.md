---
"@ikijs/format": minor
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

Hair that swings as hanging strands. The auto-rig's back hair used to move on one spring and one shape, so every row of it moved at the same instant and by a sixth to an eighth of what it does now, and a nod moved no hair at all. Now the back hair swings on a strand's first two shapes, its tips behind its middle, as slowly as it is drawn long; a nod sends its tips apart and up, bounces the bangs over the forehead and the side locks; and the side locks curl behind a turn. It is the default: a model rigged again takes it, and `rigPlan.hair.sway` scales all of it.

Six new `StandardParameter` ids, all physics outputs a host leaves alone: `HairBackWave`, `HairBackLift`, `HairFrontLift`, `HairFrontLiftB`, `HairSideWave` and `HairSideLift`. The springs' ids (`hairBackWave` and so on) are now refused in `extraPhysics`, and the parameters' in `extraParameters`.

A custom part baked on the hair has to be measured again: the back hair no longer moves on `ParamHairBackSway` above 0.35 of a head unit over the eyes, so a twin tail or a cat ear baked on its old travel there comes off its tie by a few pixels (the gate's `TIE` line says so), and hair cut to lie on the clothes also needs `ParamHairBackWave` and `ParamHairBackLift`. The import skill's `custom-parts.md` has the new recipe.
