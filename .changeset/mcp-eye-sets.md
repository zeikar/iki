---
"@ikijs/mcp": minor
---

`auto_rig_from_layers` takes `eyeSets`: eyes an image model drew for an expression (`squeeze`, `laugh` or `surprised`), each layer a PNG path the size of the role layers, shown instead of the normal eyes while that expression plays (see `@ikijs/editor`'s `eyeSets`). The set's crops go on the atlas under the ids of the parts that carry them, on the lossless page under `quantizeColors`. The result's `eyeSets` and one `EYESET <expression>:` line per set report what each added; an empty, wrong-size or missing layer, or an entry the rig refuses, comes back as `INVALID: eyeSets[i]…` with nothing written. Without `eyeSets` the rig is unchanged.
