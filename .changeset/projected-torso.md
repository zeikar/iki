---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

Add the opt-in rig plan field `body.angle` (degrees, 0 to 15, default 0, about 10 a natural full turn): the torso turns as a rotation projected onto the picture instead of the profile's slide, by the angle at ParamBodyAngleX 10 and by half of it with the head at ParamAngleX 30. What lies down the middle of the chest travels further than the outline, the far half narrows and the near half opens, the shoulders only draw in, and the turn eases out toward the hips. The chest's depth and width are read off the `body` layer and the arms; a chest narrow for its depth is held short of a fold and reported `clamped`. The default rigs the same model as before.
