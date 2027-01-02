# @ikijs/engine

## 0.18.1

### Patch Changes

- 078fa46: A motion or a loop keyed past its parameter's range fades over the whole fade. The fade used to run from or to the raw key, so a loop holding 100 on a parameter that ends at 20 sat at 20 for most of its fade-out and then dropped, and reached 20 early on the way in. The curve is now clamped to the range before it is faded. An expression on the same parameter composes over the clamped value too: an `add` of -5 over that loop shows 15, where it showed 20.
- Updated dependencies [30b6cdd]
  - @ikijs/format@0.21.0

## 0.18.0

### Minor Changes

- bcc1f04: A motion's or a loop's curve on a physics output now plays. `IkiMotion` used to let the spring or chain overwrite it in the same update, so a clip that moved the hair itself (a gust of wind) showed the spring's hair instead. Its keys now go over the value physics gives that output, fading in from it and back to it as on any parameter, and the spring steps on underneath, so it is in motion when it takes over again. An output the clip does not key stays on its spring, and an expression on a physics output is still overwritten.

  This changes how a model plays that already carries such a curve, which was ignored until now.

## 0.17.5

### Patch Changes

- 5df75ef: A frame takes less CPU time, the more so the more parts are warped (`renderFrame` in Chromium on an M4: 1.56 ms to 0.54 ms for a character with 23 separately rigged strands, 0.79 ms to 0.50 ms for a bust). A warped vertex looks for its grid cell from the last vertex's instead of from the grid's edge, keyforms whose offsets are all zero are skipped, and a mask or an occluder drawn for several parts is posed and uploaded once a frame. Every draw is the same. An edit made in place to a model already loaded is no longer sure to show: load the edited model.

## 0.17.4

### Patch Changes

- d11f4ba: A character comes back after the browser loses its WebGL context (the GPU ran out of memory, a phone put the page in the background). The player used to stay blank until the host made a new one; now it asks for the context back, uploads the model again and draws it with the parameters as they are. A `load()` that ends while the context is lost resolves, and its model is drawn once the context is back. The host has nothing to do; one that already makes a new player after a loss should `destroy()` the old one, which now comes back too.
- Updated dependencies [736510e]
  - @ikijs/format@0.20.0

## 0.17.3

### Patch Changes

- Updated dependencies [394c9e4]
  - @ikijs/format@0.19.0

## 0.17.2

### Patch Changes

- Updated dependencies [ffa7c39]
  - @ikijs/format@0.18.0

## 0.17.1

### Patch Changes

- Updated dependencies [aaad025]
  - @ikijs/format@0.17.0

## 0.17.0

### Minor Changes

- 3267ed5: A part can carry more than one two-parameter warp: `IkiPart.warps2d`, an optional list summed with `warps` and `warp2d` (`partWarps2d(part)` lists them all). A model that uses it is accepted by an older release, which drops the key and draws the part without that bend; `IKI_FORMAT_VERSION` stays 1. New standard parameters `EyeFormLeft` / `EyeFormRight` (`ParamEyeLForm` / `ParamEyeRForm`, −1..1): the upper lid's slant, −1 a glare, +1 a sad eye. The engine's renderer, `landParts`, `checkFolds` / `foldPoses` and `checkPhysics` read the new list.

### Patch Changes

- Updated dependencies [3267ed5]
  - @ikijs/format@0.16.0

## 0.16.0

### Minor Changes

- 207c12e: `IdleMotion` (and `IkiMotion`, which passes the model's parameters) now keeps the arms alive on a model that declares `ParamArmL` / `ParamArmR` / `ParamElbowL` / `ParamElbowR`: it writes each every update, a shoulder sway of about ±2° and an elbow bend of up to 6° toward the body, easing in from rest over 8 s, inside each declared range. `drivenParameterIds` lists them after the existing ids. A host that poses the arms itself must write them after `update()` every frame: a value written before `update()`, or only once, is now overwritten. A model without them, and an `IdleMotion` built without `parameters`, are unchanged, and no model's rng sequence changes: the arms draw nothing. An arm parameter whose default is not finite (a model that skipped the validator) rests at 0 in the idle, clamped into its range, as it does in the player's store. `checkPhysics`'s idle run moves the declared arms too, so a physics rig or chain that reads an arm parameter gets a different idle reading; no auto-rigged model has one. `@ikijs/mcp` bundles the engine for the physics report `auto_rig_from_layers` and `render_poses` return, which changes the same way. That an idle should keep the arms alive follows a report from Hikari (JayDev-27), a downstream app that renders with Iki.
- 930a4e3: `IkiPlayer` gains three methods for a host that paces its own frames. `renderFrame()` is now public: it draws one frame at once, so such a host calls it after its parameter writes instead of `start()`; after `destroy()` it does nothing. `getContentBounds()` returns the box of what the current pose draws (alpha above about 6 %, clip masks respected) as an `IkiView` ready for `setView`, whatever the current view and the canvas's size, to about 1/1024 of the pose's geometry box, or `undefined` when nothing is drawn; it renders offscreen and reads pixels back, so measure once rather than every frame. `hitTest(x, y)` takes CSS pixels from the canvas's top-left (a pointer event's `offsetX` / `offsetY`) and returns the id of the topmost part drawn there in the current pose and view, or `undefined` over nothing; the model carries no hit areas, so the host maps part ids to its own areas. These follow a report from Hikari (JayDev-27), a downstream app that renders with Iki and had to cast to reach `renderFrame()`, scan pixels for the bounds and guess the head from the canvas's height.

