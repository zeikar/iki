---
"@ikijs/format": minor
"@ikijs/editor": minor
"@ikijs/mcp": patch
---

A laughing eye. Two standard parameters, `StandardParameter.EyeSmileLeft` (`ParamEyeLSmile`) and `EyeSmileRight` (`ParamEyeRSmile`), 0 to 1, say what shape an eye shuts into: the downward curve of a resting shut eye at 0, the upward arch of a laughing one at 1. An open eye is the same at either.

The auto-rig declares each with its upper lash and draws it with a third part of the lash's layer, `lash_smile_L` / `lash_smile_R` (`partIdsOfRole("lash_L")` yields three ids): the lash as drawn, on the lash's own crop, laid whole on an arch. Like the closed lash it shows at (1 - open)^6, so only as the eye shuts; the smile parameter says which of the two shows, and a shut eye between 0 and 1 shows both in part. The drawn lash carries no opacity binding. The default `laugh` expression, which shuts the eyes, sets both smile parameters to 1 and so shuts into the arch.

What it does not do: as an eye closes with the smile at 1, the white and the drawn lash still close on the resting line and the arch fades in over them, so from about a quarter open down to shut the arch shows over them, faint at first. An open eye has no happy shape.

`@ikijs/mcp`: `list_standard_parameters` returns 32 entries, and `FOLDS expected:` names the drawn upper lash among the parts shut on purpose.
