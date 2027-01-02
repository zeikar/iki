# Iki Import Illustration — custom parts

Tails, a ponytail, big ribbons, a long braid, and hair cut to lie over the body:
their landmarks (Step 3), their place in the rig call and their bake (Step 8).
"Step N", "The checks", "Landmark reference" and "Pitfalls" without a file name
are `SKILL.md`'s.

## The landmarks: `customParts`

Each custom part is cut out of the back hair into `custom/<id>.png` and rigged
as a custom part (below). A part's `id` is a plain identifier (letters, digits,
`_`, not starting with a digit) that no role takes, nor a part id a role yields
(`elbow_L`, `forearm_R`, `lash_closed_L`, `lash_smile_L`): `tail_L`, `tail_R`,
`ponytail`. Two forms:

```json
{
  "id": "tail_R",
  "tie": [300, 200],
  "side": "left",
  "line": [
    [315, 170],
    [300, 200],
    [290, 260],
    [285, 340],
    [290, 420]
  ],
  "below": 400,
  "ribbonBox": [270, 150, 335, 225]
}
```

```json
{
  "id": "tail_L",
  "tie": [800, 200],
  "polygon": [
    [785, 170],
    [1000, 170],
    [1000, 900],
    [800, 900],
    [815, 420],
    [800, 260]
  ]
}
```

- **Side form** (`side`, `line`, `below`, `ribbonBox`?): `line` traces where
  the part leaves the head's hair, top to bottom (y strictly ascending, 2 or
  more points); the back hair on `side` of it (`"left"`: smaller x, as the
  viewer sees it) is the part. Under the line's last point, the part is
  everything on that side of the column x = `below`: set it between the part
  and the hair or body beside it. `ribbonBox` is a box round a ribbon or tie at
  the knot, whose coloured paint then goes with the part.
- **Polygon form**: the back hair inside `polygon` is the part. Simpler when
  the part hangs clear of everything else.
- `tie`: the knot, where the part hangs from the head; the part swings about it,
  and the rig call takes it, which needs it inside both the part's paint
  and the back hair's (the cut fills back hair in under the root for this). Put
  it on the hair at the root, a few px inside the part. Off: a tie off the root
  tears the part from the head as it swings.
- `over` (optional, either form; its only value `"body"`): the part is hair
  lying over the body, over the shoulders or a collar, rather than hanging
  behind it. A part drawn under the body, as a tail behind the shoulder is,
  slides behind the clothes when it sways or the head turns, and once the
  body's hole under it is filled in, the body hides it at rest. With `over`
  the part is drawn right after the body instead: the cut's result gives the
  part `after: "body"`, and the part is rigged `"after": "body"`. The cut then
  carries none of it on under the body's edge (a part drawn under the body
  gets 16 px there, which over the clothes would be made-up hair at rest).
  The body has no paint under that hair until a drawing of the clothes is
  merged there (`hidden-paint.md`), so use `over` only with that drawing: without it
  the clothes show a hole when the part sways. Rig such a part
  `"anchor": "hair_back"` and bake it as "A part cut with
  `over: "body"`" below says. Needs `@ikijs/mcp` 0.40.0 or later: an older server
  refuses it as an unknown key
  (`INVALID: landmarks.customParts[i].over is not one of id, tie, polygon, side, line, below, ribbonBox`);
  then leave it out and report the hair over the body as the known limit
  Landmark reference names.

Off: a line or polygon that misses a strand leaves it in the back hair (where it
widens the head); one inside the part leaves its root in the back hair
(`fills.custom.<id>.root` warns when the hair under the root is made up far from
any hair).

- **A long braid passing behind a shoulder** is hidden there in the picture, so
  the part of it the cut fills in behind the shoulder is made up. Report it,
  and judge it on the renders where the shoulder moves off it.

## The rig call (Step 8)

```jsonc
  // only with custom parts, one entry per part of the cut's result, its tie and
  // after taken from that part: tie = its landmark's tie, after = "body" for a
  // part cut with "over": "body" and "hair_back" for any other:
  "customParts": [
    {
      "id": "tail_L",
      "path": "iki-char/layers/custom/tail_L.png",
      "anchor": "hair_back",
      "tie": [800, 200],
      "after": "hair_back",
    },
  ],
```

