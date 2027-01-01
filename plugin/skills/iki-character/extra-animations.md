# Iki Character — expressions, motions and loops of the character's own

The path of the **iki-character** skill for an expression, a motion or a loop
the default animations do not have (ears that droop when sad, a pout, an ear
flick, a tail's slow sway), and that must survive a re-rig. The rig writes its
default expressions, motions and loops; the character's own go into the rig as
`extraExpressions`, `extraMotions` and `extraLoops`, which merge into them, and
the written `.iki` carries the result. Every step of the
**iki-import-illustration** skill still runs; this file says what the animations
add.

## When

A character takes this path when:

- the working directory already has an `animations.json`: every rig then
  passes it, whatever it holds, or the re-rig writes the model without it;
- the character has something the default animations do not use (a part on a
  declared parameter, such as ears or a tail: `extra-channels.md`), or a look
  the defaults lack, and you judge an entry worth it;
- the user asks for one.

A character with none of these never reads this file.

Needs `@ikijs/mcp` 0.53.0. An older server drops the three keys without a
word and would overwrite the model without them, so before the first rig,
whenever the file has an entry or the user asked for an animation, look at the
connected `auto_rig_from_layers` tool's input schema: with no
`extraExpressions` field, stop and report the version it needs, rigging
nothing. This holds for an entry of your own judgement as much as a user's.

## The file

`iki-char/animations.json`, written by the agent that rigs the character: the
entries of its own judgement and those a user asked for alike, each added to
what the file already holds, so a restart or a re-rig replays them.

```jsonc
{
  "extraExpressions": [
    {
      "id": "sad",
      "parameters": [{ "parameter": "ParamEarPose", "value": -1 }],
    },
    {
      "id": "pout",
      "description": "Pouting with the eyes aside: sulking, playfully offended, wanting to be coaxed.",
      "parameters": [
        { "parameter": "ParamMouthForm", "value": -0.8 },
        { "parameter": "ParamEyeBallX", "value": 0.8 },
        { "parameter": "ParamAngleZ", "value": -6 },
      ],
    },
  ],
  "extraMotions": {
    "EarFlick": [
      {
        "description": "Flicks the ears once: a sound caught, sudden attention.",
        "duration": 0.6,
        "fadeIn": 0.05,
        "fadeOut": 0.1,
        "curves": [
          {
            "parameter": "ParamEarPose",
            "keys": [
              [0, 0],
              [0.2, 1],
              [0.6, 0],
            ],
          },
        ],
      },
    ],
  },
}
```

`extra-channels.json` is another file, the user's, and this one never holds
its keys.

## Passing it

Every rig, the bare measuring rig too, takes the file's
`extraExpressions`, `extraMotions` and `extraLoops` as they are, a key left
out when the file lacks it. A refusal, `INVALID: extraExpressions[i]…`,
`INVALID: extraMotions["<group>"][k]…` or `INVALID: extraLoops["<group>"][k]…`,
names an entry of this file and writes nothing: correct the entry and rig
again.

The tool's `extraExpressions`, `extraMotions` and `extraLoops` field
descriptions hold the rules of the call (how an entry merges, what a term or a
curve may name, a loop's own rules); this file does not restate them.

## Judgement

- **Merge or add.** To change how a default plays (`sad` also lowering the
  ears), give an entry with the default's id and only the terms to add or
  change: the rest of the default stays. A look the defaults lack is a new id
  with a description a host's picker can choose by: what it shows and when it
  fits, as the defaults' descriptions say (`describe_iki` lists them). A
  default the rig left out for this character (`shy` without a blush or a gaze)
  is a new one here and needs its description.
- **A motion group is replaced whole.** An entry named `Nod` replaces every
  clip of the default `Nod`; a motion of the character's own takes a name of
  its own unless the default itself is wrong for this character.
- **A pose on its own parameter.** A pose an expression sets goes
  on a parameter no spring writes: a part a spring also swings (ears on a lag)
  takes its pose on a parameter of its own beside the spring's
  (`extra-channels.md`), baked on the same part. A term on the
  spring's output would never show. A motion's pose goes there too when the
  spring should go on swinging the part under it.
- **Hair a motion moves itself.** A motion or a loop may key a spring's output
  (`ParamHairSwayX` in a gust of wind), which holds the spring off that
  parameter while it plays, so key it all the way through, as the hair should
  move. A loop holds it for as long as it is active: on `Idle` the hair would
  never answer the head again. Needs `@ikijs/mcp` 0.71.0; an older server
  refuses the curve (`INVALID: … is the output of …`), and a host's
  `@ikijs/engine` before 0.18.0 plays the clip with the spring's hair.
- **A quick one-shot sets its own fades.** A clip without `fadeIn` fades in
  over the format's default, capped at half the clip, and a peak inside that
  time plays scaled down: an ear flick keyed to 1 at 0.12 s of a 0.6 s clip
  reached about 0.45 on a cat-eared import. Give a clip that peaks early a
  short `fadeIn` and `fadeOut`, as every default motion has its own `fadeIn`.
- **Rest at the ends.** A one-shot starts and ends on the parameter's rest
  value, so it leaves nothing behind. A loop starts and ends on one value at a
  turning point, where the motion slows, so its seam does not show.

## Reading the result

- No line reports what was merged: `describe_iki` on the written model lists
  the expressions, motion groups and loops it carries, with their
  descriptions, and the new ones must be among them.
- `render_poses` cannot play an expression or a motion: it shows an
  expression's look only as a pose of the values its terms reach, passed as a
  `poses` entry. A motion or a loop is watched in a player: the playground
  (`rig-options.md`, "Looking at the model") plays the model's expressions, motions and loops from its controls.
