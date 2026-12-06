---
"@ikijs/editor": patch
"@ikijs/mcp": patch
---

A lip set now opens at its drawn width. The auto-rig used to widen its five parts to 1.2× on `ParamMouthOpenY`, the same as a single mouth drawing, but the open drawing is already wider than the tapered closed line, so at full open the corpus characters' mouths came out 25–34 % wider than at rest and read as stretching sideways. Without the widening they open 4–11 % wider, all of it from the drawing. A single `mouth` drawing and the `mouth`/`mouth_open` pair still widen to 1.2× (`mouthWiden`). A model rigged before keeps its old mouth until it is re-rigged.
