---
"@ikijs/mcp": patch
---

`render_poses` still fails on a lost WebGL context now that the engine recovers from one, so a shot taken before the model is drawn again is never returned as a good one.
