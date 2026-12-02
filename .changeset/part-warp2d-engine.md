---
"@ikijs/engine": minor
---

A part's `warp2d` is drawn. The player and `landParts` sum its two-parameter blend with the part's `warps`, for a free part and for a child of a warp deformer alike. `checkPhysics` reads both of its axes as parameters the part reads, and measures an output that is one axis at each stop of the other axis, so a rig keyed only where the other axis is off rest no longer reads `frozen`.