## 0.15.0

### Minor Changes

- 75afeb1: A model declares loops, and a host switches between them.

  `@ikijs/format`: new optional `loops` map, shaped like `motions` (group name to clips). One loop is active at a time and `Idle` (`DEFAULT_LOOP`) is the one a model starts on. A loop takes over only the head and gaze parameters it animates; to still one, key it at a constant. A loop's first clip's `fadeIn` and `fadeOut` time a switch and, absent, are `DEFAULT_FADE_SECONDS` without the half-clip cap; they are not bounded by the clip's `duration`.

  Breaking, with no `IKI_FORMAT_VERSION` bump before 1.0: a model with `motions["Idle"]`, which earlier releases accepted and looped, is now refused. Declare it under `loops["Idle"]` instead. Every clip of a loop must animate the same parameters, so a multi-clip `Idle` whose clips keyed different parameters is refused even under `loops`; the fix is a one-key constant curve in the clips that lacked the parameter. `IDLE_MOTION_GROUP` is replaced by `DEFAULT_LOOP`.

  `@ikijs/engine`: new `IkiMotion.setLoop(group)`, which returns whether the loop exists, and `IkiMotion.activeLoop()`. A switch fades from the pose on screen, timed by the entering loop's first clip. `"Idle"` always exists: the model's `loops.Idle` when declared, else the procedural idle.

  Behavior change for a declared `Idle`: it used to still all five head and gaze parameters (`AngleX/Y/Z`, `EyeballX/Y`), whether it keyed them or not. Now the procedural drift and gaze continue on the ones it does not animate, and the head follows a gaze target on the axes it leaves. A model that wants one still keys it at a constant. `drivenParameterIds` always lists the head and gaze parameters.

  `@ikijs/mcp`: a model with `loops` validates and renders.

### Patch Changes

- Updated dependencies [75afeb1]
  - @ikijs/format@0.15.0

## 0.14.0

### Minor Changes

- 056a292: A part's `warp2d` is drawn. The player and `landParts` sum its two-parameter blend with the part's `warps`, for a free part and for a child of a warp deformer alike. `checkPhysics` reads both of its axes as parameters the part reads, and measures an output that is one axis at each stop of the other axis, so a rig keyed only where the other axis is off rest no longer reads `frozen`. `foldPoses` adds every authored stop pair of a part's `warp2d` as a pose of its own and, for an eye whose EyeOpen and EyeSmile one is keyed on, the shut smiling eye (EyeOpen at its min, EyeSmile at its max) at every angle corner, so the pose count of such a model grows (at most 128 more, plus the stop pairs); a model without one gets the poses it got before.

### Patch Changes

- Updated dependencies [77caf7a]
  - @ikijs/format@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [0c9a398]
  - @ikijs/format@0.13.0

## 0.13.0

### Minor Changes

- 4479170: Three things a host needs to drive the engine without guessing at its state.

  New `IkiMotion.activeMotion()`: the one-shot `playMotion` started, as `{ group, index }`, or `null` before any and from the `update()` that plays it out. It runs on the clips' own clock, which advances at most `MAX_DT_MS` per update, so a long frame gap does not end it early; a rejected `playMotion` leaves it as it was. The engine only reports it: which clip may interrupt which stays the host's call.

  Behavior change: `setGazeTarget(x, y)` now moves the eyes on a model that declares an `Idle` motion group, where it used to move nothing and a host wrote `EyeballX/Y` itself after `update()`. The eyes spring to the target as the idle eyes do (same stiffness, clamped to ±1, a non-finite pair ignored); the head stays the `Idle` clips', with no follow. While a target is set it wins over any `EyeballX/Y` the `Idle` clips animate, and a one-shot or an expression still composes over it; with no target set the clips' eyes play as before. `clearGazeTarget()` springs the eyes back to what the clips write, else to their resting values, writes them there exactly once, and stops writing them, so nothing of the target is left in the store. Under an `Idle` group `drivenParameterIds` now lists `EyeballX/Y`. A host that wrote the eyes itself after `update()` should drop that and call `setGazeTarget` instead; written after `update()` they still win, as any host write does. A model without an `Idle` group behaves exactly as before.

  New `IkiPlayer.cancelLoad()`: supersedes any in-flight `load()` as a newer one would (it resolves `{ superseded: true, failedTextures: [] }` and adopts nothing), while the installed model stays and keeps rendering. For a host whose next request failed before it reached `load()`, which would otherwise let the older load land after it. With no load in flight it does nothing.

## 0.12.2

### Patch Changes

- Updated dependencies [5bb4430]
  - @ikijs/format@0.12.0

## 0.12.1

### Patch Changes

