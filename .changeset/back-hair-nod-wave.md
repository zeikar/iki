---
"@ikijs/format": minor
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

On a nod or a bounce the back hair of an auto-rigged model spreads and closes as hanging hair does, its tips after its middle, where every row used to move at once. It swings on two springs there, as it already did on a turn: `hairBackLift` is slower and heavier than it was, and the new `hairBackLiftWave` drives the new standard parameter `ParamHairBackLiftWave` (`StandardParameter.HairBackLiftWave`), a physics output a host does not set. In idle it stirs a little more than it did; a turn and a tilt swing it as before.

Custom parts that hang with the back hair (tails) want a bake on the new parameter too, beside `ParamHairBackLift`, or on a nod they swing as one piece. `hairBackLiftWave` is now a spring id of the rig's own, so `extraPhysics` refuses it.
