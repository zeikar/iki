---
"@ikijs/engine": minor
---

A part's `warp2d` is drawn. The player and `landParts` sum its two-parameter blend with the part's `warps`, for a free part and for a child of a warp deformer alike. `checkPhysics` reads both of its axes as parameters the part reads, and measures an output that is one axis at each stop of the other axis, so a rig keyed only where the other axis is off rest no longer reads `frozen`. `foldPoses` adds every authored stop pair of a part's `warp2d` as a pose of its own and, for an eye whose EyeOpen and EyeSmile one is keyed on, the shut smiling eye (EyeOpen at its min, EyeSmile at its max) at every angle corner, so the pose count of such a model grows (at most 128 more, plus the stop pairs); a model without one gets the poses it got before.
