# @ikijs/engine

> Part of [Iki](https://github.com/zeikar/iki), the open-source Live2D alternative with AI rigging — free and MIT-licensed, with an open `.iki` format and a [Claude Code / Codex plugin](https://github.com/zeikar/iki/tree/main/plugin) that draws and rigs characters.

WebGL2 runtime that plays a [`.iki`](https://github.com/zeikar/iki/tree/main/packages/format) puppet model in the browser.

The engine is **host-agnostic**: it depends only on
[`@ikijs/format`](https://github.com/zeikar/iki/tree/main/packages/format) and knows nothing about any particular app. A host
drives it by setting parameters (from lip-sync, gaze, blink, expressions); the
engine renders the result each frame.

## Install

```bash
npm install @ikijs/engine @ikijs/format
```

## Usage

```ts
import { IkiPlayer } from "@ikijs/engine";
import { loadIkiModel, StandardParameter } from "@ikijs/format";

const player = new IkiPlayer(canvas); // HTMLCanvasElement
const result = await player.load(loadIkiModel(json));
if (result.failedTextures.length > 0) {
  console.warn("some textures failed", result.failedTextures);
}
player.start();

player.setParameter(StandardParameter.MouthOpen, 0.7);
```

`load()` decodes and uploads every texture before swapping the model in, so a
frame is never half-textured. That swap is also why it must be awaited before
`getParameters()`: an un-awaited `load()` leaves the parameter store empty for
the rest of the tick, and the engine reports that case rather than let a host
read `[]` and conclude the model declares no parameters. Parameter writes are
clamped to the declared range; unknown ids and non-finite values are ignored.

A newer `load()` supersedes one still in flight: the older resolves with
`superseded: true` and adopts nothing. `player.cancelLoad()` does the same
without starting a load, for a host whose next request failed before it
reached `load()` (its fetch errored): the installed model stays and keeps
rendering, and with nothing in flight it does nothing.

**Framing.** By default the player fits the model's box and centres it on the
canvas. `player.setView({ x, y, width, height })` frames something else: the
view's centre and size in model units (origin at the model's centre, +y up). A
full body whose raised arms leave the box passes a wider view, e.g.
`{ x: 0, y: 0, width: 2.5 * model.canvas.width, height: model.canvas.height }`; a face
crop passes a smaller one. `player.getContentBounds()` returns the box of what
the current pose draws as an `IkiView` (alpha above about 6 %, clip masks and
occlusion respected, whatever the view and the canvas's size, to about 1/1024
of the pose's geometry box), which a host widens by its own margin and passes
to `setView`. It measures one pose, renders offscreen and reads pixels back, so
measure once at rest, not every frame. How much room a set of poses needs is
the host's call, because a combined pose sets the reach and the host knows its
pose set: measure the poses that matter and take their union, or keep a factor
such as the playground's 2.5 × the width. The view survives `load()`,
and `setView()` with no argument restores the default. Unlike `setParameter`,
which ignores bad values, `setView` throws on a non-finite centre or a
non-positive size.

**Hit testing.** `player.hitTest(x, y)` takes CSS pixels from the canvas's
top-left (a pointer event's `offsetX` / `offsetY`) and returns the id of the
topmost part drawn there, or `undefined` over nothing. A part counts where its
own alpha is above about 6 %, in the current pose and view, clip masks and
occlusion respected. The model carries no hit areas, so the host maps ids to
its own. An auto-rigged model's ids are its roles: `body`; the arm parts
(`arm_L` / `arm_R`, `elbow_*`, `forearm_*`, with the hand on the forearm);
every other role is on the head (`face`, `hair_*`, `eye_*`, `iris_*`,
`brow_*`, `mouth*` and so on; `face` is the face plate, which can include the
ears and the neck under the jaw); a custom part keeps the id its author gave. It
costs about a frame's CPU work plus a readback that is small but synchronous (on
a GPU it waits for the queued GL work, the frame just drawn included, and can
stall the main thread for several milliseconds), so on pointer move call it at
most once per frame.

## API

| Export                                           | What it is                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IkiPlayer`                                      | The renderer: `load` / `cancelLoad` / `start` / `stop` / `renderFrame` / `getContentBounds` / `hitTest` / `setParameter` / `setView` / `getParameter` / `getParameters` / `destroy`                                                                                                                                  |
| `IkiView`                                        | `{ x, y, width, height }`: the framing `setView` takes, centre and size in model units                                                                                                                                                                                                                               |
| `IkiLoadResult`                                  | `{ failedTextures, superseded }` returned by `load()`                                                                                                                                                                                                                                                                |
| `ParameterStore`                                 | The clamped parameter map the player drives                                                                                                                                                                                                                                                                          |
| `IkiMotion`                                      | Idle, clips, expressions, physics and chains, stepped as one; `playExpression` / `stopExpression` / `playMotion` / `activeMotion` / `setLoop` / `activeLoop` / `setGazeTarget` / `clearGazeTarget`                                                                                                                   |
| `IdleMotion`                                     | Procedural idle: blinks with a brow dip, breath, gaze the head follows, head drift, the ambient sway hair physics follows, a slight arm sway and elbow bend                                                                                                                                                          |
| `PhysicsMotion`                                  | Spring-mass-damper secondary motion (`model.physics`)                                                                                                                                                                                                                                                                |
| `HairChainMotion`                                | Multi-segment angular chain with gravity (`model.physicsChains`)                                                                                                                                                                                                                                                     |
| `checkFolds`                                     | A report-only `FoldReport`: per warp grid and mesh part, flip / collapse / ok and its least area ratio and pose                                                                                                                                                                                                      |
| `foldPoses`                                      | The `FoldPose[]` `checkFolds` checks by default: rest, every parameter's extremes, angle corners × eyes/mouth/arms; plus every authored stop pair of a part's two-parameter warps (`warp2d`, `warps2d`) and, when one is keyed on an eye's EyeOpen and EyeSmile together, that eye shut smiling at each angle corner |
| `checkPhysics`                                   | A report-only `PhysicsReport`: per rig and chain segment, ok / frozen / unstable, step and idle amplitude, px moved                                                                                                                                                                                                  |
| `landParts`                                      | Where named parts land at a pose, model space, by the renderer's own path (for a host's geometry readouts)                                                                                                                                                                                                           |
| `occlusionAmount`                                | How far an `occlusion` hides a part at a parameter value (what the player draws)                                                                                                                                                                                                                                     |
| `translate` `rotate` `scale` `multiply` `toMat3` | The 2D affine helpers the engine itself uses                                                                                                                                                                                                                                                                         |

## Motion drivers

`IdleMotion`, `PhysicsMotion`, and `HairChainMotion` are **peer drivers**, not
part of the render loop: each is a pure-logic object you `update(nowMs)` once
per frame, and each writes through a sink you supply. That keeps them testable
and lets a host override or omit any of them. `IkiMotion` steps them as one,
with the model's motion clips and expressions in between.

```ts
import { IkiMotion } from "@ikijs/engine";
import { StandardParameter } from "@ikijs/format";

// The drivers read the live pose and write the next one, both through the
// player — no host-side copy of the parameter state to keep in sync.
const motion = new IkiMotion(
  model,
  (id) => player.getParameter(id),
  (id, value) => player.setParameter(id, value),
);

const tick = (now: number) => {
  motion.update(now); // idle, clips, expressions, then physics and chains
  // Signals the host owns go after update(), so they win.
  player.setParameter(StandardParameter.MouthOpen, mouth);
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
```

Queue this loop before `player.start()`: the browser runs frame callbacks in
the order they were queued, so the player then draws the pose this frame just
set. Queued after it, the draw is one frame behind.

A host with its own frame rate (an app that paces its frames, or draws only
when something changed) never calls `start()`. Its tick calls
`player.renderFrame()` after `motion.update()` and its own writes: it draws one
frame now. The player sizes the canvas's drawing buffer to its CSS size times
`devicePixelRatio`, so size the canvas with CSS. `renderFrame()` before a load
clears the canvas, and after `destroy()` it does nothing. The canvas must be
laid out (a detached or `display: none` canvas gets a 1 × 1 buffer), and a host
that draws only on change calls `renderFrame()` after a resize too, since until
then the old buffer shows stretched.

**Host offsets.** An offset the host layers on a parameter (a lean, a raised
arm, a breath of its own) is added each frame to a base that does not carry
last frame's offset: the parameter's default, or the value `update()` wrote
this frame. `update()` writes the idle's ids and the physics and chain outputs
every frame, but a clip's, loop's or expression's parameters only while
something drives them; once that ends the read returns the host's own last
value again, so on those ids add to the default. Never
`setParameter(id, getParameter(id) + offset)` on a parameter the drivers do not
write: the store keeps what the host set, so the read returns last frame's
result, the offset stacks on itself every frame, and the parameter runs to the
end of its range. `IkiMotion` composes its own clips and expressions the same
way, over a base and never over the store's current value.

To stop, stop calling `update()` — the drivers leave the pose where it was,
and `motion.drivenParameterIds` lists every parameter they wrote for a host
that wants to restore it. The three peer drivers are also exported
individually (`IdleMotion`, `PhysicsMotion`, `HairChainMotion`): the two physics
drivers take the same `read`/`sink` pair, `IdleMotion` the `sink` plus options
(`rng`, a seedable substitute for `Math.random`; `parameters`, the model's
declared parameters, which turn on the brow dip and the arms), and each is stepped with
`update(nowMs)` in that order. Clips and expressions play only inside
`IkiMotion`.

`IdleMotion` writes the blink (`EyeOpen` L/R, some blinks in quick pairs),
`Breath` (a quicker inhale than exhale, then a rest at 0, each cycle its own
length), the gaze (`EyeballX/Y`), the head (`AngleX/Y/Z`) and `AmbientSway`,
plus `BrowLY` / `BrowRY` on a model whose `parameters` declare them: each brow
dips a little below its rest with each blink. A model that declares `ArmL` /
`ArmR` / `ElbowL` / `ElbowR` (`ParamArmL`, `ParamArmR`, `ParamElbowL`,
`ParamElbowR`) gets each written last, in that order, every update (and at rest
on the first): a shoulder sways within 2° of its rest, an elbow bends up to 6°
past it toward the body and never the other way, each on slow noise of its own
that eases in from rest over 8 s, and always inside the range the model
declares (a range with no room leaves it at rest). They are pure functions of
the idle's clock and the head's turn seed, and draw nothing from the rng
themselves. The eyes lead and the head
follows: the gaze holds a point, then jumps to the next or back to the viewer,
and the head, drifting on its own seeded noise, turns and nods after it and
lifts slightly with each breath. To make the character look at something — a
pointer, a face tracker — call `setGazeTarget(x, y)` (on `IkiMotion` or
`IdleMotion`, in `EyeballX/Y` units, clamped to ±1): the eyes go there and the
head follows, as it follows the idle's own picks, until `clearGazeTarget()`.
A host that adds its own head motion to the idle's output stacks it on that
drift and follow; send a pointer through `setGazeTarget` instead.

Both physics drivers integrate on a fixed 1/60 s sub-step with a clamped frame
delta, so a backgrounded tab or a long hitch cannot snap the rig.

A `PhysicsMotion` rig takes one input or several, each `follow` (a held value
holds the output displaced) or `lag` (the output swings while the value moves,
then settles back to rest), and `checkPhysics` steps each input alone.

Both also expose `resets`: per output, in `drivenParameterIds` order, how many
times their finiteness guard repaired it — guard activations, up to two a
frame, not repaired frames; the emitted values are unchanged. Known limit:
`checkPhysics` reads a chain's instability from that guard and from a
sustained pin only, so finite chain divergence that trips neither is deferred
to a later slice (the auto-rig generates no chains) and shows only in the
numbers.

### Expressions and motion clips

The model is the catalog: a host lists what it can play from
`model.expressions` (ids), `model.motions` (group names and clip indices) and
`model.loops` (group names). `IkiMotion` has no getters for them.

- `playExpression(id)` fades the expression in over its `fadeIn`, from the
  current pose: it replaces the active one and blends from that one's current
  output, as a replacing clip does, so the face never dips toward base on the
  way. One is active at a time, and replaying one never stacks it.
- `stopExpression()` fades back to base over the active expression's
  `fadeOut`.
- `playMotion(group, index)` starts a clip one-shot, at once. It replaces a
  running one-shot, and the new clip fades in from the old one's last pose.
  There is no queue.
- `activeMotion()` is the running one-shot, `{ group, index }`, or `null`
  before any and from the `update()` that plays it out. It runs on the clips'
  clamped clock, so a long frame gap does not end it early. Which clip may
  interrupt which is the host's call; the engine only reports.
- `setLoop(group)` makes a loop the active one, and `activeLoop()` names it
  (`"Idle"` to start). `"Idle"` always exists: the model's `loops.Idle`, else
  the procedural idle alone. It returns `false`, and changes nothing, for a
  name `model.loops` does not declare. A switch fades from the pose on screen.

Both `play` methods, and `setLoop`, return `false`, and change nothing, for an
id, group or index the model does not declare.

Fades ease: a weight follows a smoothstep over the fade's seconds, so it
starts and lands without a jolt and still takes exactly that long. A fade the
model leaves out lasts `DEFAULT_FADE_SECONDS` from `@ikijs/format` (on a clip,
at most half its duration, so two left out never overlap and the clip reaches
full weight); `0` cuts. Clip curves are smooth, a monotone cubic that
never overshoots its keys, unless a curve says `"linear"`. Where a curve goes
past its parameter's range it counts as the range's end, so a fade starts
from what is on screen and an expression composes over it. A loop's clips
ignore fades at the seams between them, so they join without a dip; the first
clip's fades time a switch instead (`fadeIn` into the loop, `fadeOut` back to
the procedural idle), and an absent one lasts `DEFAULT_FADE_SECONDS` in full,
not capped at half the clip.

Each `update(now)` runs in a fixed order: `IdleMotion`, then the active loop,
the host gaze and the one-shot over them, then expressions, then physics and
chains. Physics
reads the head the stages before it just wrote. A clip or a loop may key a
physics output (a gust through the hair): its keys go over the
value physics gives that output, fading in from it and back to it, and the
spring runs on underneath, so it takes over again in motion. An output the clip
does not key stays on its spring. An expression that writes a physics output is
overwritten in the same update. The host writes
the signals it owns (lip-sync, brows and arms it drives itself) after
`update()`, and the last write wins: an expression that opens the mouth writes
`MouthOpen` on every update, so lip-sync written before `update()` would be
overwritten, and an arm a host wrote before `update()`, or only once, is
overwritten by the idle's sway. A
gaze goes through `setGazeTarget` instead, so the head follows it on the
axes the active loop leaves to the idle.

A clip or expression composes over a base, never over a parameter's current
value. The base is what an earlier stage wrote in the same update, else the
resting value `clamp(default, min, max)`; under a clip, a physics output's base
is the value physics gives it. So an `add` cannot accumulate across
frames, a `multiply` on `EyeOpen` keeps the blink, and a parameter nothing
else writes rests at its default once the expressions let go of it (a stop, or
a replace by one that doesn't drive it) or a one-shot ends.

One loop is active at a time and replaces only what it animates. It takes
over the head and gaze parameters (`AngleX/Y/Z`, `EyeballX/Y`) its clips key,
and `IdleMotion` keeps running on the others, drift, saccades and all, so a
loop that keys only the head keeps the idle's wandering eyes. The breath lift
and the gaze follow belong to their head axis and go with it. To still a
parameter, a loop keys it at a constant. Blink, breath, the ambient sway and
the brows' blink dip stay procedural under every loop; the format rejects a
loop curve on `EyeOpen`, `Breath` or `AmbientSway`, and a loop curve on a brow
is written over the dip. The arms' idle runs under every loop too; a loop
or one-shot curve on an arm id is written over the idle's value, an expression
composes over it by its blend (`add`, `multiply` or `overwrite`), and each
fades from the idle's value and back to it. `drivenParameterIds` lists every idle id, since which
of them the idle writes changes with the loop.

A switch fades, on its own clock, from the pose on screen to the entering loop
(clip 0), and an id only the leaving loop animated eases back to the idle's
value. The `Idle` loop a model starts on is applied at full weight on the
first update, with no fade.

`setGazeTarget` holds its target on the idle whatever the loop: the head
follows it on each of `AngleX/Y` the loop does not key, and the eyes go there
on each eye axis it does not key. On an eye axis the loop does key, the eyes
spring to the target as the idle eyes would and win over the loop's curve while
it is set; a one-shot or an expression still composes over them. The axes are
independent, so a loop that keys only `EyeballX` leaves `EyeballY` to the idle.
`clearGazeTarget()` springs such an eye back onto the loop's curve and then
stops writing it, and a target cleared is not chased by a loop entered later.

## Rendering notes

- The whole pipeline is **premultiplied alpha** — textures are uploaded
  premultiplied (so LINEAR filtering never blends a transparent texel's rgb
  into an edge), the shader keeps them so, and the canvas is created with
  `premultipliedAlpha: true`.
- Nothing clips at the model's box: the canvas's edge is the only clip besides
  masks, so a part outside the box shows if the view leaves room for it.
- Clipping masks use the stencil buffer. If the context grants no stencil, the
  affected parts render unclipped and `load()` logs it.
- Occlusion (`IkiPart.occlusion`) uses the stencil buffer the same way: the
  occluders' coverage is cut at their half-opaque contour, and the part is drawn
  outside it at full strength and inside it at `1 − amount`. Without a stencil
  buffer the part draws unhidden and `load()` logs it.
- A lost WebGL context (the GPU ran out of memory, a phone put the page in the
  background) needs nothing of the host. The canvas is blank until the browser
  restores the context; the player then uploads the model again from its `data:`
  URIs and draws it with the parameters as they are, `start()` running or not. A
  `load()` that ends meanwhile resolves, and its model is the one drawn;
  `getContentBounds()` and `hitTest()` return `undefined` until then. A host that
  makes a new player on its own after a loss calls `destroy()` on the old one,
  which would otherwise draw on the same canvas again.
- Textures are decoded from `data:` URIs only; external URLs are skipped with a
  warning (a resolver is not part of v1).
- Atlas authors should pad / extrude sub-rect borders to avoid LINEAR-filter
  bleeding.

## License

MIT © Zeikar
