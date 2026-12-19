---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

Add three rig inputs for a character's own animations, `extraExpressions`, `extraMotions` and `extraLoops`, on `GenerateOptions` and on `auto_rig_from_layers` and `render_rig_plan_ladder`, so an expression, a motion or a loop a user wrote survives a re-rig. `extraExpressions` is a list of `{ id, description?, parameters }`: an id the rig emits for the model merges into that expression (a term on a parameter it has replaces that term in place, any other term is appended, a given description replaces its own), and any other id is a new expression, appended after the rig's, which needs a description. `extraMotions` and `extraLoops` are records of the format's clips: a group the rig emits is replaced whole, any other is added, and the record enumerates in JavaScript's own-key order. `extraLoops.Idle` is the loop the model starts on; `extraMotions.Idle` is refused, as the format refuses it. Each input runs through the format's own parser, and a term or a curve on a physics output or a term on an eye set's parameter is refused, all as `ExtraAnimationError` (`INVALID: extraExpressions[i]…`, `extraMotions["<group>"][k]…`, `extraLoops["<group>"][k]…` from the tools) before any rigging. Absent or empty rigs the same model as before.

An eye set now names any expression of the model whose id is a plain identifier (letters, digits, underscore, not starting with a digit), a default the rig kept or one `extraExpressions` adds, not only `squeeze`, `laugh` and `surprised`; its parameter is `ParamEyeSet<Expression>`.

Changes a 0.x user can meet: `EYE_SET_EXPRESSIONS` is no longer exported from `@ikijs/editor` (`isEyeSetExpressionId` is); `extraParameters` refuses a `ParamEyeSet…` id only when an eye set of the same call declares it; `lift_eye_set` takes any plain identifier as `expression`. No `.iki` contract changes.
