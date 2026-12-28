---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

Hair that turns and hangs with the head. Under `rigPlan.turn.angle` the hair's outline used to stand still while the face turned inside it. Now it goes in beside the cheek on the side the head turns to and comes out a little on the other, and holds over the crown, as in drawings of the same characters turned. On a head tilt, long hair used to be turned back about the chin, which pushed it out over the raised shoulder and bent it at the low one. Now it falls from the tilted head, its ends staying where they lie. Under `ParamBodyAngleZ` long hair hangs too instead of leaning with the body like a board. It is the default: a model rigged again takes it. The tilt changes for every model with `hair_front` or `hair_back`, the turn only with `turn.angle` over 0.

What a caller has to look at again: a custom part baked on the hair has to be measured again where its tie is below the eyes, or near the hair's outline under `turn.angle` (the gate's `TIE` and `SLIDE` lines say so), and one tied below the eyes needs a target on `ParamBodyAngleZ` as well. The import skill's `custom-parts.md` has the recipe. `turn.achieved.eyeShift` is read against the hair's outline, so under `turn.angle` it reads about 1.2 times what it did for the same turn of the face, `silhouetteRatio` reads about 0.97 instead of 1, and a fitted `turnTargets.eyeShift` turns the face less than before.
