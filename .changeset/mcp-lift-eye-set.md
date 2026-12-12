---
"@ikijs/mcp": minor
---

New tool `lift_eye_set`: lifts the four layers of one `eyeSets` entry from an image model's redraw of the face with only the eyes changed. It registers the redraw to the picture with the paint search `merge_generated_layer` uses, finds the old eye's changed region from the cut's eye-family layers, and writes per side an eye layer (the new eye's paint) and a skin cover into a new `eyes_<expression>/` directory, with the `eyeSets` entry, a numeric report and `WARN` lines. `view_illustration_grid` takes `grid: false` to write the crop alone, with no grid lines or labels, as the picture is, to hand the image model.
