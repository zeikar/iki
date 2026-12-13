---
"@ikijs/mcp": minor
---

`auto_rig_from_layers` takes `drawnArms` (`{ L?: { shoulder }, R?: { shoulder } }`, a canvas pixel per side): a side given rigs its arm layer as one rigid part turning about the shoulder, with no elbow, and the result carries `drawnArms` (each shoulder as given, its parameter and declared range) with a `DRAWNARMS:` line after the `RIGPLAN:` line; a bad value comes back as `INVALID: drawnArms…`. The tool measures every layer set with the editor's `createLayerSetMeasurer`, so the editor's change reaches it with or without the input: arm layers no longer count toward the head's measured width, and a call without `drawnArms` rigs as before unless an arm layer has paint in the eye band.
