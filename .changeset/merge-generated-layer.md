---
"@ikijs/mcp": minor
"@ikijs/editor": minor
---

New tool `merge_generated_layer`. When you cut a finished picture into layers, the parts it hides (the body under the hair, the hair behind the head) are made-up fill, which shows as soon as the rig moves a part off them. This tool takes an image model's drawing of a hidden part and merges it into one layer of the cut. It keys the drawing off its flat green or magenta backdrop. It then registers the drawing to the cut's layers: it searches for a scale and shift, or uses one you pass. Next it matches the drawing's colour to the layer's own visible paint, and writes it only on the pixels that a layer drawn after it fully covers at rest. The layers still flatten to the same picture, byte for byte, and what the rig uncovers is drawn paint. The modes are `fill` (repaint the layer's existing paint), `over` (composite over it) and `replace`.

`cut_layers_from_illustration` takes `customParts[i].over: "body"` for hair lying over the body (over the shoulders or a collar). Such a part is drawn right after the body instead of under it, so it no longer slides behind the clothes when it sways. It carries no made-up hair under the body's edge, and the body has no paint under it: fill that in with `merge_generated_layer`. Each part in the result now carries `after` (`body` or `hair_back`): pass it as the part's `after` to `auto_rig_from_layers` and `merge_generated_layer`.

`@ikijs/editor` now exports `ROLE_TABLE` (the roles in the rig's draw order) and `clipMaskOf` (the role a role's part is clipped to), so a host can find what covers a layer at rest the way the rig draws it.
