---
"@ikijs/mcp": minor
---

`cut_layers_from_illustration` takes the brows, eye whites, irises, upper and lower lashes and lid creases an image model drew as layers from an enlarged crop of the face. New optional input `faceFeatures`: `{ crop, layers: [{ path, part }, …], lashCorner?, accept? }`. The tool makes no request; the cut registers the six layers to the picture as one stack, reads each part against where the landmark cut found that feature, and uses them all or none: used, they are written as `brow_L/R`, `eye_L/R` (in the picture's tone), `iris_L/R`, `lash_L/R` and `lash_lower_L/R`, over the face's own skin, with the crease painted on the face; not used, every file is the landmark cut's and the text says which checks decided it. `lashCorner` names a box per side whose upper-lash paint is written as the lower lash, which follows the lower lid's fold, not the upper lash's, when the eye shuts; `accept` names the parts whose check you have looked at and found right although it read over a limit. Seven new warn-level checks (`faceFeatures.registration` and one per part), and an eighth, `faceFeatures.stack` (the layers' own share off the picture, recorded with no limit), and `FACEFEATURES` lines in the text. The limits are read off two requests and are default verdicts only.

`view_illustration_grid` takes `outputWidth`: with `grid: false` it writes the crop resampled (Lanczos3) to that width from the picture's own pixels, the enlarged face crop to hand an image model.

No `.iki` contract changes, and a cut without `faceFeatures` is unchanged. A server before this release drops the key and prints no `FACEFEATURES` line.
