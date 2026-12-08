---
"@ikijs/mcp": minor
"@ikijs/editor": minor
---

A generated lip set can now shut on the picture's own drawn mouth. When you cut a picture with a generated lip set, its closed line used to be the generated one, so the rest face no longer matched the drawing: the corners sat a few pixels off and the curve was the set's, not the artist's.

`cut_layers_from_illustration` takes `keepDrawnLine: true` (with `mouthKeyed` and `mouthInterior`). It measures the drawn mouth's line, fits a smooth curve to it and writes the corners' dark ink as `drawn/mouth_ink.png` (a later cut without the key removes it). A new `mouthLine` check (warn) gives the fit's mean residual, limit 1 px; a high value means something besides the line was read as it, so check the corners and tighten `mouth.box`. The text adds a `MOUTHLINE:` line and a `CLOSEDMOUTH {…}` line whose JSON you pass to the rig as it is; the result carries them as `mouthLine` and `closedMouth`. A drawn mouth too pale to fit a line to, or drawn open wider than a stroke (10 px), is refused as `INVALID: keepDrawnLine: …`.

`auto_rig_from_layers` takes that JSON as `closedMouth` (`{ line, inkPath? }`). Each lip-set part's `ParamMouthOpenY` warp then has stops at 0, 0.1, 0.2, 0.3 and 1. Shut, the set lies on the drawn line. The line's straight part (where the corners go) is held at every stop, so the corners stay put while the character talks, and its curvature eases out by 0.3 into the set's own open shape. With `inkPath`, the drawn corner ink is painted onto `lip_upper` where it lands at rest, so the corners read as dark as drawn and stay at the corners of the open mouth. The text adds `CLOSEDMOUTH:` (the span, how far the ends moved and the curvature eased out) and `MOUTHINK:` (texels painted, ink pixels covered) after the `RIGPLAN:` line; the result carries `closedMouth` and `mouthInk`. A line the rig refuses (off the canvas, x not ascending, no lip set, covering under half the opening, or further from the set's closed line than the set is tall), or an ink that is missing, empty or the wrong size, comes back as `INVALID: closedMouth…` with nothing written.

`@ikijs/editor`: `generateIkiFromLayerSet` takes `closedMouth` (the `ClosedMouth` type: `line`, continuous canvas px, y down) and `onClosedMouthApplied`, called with a `ClosedMouthReport` (`span`, `straight`, `curvature`). A refused input throws the new `ClosedMouthError`, its message starting with the field's path. The exported `mouthRestShift` changes: it takes an optional `closedMouth` (read off the rig built with it), and its function now returns `[dx, dy]` instead of `dy` alone, so a host painting onto the closed lips lands each pixel where the mesh renders it. Update callers that used the single number.

No `.iki` format or engine change.
