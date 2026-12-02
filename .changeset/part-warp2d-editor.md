---
"@ikijs/editor": patch
---

`SetPartMesh` refuses to remove or regenerate the mesh of a part that carries a `warp2d`, as it does for a part with `warps`. The keyform offsets are bound to the mesh's vertex order, so even a replacement with the same vertex count is refused.
