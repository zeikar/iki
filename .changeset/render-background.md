---
"@ikijs/mcp": minor
---

`render_poses` takes an optional `background`, a hex colour (`#RGB` or `#RRGGBB`) painted under every image it writes: the pose PNGs and the sweep frames, hence the sheet's cells and the kymograph. It puts a model on a dark page, where a light rim on a layer's edge stands out. Any other value is refused as `INVALID: background …` before anything is rendered. Without it the renders stay transparent, as before.
