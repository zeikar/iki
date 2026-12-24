---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

A custom part can hang on the body: `deformer: "bodyWarp"` puts a bow or a brooch on the torso, where it moves with the chest and not with the head, and `bakes` with a parameter of its own gives it its sway. It needs a `body` layer and a box within 6 px of the body's.

Add the opt-in `armsBehind` (`["L", "R"]`): the upper arm is hidden where the body covers it, at every angle, while the forearm still passes in front, for a picture that draws the jacket or the chest over the sleeve.
