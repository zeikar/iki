# Iki Character — a skirt that swings

A path of `full-body.md` Step 3 and of the **iki-import-illustration** skill's
`full-figure.md`, read when the user wants the skirt to move on
its own. A skirt drawn on `body.png` goes with the hips under
`rigPlan.legs.sway` and needs none of this; it is only stiff. The same steps
serve a coat's hem or a long jacket.

Needs `@ikijs/mcp` 0.58.0: an older server refuses a part on `bodyWarp` over
6 px past the body's box, and a swinging skirt goes further.

## The two layers

The skirt becomes a custom part over the body, and the body needs what it hid.

- **Drawn apart** (a character made part by part, `full-body.md`): draw `body.png` in plain dark shorts to
  mid-thigh under its top, with the outfit's legs, and the skirt alone, waistband
  to hem, against `reference-full.png`. Place the skirt on the body yourself, in
  a full-canvas layer of its own, its waistband over the shorts' top.
- **Cut from a finished body**: a script of your own. The hem is where a column's
  paint turns to skin going up from the thigh, or ends; the waistband's top line
  is one smooth curve. Lift what lies between, hem line included, into the skirt's
  layer, keep only its largest connected piece, and paint the body again where it
  was: each thigh's outlines carried up to the hip in the picture's own line
  width, filled with the tone just under the hem, dark shorts over them down to
  a hand's breadth above the hem, and the top carried 15 px or more down
  under the waistband. Lay the skirt back over the new body and compare it with
  the picture: they should differ on a few edge pixels only.

The thighs under the hem must be one flat tone with no trace of the old shadow
line: the hem lifts by some 25 px in motion and bares it. With the skirt off, the
rig finds the real leg split, so the hips move from where they are.

## The part

`{ "id": "skirt", "path": …, "anchor": "body", "tie": [<the waistband's middle>],
"after": "body", "deformer": "bodyWarp" }`, before a bow or anything else worn
higher. Arms are drawn over it when they are over the body.

Room: a skirt swings wide of the figure. When the crown, the hands or the hem
come within about 6 % of the canvas's edge, pad every layer by the same offset
before the rig (no side may pass 4096 px, nor all layers together 268,435,456
px, half that before `@ikijs/mcp` 0.62.0), and move every canvas-px input with them: `tie`, a target's `box`, `meshes`
rows, `closedMouth` and its ink PNG, `drawnArms`, the `crop` of every render.

## The channels

In `extra-channels.json` (`extra-channels.md` has the file and its rules). Each
parameter runs -1 to 1 and rests at 0, each on a spring of `mass` 1; all targets
share one lattice of about 18 x 14 over a `box` that is the skirt's grown by its
largest swing. h is the skirt's height, v runs from 0 at the waistband's LOWER edge, where the
cloth starts, to 1 at the hem and is held at 0 above it (a waistband that moves
fails the gate's `TIE`), u from -1 to 1 across and is held there past
the sides; y is down, so a rise is negative.

| parameter | x at 1                       | y at 1                      | at -1                |
| --------- | ---------------------------- | --------------------------- | -------------------- |
| sway      | 0.09 h · v^1.4               | -0.03 h · u · v^1.6         | `mirror`             |
| lift      | 0.06 h · u · v^1.3           | -0.055 h · v^1.4            | -0.4 times it        |
| ripple A  | 0.012 h · v² · cos(2.2 π u)  | 0.016 h · v² · sin(2.2 π u) | `mirror`             |
| ripple B  | -0.012 h · v² · sin(2.2 π u) | 0.016 h · v² · cos(2.2 π u) | -1 times it, written |
| turn      | 0.03 h · v · (1 - u²)        | 0                           | `mirror`             |

`mirror` reflects the field left to right, which for ripple B is the same wave
again: write its stop at -1 out. Turn is for a figure with `body.angle`: the front
of the cone stands further out than the hips under it.

| parameter | the spring's inputs (`lag` but where said)                                                                           | `scale` | `stiffness` | `damping` |
| --------- | -------------------------------------------------------------------------------------------------------------------- | ------- | ----------- | --------- |
| sway      | `ParamBodyAngleX` 0.62, `ParamBodyAngleZ` -0.85, `ParamAngleX` 0.28, and `ParamAmbientSway` 0.12 as follow (no mode) | 0.95    | 42          | 4         |
| lift      | `ParamBodyAngleY` 1                                                                                                  | 0.95    | 60          | 4.4       |
| ripple A  | sway's, the three lags a tenth stronger                                                                              | 0.95    | 58          | 3.4       |
| ripple B  | ripple A's                                                                                                           | 0.6     | 30          | 2.8       |
| turn      | `ParamBodyAngleX` 0.67 and `ParamAngleX` 0.33, both follow                                                           | 1       | 110         | 11        |

The waistband itself never moves: every field is 0 at v = 0. Hips that shift
under it leave the hem behind for a moment, which is what makes it read as
cloth; two ripples on springs of different pace keep it from swinging as a board.

## Looking at it

- Each channel at ±1, all together, and each with `ParamBodyAngleZ` ±10: no gap
  at the waistband, no skin over the thigh's top, no trace of the old hem.
- The gate's `EXPOSED` reads only the paint near the tie, so a pass says nothing
  of the hem: what a swing bares there, the shorts or the thigh as drawn, is
  judged on these renders.
- The `PHYSICS` lines, and a clip of the body turning, leaning and sinking: a
  channel that sits at its limit has too strong an input or scale (ripple B was
  the first to).
