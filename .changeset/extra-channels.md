---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

`options.extraParameters` declares parameters of the caller's own (`ExtraParameter`: `id`, `name`, `min`, `max`, `default`, at most 16), appended to the model's parameters after the rig's for a host to drive. An id that is not a plain identifier, `__proto__`, a standard parameter, an eye-set parameter, one the rig declares or a repeat is refused with `ExtraParameterError`; `@ikijs/editor` exports the class and the type. The default rig and the `.iki` format are unchanged. A `bakes` target names `hair_back`, `hair_front`, `hair_side_*` and `body` on a declared parameter, so a channel a user used to hand-write into the `.iki` survives a re-rig, and `bakes` no longer needs `customParts`: it needs custom parts or declared parameters. A role part on a rig parameter, and any other role part, is refused with `BakeError`; the body's lattice leaves 6 px of room, checked on the channels' sum.

`@ikijs/mcp`: `auto_rig_from_layers` and `render_rig_plan_ladder` take `extraParameters`, and a `bakes` target may name the hair and body parts on one.

Breaking, and quiet: the bake checks moved from the result's `customParts.bakes` to a top-level `bakes`, and the old field is gone, so a script reading `result.customParts?.bakes ?? []` would see no checks without an error and must read `result.bakes`; `customParts` is now `{ parts, gate }`.
