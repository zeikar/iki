---
"@ikijs/editor": minor
"@ikijs/mcp": patch
---

A shut eye is a drawn one's downward curve instead of a ruled line. The auto-rig changes how every eye closes:

- The eye shuts on a line that sags at its middle (0.16 of the eye's width, never under the eye's bottom) instead of a level crease: the white, the lower lash and the upper lash all land on it. `eyes.blink` is how far the lid comes down at the eye's ends.
- Each upper lash layer becomes more than one part: `lash_L`, and over it `lash_closed_L` (see `partIdsOfRole("lash_L")`; a custom part may take none of the ids it lists). The closed lash is the lash's body mirrored about its own middle, on the lash's own crop, so nothing new is drawn. The drawn lash is straightened along its middle as it comes down and thins to nothing shut (it joins `SHUT_BY`, so a patch may not land on it at eye-open 0); the closed lash rides down with it and fades in at (1 - open)^6, so it does not show at rest.
- `createLayerSetMeasurer` records `rowRuns` for `lash_L` and `lash_R`: the thickest run of each column is the lash's body, so a lid crease drawn apart above the lash in the same layer is not mirrored. A lash measured without runs uses its whole box.

A re-rigged model with upper lashes gains parts per upper lash, and its blink changes at every stage, most at the end: the lid's middle comes down further than its ends, so a half-shut eye opens onto the lower part of the eye. The rest pose is unchanged. A patch cannot target a closed lash. `columnRuns` is exported as before.

`@ikijs/mcp`: a custom part's `id` may not be `lash_closed_L` or `lash_closed_R`, and the tool text names them.
