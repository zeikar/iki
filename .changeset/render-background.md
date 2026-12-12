---
"@ikijs/mcp": minor
---

`render_poses` takes an optional `background`, a hex colour (`#RGB` or `#RRGGBB`) painted under every image it writes: the pose PNGs and the sweep frames, hence the sheet's cells and the kymograph. It puts a model on a dark page, where a light rim on a layer's edge stands out. A malformed string is refused as `INVALID: background …` before anything is rendered (a value that is not a string is refused by the tool's input schema). Without it the renders stay transparent, as before.
