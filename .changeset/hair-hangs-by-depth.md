---
"@ikijs/editor": patch
"@ikijs/mcp": patch
---

Long hair now hangs on a head tilt by how far it is under the chin, not by a share of each layer's own length. On `ParamAngleZ` the hair (`hair_front`, `hair_back`) still rolls with the head down to the chin, and from there it gives back more of the roll until, two head units (eye row to chin) under the chin, it gives back all of it: hair lying on the shoulders stays on the torso instead of swinging as one sheet, where an end of wide long hair rose about 100 px behind the shoulder at a full tilt. Both layers read the same weight at a row, so they hang together. Hair that ends above the chin and the side locks are unchanged, and a model rigged before keeps its old hang until it is re-rigged. A re-rig replays stored `bakes` and `patches` as they are: a custom part baked to follow the back hair under the chin on `ParamAngleZ` (a low tail, hair cut `over: "body"`), or a patch on the hair at `ParamAngleZ`, was fitted to the old hang, so probe the new rig and bake or patch it again.
