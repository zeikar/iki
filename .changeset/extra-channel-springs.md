---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

`options.extraPhysics` drives a parameter `extraParameters` declares by a spring: a list of the format's own `IkiPhysics` (at most 16), checked before any rigging and appended to `physics` after the rig's own springs, so a channel a user hand-wrote into the model (a bangs lag driven from the head's turn) survives a re-rig. A malformed entry, an output that is not a declared parameter, an input a spring drives, or constants the 1/60 s step cannot hold are refused with `ExtraPhysicsError`, which `@ikijs/editor` exports. The default rig and the `.iki` format are unchanged.

`auto_rig_from_layers` and `render_rig_plan_ladder` take `extraPhysics`, passed to the generator as given; its refusals come back as `INVALID: extraPhysics[i]…` with nothing written, and an accepted spring prints a `PHYSICS` line after the rig's own.
