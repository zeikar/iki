# Iki Character — a channel of the character's own

The path of the **iki-character** skill for a movement the rig does not make
(a leg shift, a chest bounce, a bangs lag) on a parameter a host or a spring of
the character's own drives, and that must survive a re-rig. The character
declares the parameter itself, bakes the hair or the body on it and, for a
movement that should come by itself, gives it a spring; the written `.iki`
carries the parameter, the warps and the spring, and a host (the playground's
slider, an app) sets the value otherwise. Every
step of the route taken (**iki-import-illustration**, or the **iki-character-loop** skill's
`whole-set.md` and the artist's pipeline) still runs; this file says what the channel adds.

## When

A character takes this path when a movement is wanted that no rig parameter
makes, on a parameter a host or a spring of its own drives, and its user
keeps the channel in the working directory's `extra-channels.json`. A
character with no such movement never reads this file.

Needs `@ikijs/mcp` 0.48.0. An older server drops `extraParameters`, so the
`bakes` that names the parameter is refused: as `INVALID: bakes needs
customParts…` on a character without custom parts, as
`INVALID: bakes.targets[i].param…` on one with them. A spring (`extraPhysics`)
needs 0.49.0: an older server drops the key without a word and would
overwrite the model without its springs, so before any rig of a file whose
`extraPhysics` is not empty, look at the connected `auto_rig_from_layers` tool's input
schema: with no `extraPhysics` field, stop and report it, rigging nothing.

## The file

`iki-char/extra-channels.json`, the user's, which nothing ever rewrites:

```jsonc
{
  "extraParameters": [
    {
      "id": "ParamLegShift",
      "name": "Leg Shift",
      "min": -1,
      "max": 1,
      "default": 0,
    },
  ],
  "extraPhysics": [
    {
      "id": "legShiftLag",
      "inputs": [{ "parameter": "ParamAngleX", "weight": 1, "mode": "lag" }],
      "output": { "parameter": "ParamLegShift", "scale": 0.7 },
      "mass": 1,
      "stiffness": 34,
      "damping": 3.6,
    },
  ],
  "targets": [
    {
      "param": "ParamLegShift",
      "parts": ["body"],
      "grid": { "cols": 1, "rows": 3 },
      "stops": {
        "1": [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
          [4, 0],
          [4, 0],
          [4, 0],
          [4, 0],
        ],
      },
      "mirror": true,
    },
  ],
}
```

It is kept out of `bakes.json` because the loop's artist writes that file from
scratch with `bake.mjs`, and only for a character with custom parts.

## Passing it

Every rig, the bare measuring rig too, takes the file's `extraParameters` and
`extraPhysics` as they are (leave `extraPhysics` out when the file has none);
every rig but the bare measuring rig also takes one `bakes`
object assembled the same way everywhere: `{ targets, meshes? }`, where
`targets` is `bakes.json`'s targets followed by the file's, and `meshes` is
`bakes.json`'s when it has one.

- With a `bakes.json`: `{ "targets": [ …bakes.json's…, …the file's… ], "meshes": bakes.json's }`.
- Without one: `{ "targets": <the file's targets> }`, never the bare array.
- A file that only declares has no target: leave `bakes` out, since
  `bakes.targets` must be a non-empty array.

The tool's `extraParameters`, `extraPhysics` and `bakes` field descriptions hold
the rules of the call (what an id may be, which parts a target may name, the
body's room, what a spring may read and write) and how a spring's `PHYSICS`
line reads; this file does not restate them.

## Judgement

- **Which parts.** On a declared parameter a target names `hair_back`,
  `hair_front`, `hair_side_L`, `hair_side_R`, `body` and custom parts, and
  nothing else. The face plate, the features and the arms are refused.
  A role part's motion on the rig's own parameters stays the rig's: tune the
  hair with `rigPlan`, correct one stop with `patches`.
- **A graded lag.** The tips of a lag move most, the roots hold: give the rows
  of the lattice near the hairline zero and grade them to the full lag at the
  tips, with a stop at the half value too. `hair_front`'s mesh has about 32 px
  cells, so a field finer than that is read at its vertices only.
- **A weight shift.** From `@ikijs/mcp` 0.58.0 `rigPlan.legs.sway` makes one on
  the body's own angles: use that, and a channel only for a shift something else
  drives. For the channel, put the largest pull at the pelvis (the waistband's
  row) and let it fall in a straight line to zero at the ankles, the feet
  held, with the rows just above the waistband following a little. A peak at
  the thigh under a held waistband bows the legs and shears the shorts, and
  reads as knees swaying under a still pelvis.
- **The body's room.** The body's lattice ends 6 px past its box, and no
  vertex of `body` may land outside it (for a custom part worn on the body it
  widens, so that part has no such limit). That limits the body's outline at the box's
  edges, not the size of a pull: legs that stand well inside the box of a
  wider jacket can shift by tens of px, and a shift of a few px is hard to
  see on a whole figure. Hold the lattice's outer columns still, or keep
  their pull inside the room, and when several body channels are declared
  keep the SUM of their largest pulls inside it: two channels that each fit
  and leave together are refused. The head, the neck and the arms do not
  follow a body bake; it moves the torso's drawing.
  A vertex under the hips' line at rest (under the ankles', with
  `rigPlan.legs.sway`) keeps the written displacement at
  every pose; one above it is carried by the body warp there.
- **A spring.** Lag for a movement that trails and returns to rest, follow for
  one that holds while the input is held. Pick an input something moves: the
  idle moves the head's angles and `ParamAmbientSway`, the default motions the
  head's angles and `ParamBodyAngleY`. `ParamBodyAngleX` moves in Shake and
  TurnAway alone and `ParamBodyAngleZ` in Tilt, Wink, Wave and the Swaying loop
  (`@ikijs/mcp` 0.59.0; none before), so a spring on one stands still until
  those play, or a host or an entry of `animations.json`
  (`extra-animations.md`) turns the body. `ParamAmbientSway` is the follow input for a drift in idle. Pick
  `scale` from the parameter's range and the bake's outermost stop, starting
  near 0.7 of the range; stiffness is how fast it swings and damping how soon
  it settles.
- **A part worn on the body** (a bow: a custom part on `bodyWarp`). Hold the
  knot, swing the tails about it more the further down they hang, and rock the
  wings a little. A second, softer spring on the tips alone makes them trail.
  Feed them `ParamBodyAngleX` and `ParamBodyAngleZ` with a share of
  `ParamAngleX`, in lag mode, since the idle turns the head alone.
  The gate counts the shirt the bow bares as it swings (`EXPOSED`): about 10 px
  at the tails passes on a 400 px face, less for wide ones. For a character of
  parts a fail blocks the model, so keep the swing inside it. A picture's import
  accepts that fail (`custom-parts.md` there): look at the shirt under the bow at
  both ends of the swing, and report it.
- **A custom part tied to a part the channel moves** (a hairpin on the
  fringe) comes off it. Either keep the channel's field at zero over the tied
  part's whole footprint on the anchor, or name the custom part in a target on
  the same parameter: a `rigid` one takes one displacement for every control
  point of a stop, the anchor's at the tie (a graded lattice that bends it past
  the rigid rule is refused).

