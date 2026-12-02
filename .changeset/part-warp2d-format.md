---
"@ikijs/format": minor
---

A part's mesh can be warped by two parameters at once. `IkiPart.warp2d` is the deformer's two-parameter keyform grid (`IkiGrid2DWarp`) with one offset pair per mesh vertex in each keyform, in the order of `mesh.vertices`. It requires a `mesh` and is summed with the part's `warps`, even on the same parameter; the deformer's either-or rule does not apply to a part. A part without it gains no key. `IKI_FORMAT_VERSION` is unchanged: a release before this one reads such a model, drops the key without refusing the model, and draws the part without the bend. A number array or `keyforms2d` with a missing entry (a sparse array) is now rejected with a path-qualified error instead of reaching the engine.
