---
"@ikijs/editor": minor
"@ikijs/mcp": patch
---

Every auto-rigged model now declares up to two more default expressions, `nervous` (which needs brows or the gaze) and `relieved`, and three more motions, `Flinch`, `Bounce` and `Droop`, each with a description a host picks by. The three motions also move the body (`ParamBodyAngleY`) where the model has one; a bust without a `body` layer gets their head curves only. A model rigged before keeps its old set until it is re-rigged.
