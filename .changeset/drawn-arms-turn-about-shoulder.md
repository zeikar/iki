---
"@ikijs/editor": minor
---

`generateIkiFromLayerSet` takes `options.drawnArms` (`DrawnArms`, `DrawnArmError`): an arm layer given its shoulder pixel rigs as one rigid meshless part turning about it on `ParamArmL` / `ParamArmR` over -12..12 degrees (picked by eye), with no elbow, instead of the hanging arm's three parts. The arm layers no longer count toward the head's measured width (`createLayerSetMeasurer`), so a hand raised beside the head is not read as head. No `.iki` contract change; a set without the input and without an arm in the eye band rigs as before.
