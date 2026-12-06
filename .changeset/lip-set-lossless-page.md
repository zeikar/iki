---
"@ikijs/mcp": patch
---

Under `quantizeColors`, `auto_rig_from_layers` now keeps the lip set (`mouth_inner`, `lip_lower`, `lip_upper`, `mouth_teeth`, `mouth_tongue`) on the second, lossless atlas page beside the nose. At 256 colours a lip's soft shade took palette entries from the hair, the same way a soft nose's feather did: on a character with lavender hair it drew a lavender line under the lower lip at every opening and dashes across the tongue. The parts are small: the atlas grew 13–25 KB on five of the six corpus models, about 1 % of the model, and on one it shrank, since page 0 re-quantizes without the lips. A model rigged before keeps its old atlas until it is re-rigged.
