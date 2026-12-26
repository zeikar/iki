# Iki Character — picking a rig-plan value

The plan-retune path of the **iki-character** skill: how the artist picks the
value of a `rigPlan` field it is about to retune, from renders, by a search of
small comparisons with `render_rig_plan_ladder`. Every step of the **iki-character-loop** skill's
`whole-set.md` and the artist's pipeline still runs; this file says how the value is chosen.

## When

A critic `retune` of `rigPlan.<path>` is about to be applied. The finding names
the field, the defect, the pose where it reads, the direction and a value (one
catalog step from the field's current effective value in that direction, or
the recommended span's edge). A finding without a direction and a value is not
searched. Needs `@ikijs/mcp` 0.47.0; on an older server there is no such tool,
and the finding's value is applied as before.

## Why pairs

"Which of these two is better" is the question a picture answers reliably; a
ranking of many near candidates is not (an image model told near neighbours
apart unreliably and judged clearly different pairs right). So the tool's
default ladder, the whole recommended grid, is never what the pick rests on.
Nor is a plain bisection: the preference is not monotone (lowering
`hair.crown` removes the front hair's slide as one sheet and adds a bend
through the strands), and a wrong early judgement would never be recovered.

## The inputs of one call

Every call of the search is one `render_rig_plan_ladder` call with:

- this round's rig inputs (layers, `quantizeColors`, `patches`, `customParts`,
  `bakes`, `turnTargets`, the rest), with `bakes.json` as it stands after any
  re-derivation the round's other triggers called for. The search adds no
  trigger of its own;
- `rigPlan`: the accepted plan with `field` at the kept value K;
- `field`, and `values`: the one candidate C (the tool adds K as the current
  value, so the call is a two-cell A/B);
- `sweep: true` on a field that shows on the turn (on `nod.angle` it renders the
  `turn-nod` sweep; `body.angle` shows half of itself there, the body following
  the head, and `legs.sway` about a third, so judge that one on its pose
  stills);
- its own `outDir`: `<workdir>/renders/ladder/c1` for the first call, then `c2`
  to `c4`, so the pictures of the whole path remain.

## The search

It holds a kept value K, which starts as the accepted plan's value, and a
bound B, which does not exist until a candidate ahead of K loses.

1. The first candidate C is the value the finding names, so you and the critic
   start from the same number (the critic counts its step from the field's
   effective value, which a clamped field builds below what its plan asks). After
   that C is, with no bound, K moved one catalog step further in the direction,
   stopping at the recommended span's edge when the step would pass it; with a
   bound, the midpoint of B and K's effective value as the call's `VALUE` line
   reads it.
2. C wins when it is better on the named defect and nothing else is worse (see
   Reading one call). K becomes C, and the next candidate goes on from there, a
   step further while there is no bound.
3. C loses when it is worse, or better on the named defect with a new defect.
   B becomes C. The bound is therefore always ahead of K in the direction,
   never behind it.
4. The search ends, keeping K, when: the text reports no region; or the two
   cannot be told apart on the crops and sweep frames, looked at also where
   each `MOVED` line's point and pose say they differ most (the perceptual
   floor is the stopping rule, on purpose: the numbers locate a difference and
   show a regression, they do not keep the search going); or the two can be
   told apart and neither is preferred, a tie; or K is at the recommended
   span's edge in the direction with no bound; or the next midpoint would lie
   outside the recommended span; or four calls were made for the field this
   round.
5. Each call's values, what was seen and which value was kept go into your
   report, one `LADDER <n>:` line per call, and the orchestrator passes those
   lines to the user and to the critic.

`planRejected` is read against the move from the accepted plan's value, since no
K in between was ever applied. A `judged:` entry that rules out this field in
this direction from that value ends the search before its first call: report
the finding under `ESCALATED`, as for any ruled-out move. An entry that rules
out one exact move from that value makes its `to` a candidate that is not
rendered: take it as lost (it becomes the bound); it uses none of the four
calls.

The pick is applied once, at the search's end, as the plan retune is applied
(in `rig-options.md` and the artist's Applying findings).

## Reading one call

The text first. Then only the paths this call's result lists, never another
file in the directory: the crop sheet at the pose the finding names, the other
crop sheets, each value's sweep sheet.

- The text reports no region: nothing is read, the pair is the same picture,
  the search ends.
- Otherwise read the crops whatever the `MOVED` lines hold. A part on the
  `UNMEASURED` line has no numbers and is judged on the crops alone. A
  `MOVED` line's point and pose say where to look when the pair looks the same.
- Better means: the defect the finding names is less at the candidate, and
  nothing else is worse: a new fold offender or clamp on its `VALUE` line, a
  new defect in the crops or the sweep frames (such as the strands bending
  between crown and fringe). A pair that differs with the named defect no less
  and no more, and nothing new, is a tie.
- Custom parts: the `BAKES` line means the round's bakes were reused at every
  value. For a field applied directly in `rig-plan.json`, a part's larger slide
  or failed gate line at the candidate is not counted: the round's rig
  re-derives the bakes, as after any `rig-plan.json` change, and its gate is
  read then. For a gated field both rigs of the pair take the one `bakes.json`,
  so it is counted, and a candidate with a failed gate line is turned down.
- A stop: `LADDER STOPPED: … custom gate error` is the artist's existing
  gate-exception case (`ESCALATED`, `BLOCKED: custom gate`, nothing applied).
  Any other failed call is reported with its message and the search ends at the
  kept value.
