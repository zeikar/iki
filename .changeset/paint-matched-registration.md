---
"@ikijs/mcp": patch
---

`merge_generated_layer` registers a drawing on its paint: over the `fitTo` paint the picture shows, it takes the scale and shift whose luma correlates best with the picture's, where that paint is at least 1% of the canvas and the best correlation at least 0.5, and falls back to the outline match otherwise. Matching outlines landed redrawn bodies up to 8 px off their paint (a redraw's silhouette is never quite the picture's), which showed as stepped lines where the merged paint met the picture's. A searched registration's `MERGE` line now ends `matched on paint (correlation <z>)` or `matched on outline`, and the structured `registration` carries `matched` and `correlation`. A recorded `registration` passed back still lands where it did.
