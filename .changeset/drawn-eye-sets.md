---
"@ikijs/editor": minor
---

The auto-rig takes `options.eyeSets`: eyes an image model drew for an expression (`> <`, `^^`, shocked), shown instead of the normal eyes while that expression plays. An entry is `{ expression, eyes: { L, R }, covers?: { L, R } }` with `expression` one of `squeeze`, `laugh` or `surprised`. Each set adds a `ParamEyeSet<Expression>` parameter, its eye parts on the eye lattices (which grow to hold them) and, with `covers`, parts over the face's own lid crease; the normal eye parts fade out with the parameter. `laugh` and `surprised` show their set when one is given, and a new `squeeze` expression exists exactly when its set does; an expression carrying a set fades in over 0.12 s and out over 0.2 s. A malformed input throws `EyeSetError`, and `onEyeSetsApplied` reports what each set added. Without `eyeSets` (absent or `[]`) the model is unchanged. `EYE_SET_EXPRESSIONS`, `eyeSetParameter`, `EyeSet`, `EyeSetError` and `EyeSetReport` are exported.
