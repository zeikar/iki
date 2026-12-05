---
"@ikijs/editor": patch
"@ikijs/mcp": patch
---

The teeth of a lip set (`mouth_teeth`) no longer bend into the smile with the lips. On `ParamMouthForm` above 0 their top edge still follows the upper lip line, but their bottom edge stays as straight as drawn, so an open smile shows a band of teeth, taller toward the corners, in place of a white outline curling up into them. The rig reads the teeth's edges off their own paint, so `createLayerSetMeasurer` now records `rowRuns` for `mouth_teeth`; a layer without them reads as its crop. A frown and every other part are unchanged, and a model rigged before keeps its old teeth until it is re-rigged.
