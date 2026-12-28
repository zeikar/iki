---
"@ikijs/format": minor
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

A mouth with shapes of its own. The auto-rig's lip set used to be blended in a straight line from its shut line to its open drawing, so half way it was a flat triangle with pointed corners and white teeth under the lip. Now each of seven openings has its own width, height and curve, the teeth come out from under the line as the mouth opens, the tongue lies on its floor, the outline keeps its thickness, and the chin goes down with the jaw. It is the default: a model rigged again takes it. Shut at rest the mouth is as it was, and wide open it is still the drawing.

Three new `StandardParameter` ids, each -1 to 1 at rest 0, on a model with a lip set: `MouthWidth` (-1 purses the lips to an "o", 1 pulls them wide), `MouthX` (the mouth to one side of the face) and `MouthCorner` (one corner up). `extraParameters` now refuses them. The default expressions and motions use them: a round mouth for `surprised`, a one-sided smile for `smug`, a mouth pulled aside for `unimpressed`.

Cleaner lines: `compose_layers_from_parts` and `cut_layers_from_illustration` also write each lip layer's crop at twice the pixels (`detail/<role>.png`), and `auto_rig_from_layers` takes them as `detailLayers`. A model's file is 8 to 25 % larger with the new shapes and these crops (5 to 10 % gzipped).

What a caller has to look at again: a `patches` op on a lip part at `ParamMouthForm` or `ParamMouthOpenY` was made for the old shapes, and `ParamMouthOpenY` has the stops 0, 0.1, 0.2, 0.3, 0.45, 0.7 and 1 now; a custom part that follows the mouth has to follow the three new parameters too. The default expressions smile and frown a little less than before (`smile` 0.75 of `ParamMouthForm` instead of 1), while `laugh` opens wider (0.95 instead of 0.8) and `squeeze` frowns. A model with a drawn `mouth` instead of a lip set gets these values too; its rig is otherwise as it was. In `@ikijs/editor`, `mouthFold`'s function of a column and a row gives the shut mouth alone and lost its third argument, the opening. `@ikijs/editor` exports `lipsPartAt`, the opening at which the lips part, which `measure_layers` reports on its `lips:` line.
