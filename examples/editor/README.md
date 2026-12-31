# Iki editor

The browser editor at <https://zeikar.dev/iki/editor/>: import layers and the
auto-rigger rigs them, edit parts, deformers and physics, and export a `.iki`. It
is built on [`@ikijs/editor`](../../packages/editor), and the files you open never
leave the browser. It opens on Viola, rigged on the spot from
[her layers](../../corpus/viola/layers). From the repo root,
`pnpm --filter @ikijs/editor-app dev` runs it locally.

**Import layer set** takes one PNG per part, or a PSD of the same layers: all at
the same size, each part drawn where it sits on the character.

## Layer names

`Eye-L`, `eye l` and `eye_L.png` all read as `eye_L`; `_L` and `_R` are the
character's own left and right, so `eye_L` is on the viewer's right.

| Layer                                                            | What it is                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `face` (required)                                                | The head's skin, drawn without the eyes                                                                                                                                                                                                                                                                                  |
| `eye_L`, `eye_R` (required)                                      | Each eye. With `iris_*`, `lash_*` and `lash_lower_*` as layers of their own, the eye white alone: it folds shut under the lash, and the iris (with optional `pupil_*` and `highlight_*`) follows the gaze. A `crease_*` layer, the eyelid's fold line drawn apart from the skin, follows the upper lash as the eye shuts |
| `mouth`, or `mouth_inner` + `lip_lower` + `lip_upper` (required) | A closed mouth, with an optional `mouth_open` to cross-fade to (half open, both show); or, better for talking, a lip set that folds open, with optional `mouth_teeth` and `mouth_tongue` ([Stella's](../../corpus/stella/layers) can be scaled to fit)                                                                   |
| `brow_L`, `brow_R`                                               | Brows, raised and angled by expressions                                                                                                                                                                                                                                                                                  |
| `nose`                                                           | A nose drawn apart from the face, so it leads the head turn                                                                                                                                                                                                                                                              |
| `ear_L`, `ear_R`                                                 | Ears drawn apart from the face, their roots running in under the cheek. The `face` layer must then have no ears; without these layers the ears stay on it                                                                                                                                                                |
| `hair_front`, `hair_back`, `hair_side_L`, `hair_side_R`          | Bangs and back hair, which sway on springs, and the locks beside the ears, rooted under the bangs (they need `hair_front`)                                                                                                                                                                                               |
| `body`, `arm_L`, `arm_R`                                         | The torso, which breathes and turns, and hanging arms that raise and bend (they need `body`)                                                                                                                                                                                                                             |
| `blush_L`, `blush_R`                                             | A cheek blush that rests faint and deepens with an expression                                                                                                                                                                                                                                                            |
| `forearm_pose_L`, `forearm_pose_R`                               | A second forearm drawn raised, which the arm swings up to, to wave (they need the arm)                                                                                                                                                                                                                                   |
| `forearm_bent_L`, `forearm_bent_R`                               | The hanging forearm drawn again in its place, with the hand it shows once the elbow bends past 30° (they need the arm)                                                                                                                                                                                                   |

The rig is only as good as the separation: a face with the eyes painted on, or
hair in one piece, has nothing to move apart.

## PSD rules

A PSD has to be a plain stack of the layers above: every layer one visible
raster part, named for its part, at normal blend and full opacity. Delete a background or sketch layer, and merge groups,
masks, clipped layers and effects into their part; text, shape, smart-object
and adjustment layers are refused too, each by name (8-bit RGB, up to 64
megapixels, no PSB). For one flattened picture, use
[the plugin](../../README.md#cut-a-picture-you-already-have).
