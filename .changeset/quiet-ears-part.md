---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

The human ears can be layers of their own: `ear_L` and `ear_R`, either or both, drawn right under the face. A rig given one no longer guesses the ears from the face's outline, where another bump on the cheek could pass for one and move the head's axis, which cost paint at the cheek on a turn. The face layer must then be drawn without its ears, each ear's root running in under the cheek. Without these layers a rig is what it was.

`cut_layers_from_illustration`'s `decomposition` takes an optional `ears` entry: one layer holding the ears the picture shows, split into the two roles, with a `decomposition.ear_<side>.root` check for each. The hair's width and lean checks count the ears as part of the head. Bakes on a declared parameter may move the ears too. Patches and the custom-part gate read in widths of the face layer, which is narrower once the ears are off it, so check both again when you move a rig to ear layers.

`ear_L` and `ear_R` are now role names, so a custom part may no longer use them as its id. The model format is unchanged.
