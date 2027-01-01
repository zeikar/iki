---
"@ikijs/engine": minor
---

A motion's or a loop's curve on a physics output now plays. `IkiMotion` used to let the spring or chain overwrite it in the same update, so a clip that moved the hair itself (a gust of wind) showed the spring's hair instead. Its keys now go over the value physics gives that output, fading in from it and back to it as on any parameter, and the spring steps on underneath, so it is in motion when it takes over again. An output the clip does not key stays on its spring, and an expression on a physics output is still overwritten.

This changes how a model plays that already carries such a curve, which was ignored until now.
