---
"@ikijs/format": minor
"@ikijs/engine": minor
"@ikijs/mcp": patch
---

A model declares loops, and a host switches between them.

`@ikijs/format`: new optional `loops` map, shaped like `motions` (group name to clips). One loop is active at a time and `Idle` (`DEFAULT_LOOP`) is the one a model starts on. A loop takes over only the head and gaze parameters it animates; to still one, key it at a constant. A loop's first clip's `fadeIn` and `fadeOut` time a switch and, absent, are `DEFAULT_FADE_SECONDS` without the half-clip cap; they are not bounded by the clip's `duration`.

Breaking, with no `IKI_FORMAT_VERSION` bump before 1.0: a model with `motions["Idle"]`, which earlier releases accepted and looped, is now refused. Declare it under `loops["Idle"]` instead. Every clip of a loop must animate the same parameters, so a multi-clip `Idle` whose clips keyed different parameters is refused even under `loops`; the fix is a one-key constant curve in the clips that lacked the parameter. `IDLE_MOTION_GROUP` is replaced by `DEFAULT_LOOP`.

`@ikijs/engine`: new `IkiMotion.setLoop(group)`, which returns whether the loop exists, and `IkiMotion.activeLoop()`. A switch fades from the pose on screen, timed by the entering loop's first clip. `"Idle"` always exists: the model's `loops.Idle` when declared, else the procedural idle.

Behavior change for a declared `Idle`: it used to still all five head and gaze parameters (`AngleX/Y/Z`, `EyeballX/Y`), whether it keyed them or not. Now the procedural drift and gaze continue on the ones it does not animate, and the head follows a gaze target on the axes it leaves. A model that wants one still keys it at a constant. `drivenParameterIds` always lists the head and gaze parameters.

`@ikijs/mcp`: a model with `loops` validates and renders. `describe_iki` does not list loops yet.
