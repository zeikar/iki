---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

A fuller default set. New expressions `wink`, `smug` and `unimpressed`, new motions `Wink`, `Giggle`, `Bow` and `TurnAway`, and a new loop, `Swaying`. The older expressions now use the eyelids, the gaze and the head as well as the brows and the mouth, and the older motions are re-keyed: a small move the other way first, the body following the head, the arms where there are any, and the face in the motions that show a feeling. `shy` needs a blush or a gaze (it needed the blush), and `angry`, `sad` and `nervous` no longer need brows.

The rig behind them: with an upper lash, `ParamEyeLForm` / `ParamEyeRForm` slant the upper lid (−1 a glare, +1 a sad eye); a lip set's shut line now frowns at `ParamMouthForm` −1, where it only went flat; and the lower lid holds still until the eye is half shut, so a half-lidded eye keeps the bottom of its iris.

A model rigged again gets all of this. An `extraExpressions` entry named `wink`, `smug` or `unimpressed` now merges into the default of that name, and an `extraMotions` or `extraLoops` group with one of the new names replaces it. `describe_iki` lists a part's further two-parameter warps as `moreKeyforms2d`.