- 42f4817: Docs only: the package READMEs and npm descriptions carry Iki's new tagline, "the open Live2D alternative that rigs itself", and `@ikijs/mcp`'s description and keywords name the one-picture cut. No code change.
- Updated dependencies [42f4817]
  - @ikijs/format@0.11.1

## 0.12.0

### Minor Changes

- a2d872d: The procedural idle moves like someone sitting still rather than a loop. `IdleMotion`, and so `IkiMotion`, drops its fixed sines: the head drifts on seeded two-octave value noise through soft springs (up to about ±6° on the turn and ±4° on the nod and roll, faded in over the first 4 s), so it settles and pauses; the gaze holds a point, then jumps on stiff springs every 0.8–3.3 s, back to the viewer on 40 % of the jumps, and the head turns and nods after it (10° per unit of gaze), so the eyes lead and the head follows; 18 % of blinks come in pairs 70 ms apart; and each breath rises over the first 40 % of its cycle, falls back to 0 by 88 % of it and rests, draws its own length in 3.2–4.6 s, and lifts the head 1° at full breath. Under a declared `Idle` group the breath lift and the gaze follow go with the rest of the procedural head.

  New `IdleMotionOptions.parameters`, the model's declared parameters. When they include `ParamBrowLY` / `ParamBrowRY`, idle writes that brow every frame: its rest, dipping 0.06 below it with each blink. `IkiMotion` passes `model.parameters`, so a model that declares brows now has them in `drivenParameterIds` and written by idle, also under an `Idle` group (an `Idle` curve on a brow is written over the dip). A host that drives the brows itself writes them after `update()`. Known limit: under an expression that holds the eyes shut, the brows still dip on each idle blink.

  New `setGazeTarget(x, y)` / `clearGazeTarget()` on `IdleMotion` and `IkiMotion`: hold the idle's gaze on a point of the host's (a pointer, a face tracker), in `EyeballX/Y` units clamped to ±1, with the head following it as it follows the idle's own picks; a non-finite pair is ignored. On clear the gaze returns to the idle's current pick. Under a declared `Idle` group it moves nothing, and a host writes `EyeballX/Y` itself after `update()` as before.

  What a host sees change: `ParamBreath` rests at 0 (was 0.5) on the first frame and between breaths. The idle head now turns well past the old sway's ±3.5°, so a host that adds its own head motion on top of the idle (a pointer turning the head) stacks it on a larger drift plus the gaze follow; send the pointer through `setGazeTarget` instead. A seeded idle draws a different sequence from the same rng. `@ikijs/mcp` bundles the engine for the physics report `auto_rig_from_layers` and `render_poses` return, whose idle run goes behind the seeded procedural idle: its idle peaks, times and moves come out different for the same model. The `customParts` occlusion guidance in the tool description now says the idle turns through a switch placed a degree off rest.

## 0.11.0

### Minor Changes

- b45e95a: Draw `IkiPart.occlusion`: a part is hidden where its `by` parts cover it (their drawn alpha at least 0.5), by an amount keyed linearly on a parameter. The part is drawn outside the coverage at full strength and inside it at `1 − amount` through the stencil buffer, so there is no seam; at amount 0, or without a stencil buffer (`load()` logs it), it draws as before. A model without the field takes the same path as before. New export `occlusionAmount(occlusion, value)`.

### Patch Changes

- Updated dependencies [36ce8a1]
  - @ikijs/format@0.11.0

## 0.10.0

### Minor Changes

- 71eb734: `landParts(model, values, partIds)`: a host- and role-agnostic readout of where parts land at a pose, by the renderer's own path, for geometry diagnostics. Nothing about rendering or motion changes.

## 0.9.1

### Patch Changes

- 568139e: `PhysicsMotion` emits the spring state carried forward to the frame's time (`x + v·remainder`) instead of the state at the last whole 1/60 s sub-step. With a varying number of sub-steps per frame (0/1/2 at 60 fps with timestamp noise, 0/1 at 120 Hz) a lag output saw-toothed by about ΔL·scale although its inputs moved smoothly, which showed as hair jitter. The integration, the seed frame and the finiteness guard are unchanged.
- Updated dependencies [3eac58d]
  - @ikijs/format@0.10.0

## 0.9.0

### Minor Changes

- eb4579a: `PhysicsMotion` follows or lags each of a rig's inputs. The spring chases the sum of every input's signed-normalized value × `weight`, and the output carries `scale·(x − L)`, `L` being the lag inputs' share of that sum: a follow input (also when `mode` is absent, so every existing rig plays as before) holds the output displaced while its value holds, and a lag input swings the output while its value moves, then lets it settle back to rest. A rig seeded with a lag input already displaced emits rest, without a kick. Inputs are not smoothed, so a one-frame step on a lag input snaps the output by `−scale·weight·Δn` before the spring catches up. A non-finite timestamp re-emits every rig's last output without reading its inputs.

  `checkPhysics` steps each input of a spring alone and reports the run that moves the parts most. A spring's `input` lists every input in rig order, `step.values` names the reported run's setting, instability is read over every run and the idle (a `why` naming a multi-input run's setting, as a chain's does), and a spring none of whose inputs has a range reads `frozen` naming them. A lag input's step peaks at once at `−scale·weight` (less one sub-step) and its `final` reads rest. A one-input spring reports the same numbers and wording as before.

  `IdleMotion` writes a ninth parameter, `AmbientSway`: `0.6·sin(2πt / 2.9 s) + 0.4·sin(2πt / 4.3 s)` on its internal clock, so it spans exactly −1..1 and the resting pose writes 0. It is appended to `drivenParameterIds` after `AngleZ`, so the first eight ids keep their write order, and it takes no rng draw, so a seeded run's blinks and gaze keep their sequence. A model that does not declare it drops the write. Under a declared `Idle` group it stays procedural with blink and breath: `IkiMotion` keeps writing it, and its `drivenParameterIds` lists it after `Breath`.