## Reading the result

- The `BAKE <part> <param>:` lines, one per part and channel, error under
  0.1 px (the result's top-level `bakes`).
- The `FOLD` lines read the channel at its range ends alone. Pass to
  `render_poses`, as `poses`, each interior stop alone and each stop with the
  ends of the turn, the nod and the roll (for `body`, of the body's angles
  too), with a `crop` on a full body (a requested pose without one is framed as
  the bust), and read that call's `FOLD` lines and pictures.
- One `PHYSICS` line per spring of the file. Run a `sweep` as the motion check
  for a spring fed by the head, matched to its input's axis (`turn` for
  `ParamAngleX`, `roll` for `ParamAngleZ`, `turn-nod` for `ParamAngleY`): look at the flipbook and
  read the parameter's values frame by frame in its `manifest.json`.
- `probe_rig` gives a point's displacement: compare it with the lattice's value
  there.
- A custom part tied to a part the channel moves and not baked on it: the gate
  reads the channel at its range ends only, so a tie that comes apart at an
  interior stop is not seen. At each interior stop look at the tie in the
  picture and compare `probe_rig`'s displacement of the anchor at the tie with
  the part's. A spring passes through every interior value in motion, so check
  those too.

## What goes stale

A stop on a declared parameter copies nothing off the rig, so a `rigPlan`
retune, a `turnTargets` change or an accepted patch batch leave it as written.
Look at it again when the part's layer was redrawn, or moved or resized by the
layout while the target has an explicit `box` (a target without `box` follows
the part's rest box). After any retune read the channel's `FOLD` lines again:
the rig's own motion it adds to has changed.

## How it is driven

The idle, the default expressions and a custom part's `occlusion` never read
the parameter and the idle never writes it. A host sets it (the playground
shows a slider under the name given), and the player clamps the value to the
declared range. A spring of the file writes it on every update, over a host's
earlier write; a host's write after the update shows until the next one. An
expression, a motion or a loop of `animations.json` (`extra-animations.md`)
may write a parameter no spring drives.