## The bake

An unbaked custom part does not move with the head: the head turns away from it.
The simplest bake that passes the gate is:

1. Rig once with Step 8's arguments (the `customParts` included) but
   **without** `bakes`, to `iki-char/bare.iki`. Its gate fails; that is
   expected, and this model is only for measuring.
2. One `probe_rig` call on `iki-char/bare.iki` with
   `"outputPath": "iki-char/bare.probe.json"` and 32 queries, each
   `{ "op": "displacement", "part": "hair_back", "points": [<every part's tie>], "pose": { <one parameter>: <value> } }`
   for `ParamAngleX` at -30, -15, 15, 30; `ParamAngleY` at -30, -20, -10, 10, 20, 30;
   `ParamAngleZ` at -30, -20, -10, 10, 20, 30; and the back hair's four
   swings, `ParamHairBackSway`, `ParamHairBackWave`, `ParamHairBackLift` and
   `ParamHairBackLiftWave`, each at -20, -6, 6 and 20 (leave out those the
   model does not declare, as `describe_iki` lists them: one from `@ikijs/mcp`
   0.71.0 or older has no `ParamHairBackLiftWave`). With a tie below the
   eyes add `ParamBodyAngleZ` at -10 and 10: the back hair hangs there as the
   body leans, and a part that only leans with the head comes off it. Keep that list of
   (parameter, value) in your script: the file is a
   JSON array of `{ op, part, points }`, one per query **in query order**,
   without the pose. Each `points` entry is the back hair's `[dx, dy]` at that
   tie. A `null` means the tie is not on the back hair: move it onto the
   head's hair at the knot.
3. Write `bakes` (a short Node script reading `bare.probe.json` is easiest).
   Per part and per head parameter, one target on a 1 column × 6 row lattice,
   whose 14 control points (2 per row, rows top to bottom, row-major) ALL take
   the displacement measured at that part's tie at that stop: the part then
   hangs from its knot and stays plumb on a roll instead of swinging out with
   the head. Per part and per swing of the back hair, one target on a
   1 column × 12 row lattice at the four values: both points of row `r` (0 at
   the top to 12 at the tip) take the measured `[dx, dy]` plus the tail's own
   swing, that of a strand hanging from its knot:
   ```js
   // top: the part's paint's top, h: its height to the tip, tieY: its tie, px
   // side: -1 for a tail on the left of the face as the viewer sees it, 1 right
   // share: 1, or for a tail that goes behind the body as the cut left it 0.25,
   // and 0.1 on the two ParamHairBackLift… swings
   const SWING = {
     // the tip's travel at 6 and at 20, over h; the root of J0 that shapes it
     ParamHairBackSway: [0.1, 0.3, 2.4048],
     ParamHairBackWave: [-0.075, -0.125, 5.5201],
     // on a nod: outward, and toward the face no further than CLOSES
     ParamHairBackLift: [0.09, 0.16, 2.4048],
     ParamHairBackLiftWave: [-0.085, -0.1, 5.5201],
   };
   const CLOSES = 0.05;
   const j0 = (x) => {
     let sum = 0;
     for (let i = 0; i < 32; i++)
       sum += Math.cos(x * Math.sin(((i + 0.5) / 32) * Math.PI));
     return sum / 32;
   };
   function swing(param, value, r) {
     // still down to the first row under the tie, or the knot comes off the hair
     const held = Math.ceil(((tieY - top) / h + 0.02) * 12) / 12;
     const s = held < 1 ? (r / 12 - held) / (1 - held) : 0;
     if (s <= 0) return [0, 0];
     const [at6, at20, root] = SWING[param];
     const tip = Math.sign(value) * (Math.abs(value) === 6 ? at6 : at20) * h;
     const by = share * tip * j0(root * Math.sqrt(1 - s));
     if (!param.startsWith("ParamHairBackLift")) return [by, 0];
     const out = Math.max(by, -share * CLOSES * h);
     return [side * out, -out / 8];
   }
   ```
   `share` 0.25 and 0.1: the cut carries a tail only 16 px under the body's
   edge, and a full swing pulls that end off the shoulder, a nod's soonest. Bake
   it at 1 once the HAIR
   drawing is merged into the tail (`hidden-paint.md`), or where the tail hangs
   clear of the body. A part that does not hang from its tie (an ear, a bow) has
   no swing of its own: all its points take the measured `[dx, dy]`. No target
   takes a stop at 0: rest is implicit, and a stop
   there is refused.
   ```jsonc
   "bakes": { "targets": [
     { "id": "tail_L-ParamAngleX", "param": "ParamAngleX", "parts": ["tail_L"],
       "grid": { "cols": 1, "rows": 6 },
       "stops": { "-30": [[dx, dy], … 14 times], "-15": […], "15": […], "30": […] } },
     // … ParamAngleY, ParamAngleZ, then the four swings (and ParamBodyAngleZ where probed), for every part
   ] }
   ```
