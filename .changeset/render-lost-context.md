---
"@ikijs/mcp": patch
---

`render_poses` fails with a message when the browser loses its WebGL context mid-render (its GPU process stopped), instead of writing transparent PNGs and reporting success.
