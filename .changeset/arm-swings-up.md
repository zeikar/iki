---
"@ikijs/editor": minor
"@ikijs/format": patch
"@ikijs/mcp": minor
---

A raised forearm (`forearm_pose_L` / `forearm_pose_R`) no longer fades in over the hanging one. `ParamArmPoseL` / `ParamArmPoseR` now swing the arm up: the hanging forearm shortens to the elbow over the first half and the drawn one grows from it over the second, so the arm is seen going up instead of two hands at half strength. The forearm parts carry 1D `warps` on the switch in place of the `opacity` bindings, and the pose forearm has a mesh. `RAISED_BY` names those parts for a fold check, as `SHUT_BY` does the lids. The `Wave` motion is keyed anew on it: 2.9 s, the arm up, three rocks that die down, the arm down. Rig a model again to get both.