### Patch Changes

- Updated dependencies [bb44a3e]
  - @ikijs/format@0.9.0

## 0.8.0

### Minor Changes

- bc0dc37: `checkPhysics(model)`: a report-only check that each physics rig moves the parts and stays bounded, with the engine's own drivers. It runs the real `PhysicsMotion`, `HairChainMotion` and `IdleMotion` on a synthetic 60 Hz clock, one fixed sub-step a frame, and reports a `PhysicsTarget` per `model.physics` rig and per chain segment: ok, frozen or unstable, what reads its output, its step and idle amplitude, and the largest vertex move in model px. The step holds a fresh rig's input at its far end, the end farther from its default, for 5 s; a chain steps every parameter that turns its anchor (probed at both ends and every warp keyform stop) alone, in its own run. The idle runs every rig and chain together behind the procedural idle, on a seeded rng, for 30 s. The pixels come from landing every part as the renderer lands it, at every value the step emitted, against the parts landed at rest.

  A target is unstable when a spring's one-sub-step map has a spectral radius over 1 (exact, in closed form) or sits on its undamped boundary `dt²k/m = 4`, where the radius is exactly 1 but the state grows; when a driver's finiteness guard fires; or when the raw output stays past one bound of its range for 60 consecutive frames, in any run. A chain's update is nonlinear, so it gets no radius verdict: a chain that grows yet stays finite and inside its range trips none of these, and is deferred to a later slice (the auto-rig generates no chains); it shows only in the numbers. A target is frozen when nothing reads its output, its input has no range, nothing turns its chain's anchor, or the step moves the parts under 1 model px. Amplitudes are numbers only: however little the idle moves an output, that never flags, though a guard or a pin in the idle does.

  `PhysicsMotion` and `HairChainMotion` gain `resets`, per output: how many times the finiteness guard reset its state or replaced a non-finite product — guard activations, not repaired frames. It is a diagnostic; the emitted values are unchanged.

  Nothing is refused and rendering is unchanged. The engine still depends only on `@ikijs/format`, and `IKI_FORMAT_VERSION` is unchanged.

## 0.7.0

### Minor Changes

- b6d1f10: `checkFolds(model, options?)` and `foldPoses(model)`: a report-only check for folds in a rig, with the engine's own evaluation. `foldPoses` lists the poses to check: rest, every movable parameter alone at its min and at its max, and every corner of the declared head and body angles alone, then crossed with each eye on its own, the mouth, the arms and the elbows shut and open (2112 corner poses at most, besides rest and the single extremes). `checkFolds` sweeps every warp deformer's grid cells and every mesh part's triangles over them and reports, per target, the least ratio of a triangle's signed area at a pose to the same at rest, with that pose and where the triangle sits: at or under 0 a flip, under 0.1 a collapse. An optional `expected` predicate keeps by-design closures (a mouth shut) apart from defects.

  A part's triangles land as the renderer lands them, against its authored mesh through the static matrix chain: a static scale or reflection cancels out, a bound one counts, and a vertex that lies past its warp grid's edge (where the grid pins it) shows already at rest.

  Nothing is refused and rendering is unchanged. The engine still depends only on `@ikijs/format`, and `IKI_FORMAT_VERSION` is unchanged.

## 0.6.2

### Patch Changes

- 9edc525: The READMEs name the plugin as a Claude Code / Codex plugin, `@ikijs/mcp`'s README shows how to register the server in Codex, and its npm keywords add `codex`. No code changes.
- Updated dependencies [9edc525]
  - @ikijs/format@0.8.1

## 0.6.1

### Patch Changes

- Updated dependencies [e4a3dac]
  - @ikijs/format@0.8.0

## 0.6.0

### Minor Changes

- 0c5e68c: `IkiPlayer.setView(view?)` and the `IkiView` type: a host-owned view in model
  units (centre `x`/`y` and `width`/`height`) that the engine fits and centres
  instead of the model's box. Use it for a full body whose raised arms leave the
  box, or for a face crop. Unset, rendering is unchanged; it throws on a
  non-finite or non-positive view, and it survives `load()`.

  The room is the host's to choose: a combined pose (arm, outward elbow, body and
  head lean) sets how far the model reaches, and only the host knows its pose set.
  Nothing in the format moves; `IKI_FORMAT_VERSION` is unchanged.

## 0.5.3

### Patch Changes

