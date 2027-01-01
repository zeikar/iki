# @ikijs/format

> Part of [Iki](https://github.com/zeikar/iki), the open-source Live2D alternative with AI rigging — free and MIT-licensed, with an open `.iki` format and a [Claude Code / Codex plugin](https://github.com/zeikar/iki/tree/main/plugin) that draws and rigs characters.

The `.iki` model format — schema, TypeScript types, loader, and validator.

This package is the single source of truth for the `.iki` contract. The runtime
([`@ikijs/engine`](https://github.com/zeikar/iki/tree/main/packages/engine)) and the editing core
([`@ikijs/editor`](https://github.com/zeikar/iki/tree/main/packages/editor)) read these types; they never redefine
them. It has **no runtime dependencies**.

## Install

```bash
npm install @ikijs/format
```

## Usage

```ts
import { loadIkiModel, IkiFormatError } from "@ikijs/format";

try {
  const model = loadIkiModel(await file.text()); // JSON string -> IkiModel
} catch (e) {
  if (e instanceof IkiFormatError) console.error(e.message);
}
```

`parseIkiModel(value)` does the same for an already-parsed object. Both are
fail-fast and throw one path-qualified message at a time, e.g.
`parts[3].mesh.indices[12] 40 is out of range`.

## API

| Export                              | What it is                                                        |
| ----------------------------------- | ----------------------------------------------------------------- |
| `parseIkiModel(value: unknown)`     | Validate a plain object, returning a typed `IkiModel` or throwing |
| `loadIkiModel(json: string)`        | `JSON.parse` + `parseIkiModel`                                    |
| `parseIkiGenerator(value, path?)`   | Validate a model's `generator` on its own                         |
| `parseIkiMeta(value, path?)`        | Validate a model's `meta` on its own                              |
| `IkiFormatError`                    | The only error either loader throws                               |
| `IKI_FORMAT_VERSION`                | The format version this package implements (`1`)                  |
| `StandardParameter`                 | Recommended parameter ids so any host can drive any model         |
| `IkiModel`, `IkiPart`, `IkiWarp`, … | The full type surface                                             |

## The model

A model is a flat list of parts composited back-to-front, plus parameters wired
to those parts through linear bindings:

```ts
import { StandardParameter, type IkiModel } from "@ikijs/format";

const model: IkiModel = {
  version: 1,
  name: "Hello",
  canvas: { width: 1000, height: 1000 },
  parameters: [{ id: StandardParameter.MouthOpen, min: 0, max: 1, default: 0 }],
  parts: [
    {
      id: "mouth",
      color: [0.8, 0.3, 0.3, 1],
      width: 120,
      height: 40,
      transform: { x: 0, y: -120 },
      order: 1,
      bindings: [
        {
          parameter: StandardParameter.MouthOpen,
          channel: "scaleY",
          from: 0.2,
          to: 1,
        },
      ],
    },
  ],
};
```

Beyond flat parts the schema also carries triangle meshes with per-vertex UV,
per-vertex and per-control-point warp keyforms (1D and 2D parameter grids; a
part's mesh takes 1D keyforms and one two-parameter keyform grid, summed),
matrix and warp deformer hierarchies, clipping masks, occlusion (a part hidden
where other parts cover it, by an amount keyed on a parameter), spring/chain
physics rigs, and named expressions and motion clips for a host to play. A
model may also say what generated it: `generator` is
`{ tool, rigger?, plugin?, models? }`, each a short label such as
`@ikijs/mcp@0.39.0`, and `models` (`{ picture?, layers?, agent? }`) the AI models
that drew the picture, split it into layers and did the rigging. And its owner may
say more in `meta`, `{ author?, license?, source?, created? }`: `source` an http(s)
address, `created` a day as `YYYY-MM-DD`. Both are kept through a load and a save
and read by nothing that draws; any other key is dropped, and a version before
0.19.0 drops `models` and `meta`. See [`src/types.ts`](https://github.com/zeikar/iki/tree/main/packages/format/src/types.ts) and [`src/animations.ts`](https://github.com/zeikar/iki/tree/main/packages/format/src/animations.ts) — every field is documented there.

### Expressions and motions

`expressions` are named parameter poses; `motions` are keyframed clips grouped
by name (`Record<string, IkiMotionClip[]>`). Both require a non-blank
`description`, the text a host (or an LLM) picks by. An expression parameter
blends with `add` (the default), `multiply` or `overwrite`. Times are in
seconds. A clip curve's `[t, value]` keys are strictly increasing and inside
`[0, duration]`, and its `interpolation` is `smooth` (the default: a monotone
cubic that never overshoots its keys and eases out of the first and into the
last) or `linear`. A one-shot clip's `fadeIn` and `fadeOut` are each no longer than the
clip; a loop's are bounded only by `>= 0`. A fade left out, on an expression or a clip, lasts `DEFAULT_FADE_SECONDS`
(on a clip, at most half its duration, so two left out never overlap); `0` is
instant. An expression's `fadeIn` also times a replace, from the replaced
expression's current output; its `fadeOut` applies only when it is stopped,
back to the base. `loops` is a third map
of the same clip shape; one loop is active at a time and `Idle`
(`DEFAULT_LOOP`) is the one a model starts on. A loop takes over the head and
gaze parameters it animates (`AngleX/Y/Z`, `EyeballX/Y`) and the procedural
idle keeps the others, so a loop keys one at a constant to still it. Every
clip of a loop animates the same parameters, so a multi-clip `Idle` whose
clips keyed different ones is refused even under `loops`; the fix is a
one-key constant curve in the clips that lacked the parameter. No loop may
animate `EyeOpen` L/R, `Breath` or `AmbientSway`, which stay procedural. A
loop's first clip's fades time a switch, without the half-clip cap. Every
`motions` group plays once and may animate those parameters; `motions` may not
name `Idle`: it goes under `loops`. For a seamless loop, start and end a smooth curve at a
turning point (where the motion naturally slows), or mark it `linear`.

### Writing a warp deformer by hand

A warp deformer (`kind: "warp"`) bends the parts that name it as their
`deformer` through a grid of control points. When writing one by hand:

- **Row 0 is the top.** `grid.points` is a flat `[x0,y0, x1,y1, …]` list of
  `(cols+1)*(rows+1)` points (`cols` and `rows` count cells), row by row, in
  model space (origin at the canvas centre, +y up). Row 0 has the largest y
  and column 0 the smallest x, on a regular axis-aligned lattice; a grid
  written bottom row first is rejected. One cell over a 200 × 200 square:
  `{ "cols": 1, "rows": 1, "points": [-100, 100, 100, 100, -100, -100, 100, -100] }`.
- **A keyform's `value` is in the parameter's own range, not normalized.** The
  live value is clamped to the first and last keyform and interpolated linearly
  between neighbours. On a parameter declared `-8..8`, keyforms at `-1` and `1`
  pass validation, and the warp then reaches its full bend at ±1 and holds it
  out to ±8.
- **`offsets` are deltas, not positions.** Each keyform's `offsets` has the
  length and order of `grid.points` and is added to the rest grid, so all zeros
  is the rest pose.
- **A coarse grid bends in straight segments.** A cell is sampled bilinearly
  from its four corners, so a line along the grid's rows or columns stays
  straight inside a cell and turns only where it crosses a cell edge. A part
  under a warp must carry a `mesh`, and it moves only at that mesh's vertices,
  so the mesh needs to be fine enough too. In one report a skirt 749 px wide
  looked angular on a 4×4 grid and smooth on 10×10; that is one case, not a
  rule.
- **A warp cannot hang directly from a warp.** A warp's `parent` is a matrix
  deformer or absent. A matrix deformer may hang from a warp, with its `pivot`
  inside the warp's rest grid, and a warp may hang from that one.
- **The order of `deformers` does not matter.** A child may be listed before
  its parent; the hierarchy is resolved by id.

### Side convention

`Left`/`Right` in `StandardParameter` name the **character's** own side, not the
viewer's (matching Live2D). Model space is +x-right as seen by the viewer, so
the character's left eye is the part at **positive x**.

## Stability

`IKI_FORMAT_VERSION` identifies the `.iki` contract, and from 1.0 on, any
breaking schema change bumps it. Until then the v1 schema is still settling: a
0.x release may tighten validation and reject a model an earlier one accepted —
canvas extents must now be `> 0`, for instance. Such changes are called out in
the changelog. The TypeScript surface can likewise shift between 0.x minors.

A reader drops a field it does not know without an error. That is right for a
field nothing draws from. Where a model would be drawn wrong without a newer
field, its `requires` names the feature, and a reader that does not know the name
refuses the model with an `IkiFormatError`:

```json
{ "version": 1, "requires": ["some-new-feature"], "name": "…" }
```

No feature has a name yet, so a model that fills `requires` is refused by this
version: the list is for fields to come. Releases before 0.20.0 ignore it. So a
release from before `IkiPart.warp2d`, or before `IkiPart.warps2d` (a part's
further two-parameter warps, summed with it; `partWarps2d(part)` lists them all),
still drops that key and draws the part without that bend.

## License

MIT © Zeikar
