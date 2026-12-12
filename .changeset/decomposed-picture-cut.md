---
"@ikijs/mcp": minor
---

`cut_layers_from_illustration` takes an image model's layer decomposition of the picture (new optional `decomposition` input: the back hair, body, bare face and front hair, and the custom parts, as layer files). The landmark cut is built as before, then each large layer keeps the picture's own pixels where it is the visible one and takes the decomposition's pixels only where another layer hides it, the cut's own fill standing in where a layer drew nothing. The result and the text report a `decomposition` (registration, the pixels each layer took from the picture, the layers and the cut's fill) and five warn-level `decomposition.*` checks (registration, coverage, back hair hole and below, features left on the face) that never change `passed`. The tool makes no request itself. No `.iki` contract changes, and a cut without `decomposition` is unchanged. An older server's schema has no such key, drops it and prints no `DECOMPOSITION` line.
