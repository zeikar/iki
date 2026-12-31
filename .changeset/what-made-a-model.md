---
"@ikijs/format": minor
"@ikijs/mcp": minor
---

A model can say more about where it comes from. `generator.models` (`{ picture?, layers?, agent? }`) names the AI models that drew the picture, split it into layers and did the rigging; `meta` (`{ author?, license?, source?, created? }`) is what its owner wants said to whoever gets the file. Both are optional and change nothing that is drawn. `auto_rig_from_layers` takes them as `models` and `meta`, and the character's name as `name` (until now every model was called `auto-rigged`); `describe_iki` shows them. The format version stays 1, and an older release reads such a model but drops the new fields on a save. A model that already had a `meta` or a `generator.models` of another shape, which were dropped until now, is refused: `meta.source` must be an http(s) address without credentials and `meta.created` a date, `YYYY-MM-DD`.

In code: `@ikijs/format` exports `parseIkiMeta`, `IkiMeta` and `IkiGeneratorModels`, and `autoRigFromLayers` takes `name` and `meta`.
