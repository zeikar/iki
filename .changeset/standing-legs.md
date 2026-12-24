---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

Add the opt-in rig plan field `legs.sway` (0 to 1.5, default 0, 1 our own poses): on a full body the hips move over the planted feet. They shift the way the body turns at ParamBodyAngleX, shift and tilt against the lean at ParamBodyAngleZ, over one leg with the other's knee let in, and sink with the knees going out at ParamBodyAngleY -10; the head's turn and tilt take a share. It needs a `body` whose two legs are drawn apart, and is reported `clamped` at 0 without them or at the sway where a cell would fold. The default rigs the same model as before.

A custom part on `bodyWarp` may now reach past the body, and its bakes may push it there: the body warp's lattice widens to the part's box grown by its bakes' largest pushes, so a model whose part comes out of the old lattice that way gets a wider one. Before, a part over 6 px past the body's box was refused, so a skirt could not be one.
