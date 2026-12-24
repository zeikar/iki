---
"@ikijs/format": minor
"@ikijs/engine": minor
---

A part can carry more than one two-parameter warp: `IkiPart.warps2d`, an optional list summed with `warps` and `warp2d` (`partWarps2d(part)` lists them all). A model that uses it is accepted by an older release, which drops the key and draws the part without that bend; `IKI_FORMAT_VERSION` stays 1. New standard parameters `EyeFormLeft` / `EyeFormRight` (`ParamEyeLForm` / `ParamEyeRForm`, −1..1): the upper lid's slant, −1 a glare, +1 a sad eye. The engine's renderer, `landParts`, `checkFolds` / `foldPoses` and `checkPhysics` read the new list.
