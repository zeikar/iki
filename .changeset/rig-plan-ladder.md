---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

The front hair's top share on a head turn is now a per-character rig-plan field, `hair.crown`: the share of its ride over the back hair's turn the front hair keeps at its top row (absolute; default 0.25, the profile's `hairCrown`; range 0 to 1; recommended 0 to 0.5; step 0.25). 1 slides the front hair with the face as one sheet, as before the grade; 0 turns its top row as the back hair does. The default rig's geometry is unchanged and the corpus models are byte-identical (a model written through the tool server still records the new package and plugin versions in `generator`). `describe_rig_plan` lists ten fields, and the `RIGPLAN:` line and the `rigPlan.effective` echo gain `hair.crown`. A server before this release refuses `rigPlan.hair.crown` as `INVALID`.
