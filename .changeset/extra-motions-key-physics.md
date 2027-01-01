---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

`extraMotions` and `extraLoops` take a curve on a physics output (`ParamHairSwayX`, or a parameter an `extraPhysics` spring drives), which was refused because physics used to overwrite it. The keys take the output from its spring while the clip plays, on a player with `@ikijs/engine` 0.18.0 or later; an older one shows the spring's hair. A term of `extraExpressions` on a physics output is still refused. A `render_poses` sweep still shows the springs alone, whatever the model's `Idle` loop keys.
