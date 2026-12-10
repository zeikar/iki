---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

Every auto-rigged model now declares two loops, `Listening` and `Thinking`, each with a description a host picks by. A host switches with `IkiMotion.setLoop` (`@ikijs/engine` 0.15.0).

`Listening` is one 18 s clip keying AngleY and AngleZ: a held head tilt with small nods and a slow drift between them. The turn and the eyes stay the procedural idle's, so saccades, a host's gaze target and the head's turn toward it keep working; the head no longer follows a target up and down while listening. The `Nod` motion still plays over the loop. `Thinking` is one 9 s clip keying AngleX, AngleY, AngleZ, EyeballX and EyeballY: the head turned and tilted, looking up and aside. A held gaze target still takes `Thinking`'s eyes, so a host clears it while thinking. A model without gaze parameters gets `Thinking` without its eye curves.

A model rigged before has no loops until it is re-rigged. A host on an older engine ignores the `loops` field.

`@ikijs/mcp`: `describe_iki` lists a model's loops (name, clip count, the first clip's description, the animated parameter ids), and a rig the server writes declares the default loops.