- Updated dependencies [81c6e64]
  - @ikijs/format@0.7.0

## 0.5.2

### Patch Changes

- Updated dependencies [1f7b83f]
  - @ikijs/format@0.6.0

## 0.5.1

### Patch Changes

- Updated dependencies [d870f84]
  - @ikijs/format@0.5.0

## 0.5.0

### Minor Changes

- 7a81d9a: A matrix deformer may hang from a warp deformer and rides it rigidly.
  - `@ikijs/format`: a matrix deformer may name a warp deformer as its
    `parent`. Its rest `pivot` must lie inside the warp's rest grid, or
    `parseIkiModel` throws a path-qualified `IkiFormatError`. A warp under a
    warp is still rejected, and a physics-chain segment output that drives a
    warp ancestor's parameter is rejected as feedback. `IKI_FORMAT_VERSION` is
    unchanged (v1 is unstable before 1.0), but **a model that uses this is
    rejected by an earlier `@ikijs/format`** ("matrix deformers cannot be
    children of a warp deformer"), so a host on an older engine or format
    cannot load it.
  - `@ikijs/engine`: matrix and warp deformers resolve in one topological
    pass. A matrix child follows its warp parent rigidly: its pivot is mapped
    through the deformed grid and it takes the warp's local rotation, with no
    scale or shear. Existing models resolve as before. A `HairChainMotion`
    anchored under a warp now follows the warp's rotation.
  - `@ikijs/editor`: `validateDeformerReparent` and `SetDeformerParent` accept
    a matrix target under a warp parent when its pivot lies inside the warp's
    rest grid; a pivot outside it, or a warp child, is refused before the model
    or the undo stack changes.

### Patch Changes

- Updated dependencies [7a81d9a]
  - @ikijs/format@0.4.0

## 0.4.0

### Minor Changes

- 0ed051c: A model can declare expressions and motion clips, and the engine plays them.
  - `@ikijs/format`: adds the optional `expressions` (parameter values blended
    `add`, `multiply` or `overwrite`, with fades) and `motions` (keyframe clips,
    grouped by name, whose curves are `smooth` monotone cubics by default or
    `linear`) fields on `IkiModel`, each entry with a required description,
    `IDLE_MOTION_GROUP` (`"Idle"`), and `DEFAULT_FADE_SECONDS`, the length of a
    fade left out (on a clip, at most half its duration; `0` is instant). A
    clip's `fadeIn` and `fadeOut` may not exceed its duration, and an `Idle`
    clip may not animate blink or breath. The change is additive, but earlier
    versions silently dropped these keys, so a model carrying malformed ones now
    fails to load (v1 is unstable before 1.0).
  - `@ikijs/engine`: `IkiMotion` gains `playExpression(id)`, `stopExpression()`
    and `playMotion(group, index)`. Replacing an expression or a running
    one-shot fades in from the current pose. Fades ease in and out along a
    smoothstep. Each frame runs idle, then clips, then expressions, then
    physics and chains; the host writes its own signals (lip-sync) after
    `update()` and wins. A declared `Idle` group replaces the procedural head
    sway and gaze, while blink and breath stay. Models without these fields
    behave as before.

### Patch Changes

- Updated dependencies [5ebfc15]
- Updated dependencies [0ed051c]
  - @ikijs/format@0.3.0

## 0.3.4

### Patch Changes

- 1d2834e: The npm descriptions, keywords and READMEs now lead with what Iki is: the open Live2D alternative that AI can build — free and MIT-licensed, with an open `.iki` format and a Claude Code plugin that draws and rigs characters. No code changes.
- Updated dependencies [1d2834e]
  - @ikijs/format@0.2.1

## 0.3.3

### Patch Changes

- 82477be: A part no longer draws a faint 1 px line of its atlas neighbour's colour along
  its top or left edge. The WebGL2 context is multisampled, and a pixel a
  triangle only partly covers was shaded at its centre even when that lay
  outside the triangle, so the texture coordinate ran past the part's atlas rect
  into the gutter above it — which holds the edge of whichever part is packed
  there (a generated character's back hair picked up its body's cream sweater).
  The texture coordinate is now interpolated at the covered samples
  (`centroid`), which keeps it inside the part's rect. Every model benefits,
  including ones already rigged; nothing about the `.iki` format changes.

## 0.3.2

### Patch Changes

- 6090b24: Textures are now uploaded premultiplied (`UNPACK_PREMULTIPLY_ALPHA_WEBGL`),
  and the fragment shader no longer premultiplies a second time. Sampled
  straight, LINEAR filtering at an alpha edge blended a texel's rgb with
  whatever rgb its transparent neighbour carried — black, or the palette entry a
  quantized atlas stored there — so hair strands drew a speckled fringe and a
  part whose edge sits on skin (the nose the composer now cuts out of the face)
  drew a one-pixel outline of that colour. Premultiplied, a transparent texel
  contributes nothing. Rendering is otherwise unchanged; the tint's alpha still
  scales the colour.

## 0.3.1

### Patch Changes

- 9ac915d: `IdleMotion`'s blink was a 120 ms symmetric triangle — the lid closed and
  opened at one speed with a corner at the bottom. It now closes over 60 ms
  (smoothstep), holds shut 20 ms and opens over 100 ms (ease-out), 180 ms in
  all, which is how a blink reads: fast down, slower up, soft at both ends.
  No API change; `drivenParameterIds` and the resting pose are unchanged.

## 0.3.0

### Minor Changes

- c45def8: `IkiMotion` runs the three motion drivers as one. Every host so far rebuilt
  the same loop by hand: construct `IdleMotion`, `PhysicsMotion` and
  `HairChainMotion` from the model, call them in that order each frame with
  one timestamp, and keep a hand-written list of the parameters they touch
  to restore on stop — a list the editor preview let drift when idle began
  swaying `ParamAngleZ`. `new IkiMotion(model, read, sink)` now builds all
  three, `update(nowMs)` runs them idle → physics → chains (physics has to
  lag the pose idle just wrote), and `drivenParameterIds` publishes every id
  they write so a host can put the pose back; each driver publishes its own
  `drivenParameterIds` too, so the knowledge of what gets written stays with
  the code that writes it. Scheduling stays with the
  host — nothing here touches a timer or the DOM — and the three drivers stay
  exported for a host that wants only some of them.

## 0.2.0

### Minor Changes

- 64617a7: Head tilt reaches the idle motion and the hair.
  - `@ikijs/engine`: `IdleMotion` now sways `ParamAngleZ` too — the smallest and
    slowest of the three head axes (±1.1° over 11.3 s), so an idle character
    tilts as gently as it breathes. Models without the parameter ignore the
    writes, as with AngleX/Y.
  - `@ikijs/format`: adds `StandardParameter.HairSwayZ` (`ParamHairSwayZ`), a
    physics output for hair swinging behind a head tilt, alongside `HairSwayX`.
  - `@ikijs/editor`: when a `hair_front` layer is present the auto-rigger now
    emits a second spring rig, `hairTilt`, that lags `AngleZ` onto `HairSwayZ`
    and declares the parameter. Two rigs because a rig has exactly one input
    and one output. Hair sway is no longer a `rotate`/`translateX` binding on
    the front hair — parts have no pivot, so that turned the bangs about their
    centre and lifted the roots off the hairline. Both hair layers now carry
    root-pinned sway warps (`bakeHairSwayWarp`, exported) on `HairSwayX` and
    `HairSwayZ`: the top row stays put and the ends swing 9% of the part's
    height at full sway, so the long back hair swings further than the bangs.
    `hair_back` is a mesh part for this; it still hangs from `headDeformer`
    (no face-warp cylinder) and bends on the turn through its own part warp.
  - `@ikijs/mcp`: `list_standard_parameters` lists the new parameter and spells
    out AngleZ's sign convention.

### Patch Changes

- d09ec76: Add `keywords` and widen the npm descriptions.

  All four packages shipped with no `keywords` at all — the field npm search ranks
  on — so none of them was reachable by the words people actually type. The root
  manifest had a good keyword list but it is `private: true` and never reaches the
  registry.

  The descriptions leaned on `.iki`, a name nobody is searching for yet, so each
  now also says what the thing is in terms that are searched: 2D puppet models,
  Live2D-style rigs, VTuber avatar animation, MCP for AI agents.

  Metadata only — no code, no API and no `.iki` contract change.

- Updated dependencies [d09ec76]
- Updated dependencies [64617a7]
  - @ikijs/format@0.2.0

## 0.1.1

### Patch Changes

- cbb3436: Report an un-awaited `load()` instead of silently reporting no parameters.

  `load()` adopts the model only after decoding its textures, so calling
  `getParameters()` on an un-awaited `load()` returned an empty list. A host
  reasonably concludes the model declares no parameters and drives nothing —
  no error, no motion, nothing to debug. That case now logs once via
  `console.error` naming the fix.

  An un-awaited _reload_ is deliberately not reported: those parameters are stale
  rather than absent, and warning there would fire on legitimate concurrent reads.

## 0.1.0

### Minor Changes

- d28c2d1: Expose the 2D affine helpers (`translate`, `scale`, `rotate`, `multiply`, `toMat3`, and the `Affine` type) from the package root. They were previously private to the player; host adapters can now build transforms against the same math the engine uses.
- 11a5b64: Add atlas + UV-rect textures: optional `textures` on the model and `texture` { index, uv } on parts (back-compat, no IKI_FORMAT_VERSION bump); the engine's `load()` is now async, samples atlas sub-rects with `color` as a tint multiplier, and resolves to an `IkiLoadResult` reporting any textures that failed to load (failed parts are skipped; the rest still render).
- c1487f1: Render clip masks via the WebGL2 stencil buffer. A part carrying `clip.masks` is drawn only where its mask parts' opaque coverage marks the stencil, using each mask's per-frame deformed geometry (so clipping stays correct under warp/gaze deformation). Mask parts still render normally in their own order slot. The context now requests a stencil buffer; if one isn't granted, models that use clipping render unclipped with a console error rather than failing silently.
- 7def749: Rotation deformer + pivot + parent hierarchy (#4a): @ikijs/format adds matrix-only IkiDeformer types (deformers field on model, deformer binding on parts) with validated acyclic hierarchy; @ikijs/engine composes deformer world matrices into the per-part transform chain about a pivot. Additive and optional — existing color/texture-quad models stay valid. Warp mesh, keyform, and per-vertex UV deformation deferred to #4b.
- cd1d168: New `IdleMotion` export: a host-agnostic idle-motion driver that animates the standard "life" parameters — auto-blink on `ParamEyeLOpen`/`ParamEyeROpen`, a breath cycle on `ParamBreath`, and a subtle gaze drift on `ParamEyeBallX`/`ParamEyeBallY`. It is pure logic: the host supplies time via `update(nowMs)` and owns the animation loop; randomness is injectable for deterministic tests. Scheduling runs on an internal clamped-delta clock, so a backgrounded tab can't snap a blink shut or teleport the gaze. Models lacking the standard ids are unaffected (unknown ids are ignored). No `@ikijs/format` change.
- d25f9bb: Multi-segment hair-chain secondary motion + gravity. `@ikijs/format` adds an optional `model.physicsChains` (`IkiPhysicsChain[]`): each chain anchors to a matrix deformer and carries `gravity { angle, strength }` plus ordered `segments[]`, where every segment emits a per-segment rotation output param (θ as displacement-from-rest, in degrees) — validated with path-qualified `IkiFormatError` and cross-checked against the flat `physics[]` rigs (shared id/output uniqueness + output-as-input feedback, plus an implicit anchor-deformer feedback check). `@ikijs/engine` adds a new host-agnostic `HairChainMotion` peer driver (sibling of `PhysicsMotion`; `player.ts` untouched): an angular pendulum chain where each segment is a spring toward rest plus a world-down gravity torque, integrated with the same fixed 1/60 s semi-implicit-Euler discipline + finiteness guards, so a strand bends at its joints and hangs toward world-vertical regardless of head turn. The driver self-computes its anchor's world rotation via `resolveDeformerWorlds`, so hosts only call `update(now)`. Additive — no `IKI_FORMAT_VERSION` bump. A chain follows its anchor's matrix transform only (it does not ride a warp's foreshorten — gravity hair hangs in world space).
- 3c8b66a: `IdleMotion` now drives a gentle head sway on `ParamAngleX` / `ParamAngleY`
  (sums of slow sines, ±3.5° / ±1.6°) alongside blink, breath, and gaze — so an
  idle character keeps drifting instead of freezing solid, and hair physics
  reading the head angle stays alive between interactions. Models without those
  parameters ignore the writes.
- 279928d: `ParameterStore.set` (and therefore `IkiPlayer.setParameter`) now ignores non-finite values instead of storing them. `clamp` could not filter `NaN` — `Math.max(min, Math.min(max, NaN))` is `NaN` — so a single bad host frame (lip-sync, gaze, blink) poisoned the parameter and every binding, transform, and `normalized()` read that followed, with no recovery short of `reset()`. A dropped write now holds the last good pose. Note the behavior change for `±Infinity`: it previously clamped to the range and is now dropped alongside `NaN`, so the boundary applies one rule to all non-finite input. The constructor and `reset()` filter a non-finite declared `default` the same way (falling back to `clamp(0, min, max)`), so `reset()` cannot re-install NaN over good writes — `parseIkiModel` already requires a finite default, so that path only reaches a host building a store from unvalidated descriptors.

  The same rule now applies to the other host-facing entry point: `PhysicsMotion.update(nowMs)` and `HairChainMotion.update(nowMs)` ignore a non-finite timestamp. A NaN frame previously made the fixed-step accumulator NaN, and since `NaN >= step` is false forever after, the rig froze silently with no way back.

- 3441699: Add spring-mass-damper secondary motion. `@ikijs/format` gains an optional, additive `IkiPhysics` rig schema on `IkiModel.physics` — a 1D spring (`input`/`output` parameter refs + `mass`/`stiffness`/`damping`) validated with path-qualified `IkiFormatError` (declared input/output ids, `input !== output`, no duplicate output, no output-as-input feedback, `mass > 0`/`stiffness > 0`/`damping >= 0`). `@ikijs/engine` gains a new `PhysicsMotion` host-agnostic driver — the physics peer of `IdleMotion`: it reads an input parameter, signed-normalizes it around its default × `weight`, integrates a lagging spring with semi-implicit Euler on a fixed 1/60s sub-step accumulator (clamped dt + catch-up cap), and writes `outputDefault + position × scale` onto the output parameter so it lags and overshoots (hair/accessory sway). Spring constants are seconds-based. This is an additive `.iki` change with NO `IKI_FORMAT_VERSION` bump (pre-release v1); playground/example changes are not part of this changeset.
- 2eae3fc: Close four gaps in `IkiPlayer`, and stop keeping two copies of the fixed-timestep integrator.
  - **`getParameter(id)`** — the player exposed `setParameter` and the parameter descriptors, but no way to read a live value, so every host had to shadow the store to feed the motion drivers and hand-maintain a clamp that matched `ParameterStore`. Both examples dropped their mirrors (and their local `clamp`) for this accessor.
  - **`load()` reports oversized and failed texture uploads.** An atlas past the device's `MAX_TEXTURE_SIZE`, or an out-of-memory upload, left a non-null but unsamplable texture that was counted as a success and rendered black. Both are now checked and reported through `failedTextures`.
  - **`IkiLoadResult.superseded`** distinguishes "a newer `load()` overtook this one" from "everything loaded". The losing call returned an empty `failedTextures`, which a caller could not tell from a clean load.
  - **`start()` is a no-op after `destroy()`**, instead of scheduling a render loop against a deleted program and buffers.

  Internally, `clamp` (5 copies), `MAX_DT_MS` (3) and the fixed-step accumulator (2) now live in `math.ts` and `frame-clock.ts`. The physics drivers still do not import from each other; behavior is unchanged.

- f9f5dfa: Warp deformer / group warp (#4c): @ikijs/format adds an `IkiDeformer` discriminated union (`IkiMatrixDeformer` | `IkiWarpDeformer`) with `IkiWarpGrid`/`IkiGridKeyform`/`IkiGridWarp`; a part referencing a `kind:"warp"` deformer must carry a `mesh` (path-qualified validation). @ikijs/engine resolves each warp deformer's deformed control grid per frame (parent matrix affine + single-parameter grid keyforms), binds child mesh vertices to the rest grid, and renders them by bilinear-sampling the deformed grid into the dynamic VBO, bypassing the affine deformer chain. Additive — `kind` omitted means `"matrix"`, so existing #4a/#4b/texture-quad models stay valid (no version bump, pre-release). Bezier/bicubic patches, multi-parameter grid blends, nested warp deformers, and matrix-under-warp are deferred.
- e2f4a89: Warp mesh + per-vertex UV + single-parameter keyform interpolation (#4b): @ikijs/format adds optional `IkiMesh`/`IkiKeyform`/`IkiWarp` types and part `mesh`/`warps` fields (`warps` requires `mesh`) with path-qualified validation; @ikijs/engine renders mesh parts via `drawElements` with per-vertex `a_uv` and applies CPU single-parameter keyform delta interpolation into a dynamic VBO each frame. Additive — existing color/texture-quad and #4a deformer models stay valid and continue through the preserved implicit-quad draw behavior / UV formula (the shared shader gains a mesh branch; the quad branch's output is preserved). 2D parameter grid, multi-parameter warp, and SLERP/non-linear interpolation are deferred.
- 008df01: 2D parameter-grid warp (joint AngleX×AngleY) — second driver via parameter-space bilinear blend (warp2d field).

### Patch Changes

- 62ea5ee: Fix semi-transparent parts rendering darker than specified. The renderer now
  uses a consistent premultiplied-alpha pipeline (shader premultiplies rgb by
  alpha, `ONE / ONE_MINUS_SRC_ALPHA` blending, `premultipliedAlpha: true`
  context). Previously, SRC_ALPHA blending into a straight-alpha canvas eroded
  the framebuffer alpha and composited the page background through
  semi-transparent parts.
- b03198b: Keep esbuild metafiles out of the published tarball. The build now emits `dist/metafile-*.json` so the pre-publish check can prove `@ikijs/format` stays external rather than being inlined into each dependent (a second copy would break `instanceof IkiFormatError` across package boundaries), but that is build introspection: it carries no value for a consumer and leaks local paths.
- e028dd3: `IkiPlayer.load` now reports a lost WebGL context and detects failed mesh-buffer uploads.

  A non-numeric `MAX_TEXTURE_SIZE` has exactly one cause — the context is gone — and the code read that signal and discarded it, then drained the single `CONTEXT_LOST_WEBGL` the spec guarantees. For a model of implicit quads (no mesh parts) the load would then complete and adopt, reporting every texture in `failedTextures` as if they had merely failed to decode. It now says so.

  `bufferData` was also unchecked: only the `createBuffer` allocation was tested for null, so an `OUT_OF_MEMORY` upload left a valid-but-empty buffer that draws garbage or nothing. This class documents a mesh-buffer failure as fatal _because_ it has no `failedTextures`-style reporting surface, which only holds if the failure is detected — it now is, and throws with the existing cleanup.

- c5714cf: Ship `LICENSE` inside each package. Every package declared `"license": "MIT"`, but npm only picks up a package-ROOT licence file and does not follow a symlink, so the repo-root `LICENSE` never reached any tarball — the published artifacts named a licence they did not carry. The pre-publish check now gates on it alongside the README.
- Updated dependencies [11a5b64]
- Updated dependencies [de09cbd]
- Updated dependencies [da7ad77]
- Updated dependencies [2eae3fc]
- Updated dependencies [fddc7af]
- Updated dependencies [7def749]
- Updated dependencies [0a910df]
- Updated dependencies [d25f9bb]
- Updated dependencies [3441699]
- Updated dependencies [c5714cf]
- Updated dependencies [279928d]
- Updated dependencies [f9f5dfa]
- Updated dependencies [e2f4a89]
- Updated dependencies [008df01]
  - @ikijs/format@0.1.0