4. Rig again with the same arguments plus `bakes`, to `iki-char/character.iki`.
   Each part prints `BAKE` lines and the gate's `CUSTOM <id> …` lines; the
   text ends `CUSTOM GATE pass` or `CUSTOM GATE FAIL: …`.

**A part cut with `over: "body"`** (hair lying on the clothes,
`hidden-paint.md`) does not hang plumb: it must move exactly as the back hair
under it does, or it slides over the shoulders. Bake it in the same `bakes`,
beside any tails (they keep the recipe above), with the same four steps and its
own lattice:

- The lattice is 8 columns × 6 rows over the part's box: the bounding box of
  the paint in `custom/<id>.png` as the merges left it, grown by 2 px on each
  side, as `{ x, y, w, h }`. Its 63 control points, row-major from the
  top-left, are `[x + w × i / 8, y + h × j / 6]` for `j` 0 to 6 and, in each
  row, `i` 0 to 8.
- The `probe_rig` queries take `"part": "hair_back"` and every such part's 63
  points, one query per (parameter, value): `ParamAngleX` at
  -30, -15, 15, 30; `ParamAngleY` at -30, -20, -10, 10, 20, 30; `ParamAngleZ` at -30, -20, -10, 10, 20, 30;
  `ParamHairBackSway`, `ParamHairBackWave`, `ParamHairBackLift` and
  `ParamHairBackLiftWave` at -20, -6, 6, 20 (the values the rig keys them at); `ParamBodyAngleX`,
  `ParamBodyAngleY` and `ParamBodyAngleZ` at -10, -5, 5, 10; `ParamBreath` at 1.
- Per part and per parameter, one target
  `{ "id": "<id>-<param>", "param": "<param>", "parts": ["<id>"], "box": { x, y, w, h }, "grid": { "cols": 8, "rows": 6 }, "stops": { … } }`
  whose every control point takes the displacement measured at that point, at
  that stop. A `null` (a point off the back hair) takes the displacement of
  the nearest control point that has one. No added swing: the hair sways as
  the back hair under it does.

The gate's lines, per part: `FOLDS` (its least triangle area ratio), `TIE` (the
tie staying on the back hair where the head does not turn), `SLIDE` (the same
where it turns), `EXPOSED` (the art it hides showing), `TIP` (where its free end
lands, report-only). `FOLDS`, `TIE` and `SLIDE` must pass. On a part cut from a
picture, `EXPOSED` often fails: the back hair filled in under the part's root
shows at the most extreme poses (a full roll with a full swing), where the
drawing had nothing to show. That is acceptable: report it to the user and do
not chase it. A gate that throws (`CUSTOM GATE FAIL: gate error: …`) or an
`INVALID: BAKE ERROR …` is a package bug: report it verbatim. The
**iki-character** skill's `rig-options.md` goes deeper (`occlusion`: a far tail
going behind the head; `bakes`: rigid parts).

Step 9 renders custom parts with one sweep more: `"sweeps": [{ "name": "roll",
"preset": "roll" }]`.
