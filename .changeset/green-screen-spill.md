---
"@ikijs/mcp": minor
---

`cut_layers_from_illustration` takes a green screen's spill out of the figure's edge. An edge pixel that mixed the backdrop, an outline and the paint behind it stayed opaque with the green in it: a green rim on hair over a dark page. On an opaque picture over a green screen this is automatic; other backdrops are cut as before. The rim of a gap that was not keyed keeps its green until a `backgroundSeeds` point keys it.

New option `keyedFrom: "green"` does the same for a transparent picture whose green screen was removed before it came here. Left out, a transparent picture keeps its own pixels; on an opaque picture it is refused.

Two new warn-level checks on a transparent picture, `rim.green` and `rim.pale`: the share of the silhouette's edge pixels greener, or paler, than the paint just inside them, which is what a background remover leaves of the old ground. They only measure: the cut still passes, and a pale rim is for a script of your own.

On either, an edge beside flat green paint stays as drawn, but green paint under about three picture px wide, grainy pale green, or a green rim light that fades over a few px reads as spill and goes softer.
