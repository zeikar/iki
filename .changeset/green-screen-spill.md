---
"@ikijs/mcp": patch
---

`cut_layers_from_illustration` takes a green screen's spill out of the figure's edge. An edge pixel that mixed the backdrop, an outline and the paint behind it stayed opaque with the green in it, and a transparent picture keyed elsewhere kept whatever green its remover left; both showed as a green rim on hair over a dark page. An edge beside green paint stays as drawn, a transparent picture whose edge holds more green paint than spill (green hair) is left as it is, and other backdrops are cut as before. Green paint under about three picture px wide, grainy pale green, or a green rim light that fades over a few px can read as spill and go softer, on a transparent picture too. The rim of a gap that was not keyed keeps its green until a `backgroundSeeds` point keys it.
