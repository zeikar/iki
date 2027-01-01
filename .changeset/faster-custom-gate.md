---
"@ikijs/mcp": patch
---

`auto_rig_from_layers` is faster with many custom parts (23 hair strands: 67 s to 23 s, with the same model and report). In its poses the custom-part gate resolves only the deformers a part, its anchor and its occluders hang from, and poses that differ only in parameters none of them follows are read once. The render page carries the engine's lighter frame.
