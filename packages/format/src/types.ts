/**
 * The `.iki` model format, version 1.
 *
 * A model is a flat list of drawable {@link IkiPart}s composited back-to-front,
 * plus a list of {@link IkiParameter}s (the controllable knobs) wired to those
 * parts through linear {@link IkiBinding}s. Parts may optionally carry a
 * triangle {@link IkiMesh} with per-vertex UV and per-parameter warp keyforms
 * ({@link IkiWarp}/{@link IkiKeyform}) — both are part of the v1 contract.
 * Two-parameter (joint X+Y) warps via {@link IkiGrid2DWarp} (`warp2d`) are supported, on a deformer's control points
 * or a part's mesh vertices. A deformer carries 1D grid warps (`warps`, several allowed, one per parameter, summed)
 * or a 2D warp (`warp2d`), not both; a part sums its `warps`, its `warp2d` and its `warps2d`. Further
 * advanced warp types remain deferred. Group warp deformers ({@link IkiWarpDeformer}) are part of the v1 contract.
 * A model may also declare named {@link IkiExpression}s and grouped {@link IkiMotionClip}s for a host to play (see animations.ts).
 */
export const IKI_FORMAT_VERSION = 1;

import type { IkiExpression, IkiMotionClip } from "./animations";

/**
 * A sub-rectangle of a texture atlas in normalized UV space (0..1).
 * `x`/`y` is the top-left corner; `width`/`height` extend right/down.
 */
export interface IkiUvRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A triangle mesh in part LOCAL space.
 *
 * `vertices` and `uvs` are parallel flat arrays: vertex `i` is at
 * `vertices[2i], vertices[2i+1]` and samples the atlas at `uvs[2i], uvs[2i+1]`.
 */
export interface IkiMesh {
  /** Flat `[x0,y0, x1,y1, ...]` in part LOCAL ±0.5 unit space; the same frame
   *  the engine already uses so width/height scaling applies downstream. */
  vertices: number[];
  /** Flat `[u0,v0, u1,v1, ...]`, 0..1 top-left, same atlas-space normalization
   *  as {@link IkiUvRect}; used directly with no flip. */
  uvs: number[];
  /** Triangle list of indices into `vertices`; length must be a multiple of 3. */
  indices: number[];
}

/**
 * A single authored pose within a {@link IkiWarp}.
 */
export interface IkiKeyform {
  /** The parameter's own-range value this pose is authored at — NOT normalized. */
  value: number;
  /** Flat per-vertex delta `[dx0,dy0, dx1,dy1, ...]`, same length and order as
   *  `mesh.vertices`; ADDED to the rest mesh to produce the deformed positions. */
  offsets: number[];
}

/**
 * Per-vertex warp driven by one parameter.
 *
 * At runtime the live parameter value is clamped to `[keyforms[0].value,
 * keyforms[last].value]` and then linearly interpolated between the bracketing
 * pair of keyforms.
 */
export interface IkiWarp {
  /** Id of the parameter that drives this warp. */
  parameter: string;
  /** Non-empty list of keyforms sorted ascending by `value`. */
  keyforms: IkiKeyform[];
}

/**
 * A texture entry in the model's atlas table.
 * v1 validates and accepts `data:image/` URIs only; `source` is a plain string
 * so loosening validation to allow external paths later is a non-breaking addition.
 */
export interface IkiTexture {
  source: string;
}

/** A controllable knob on the model (e.g. mouth open, head angle). */
export interface IkiParameter {
  /** Stable id used by bindings and runtime control. */
  id: string;
  /** Human-readable label for editors. */
  name?: string;
  min: number;
  max: number;
  /** Resting value the runtime starts from. */
  default: number;
}

/** Which channel of a part's transform a binding drives. */
export type IkiTransformChannel =
  | "translateX"
  | "translateY"
  | "rotate"
  | "scaleX"
  | "scaleY"
  | "opacity";

/**
 * Linear mapping from one parameter's range onto a transform channel.
 *
 * The parameter's current value is normalized to 0..1 across its [min, max],
 * then mapped to `[from, to]`. For translate/rotate/scale channels the result
 * is summed onto the part's base transform; for `opacity` it is multiplied.
 */
export interface IkiBinding {
  /** Id of the parameter this binding listens to. */
  parameter: string;
  channel: IkiTransformChannel;
  from: number;
  to: number;
}

/** A part's base transform in model space, before bindings apply. */
export interface IkiTransform {
  /** Center position, model-space units, origin at canvas center, +y up. */
  x: number;
  y: number;
  /** Degrees, counter-clockwise positive. */
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  /** 0..1, default 1. */
  opacity?: number;
}

/** One stop of an {@link IkiOcclusion}: the amount at a parameter value. */
export interface IkiOcclusionStop {
  value: number;
  /** 0..1: 0 leaves the part alone, 1 hides it wherever it is covered; in between, the part is drawn at 1 − amount inside the coverage. */
  amount: number;
}

/** How far a part is hidden behind other parts, keyed on one parameter. */
export interface IkiOcclusion {
  /** Ids of the parts whose coverage hides this one. */
  by: string[];
  /** Id of the parameter that keys the amount. */
  parameter: string;
  /** Non-empty, strictly ascending by `value`, each inside the parameter's range. */
  stops: IkiOcclusionStop[];
}

/** A drawable piece of the character. */
export interface IkiPart {
  id: string;
  /** RGBA solid fill, each channel 0..1. Acts as a tint multiplier when `texture` is present ([1,1,1,1] = original). */
  color: [number, number, number, number];
  /** Width in model-space units. */
  width: number;
  /** Height in model-space units. */
  height: number;
  transform: IkiTransform;
  /** Paint order; lower draws first (further back). */
  order: number;
  bindings?: IkiBinding[];
  /**
   * Texture reference. `index` selects the atlas texture for BOTH quad and mesh
   * parts. `uv` drives only IMPLICIT-QUAD parts; a MESH part instead carries
   * per-vertex UV in `mesh.uvs` and ignores `texture.uv` (the engine ignores
   * `u_uvOffset`/`u_uvScale` on the mesh path).
   */
  texture?: { index: number; uv: IkiUvRect };
  /** Id of the deformer this part hangs from. */
  deformer?: string;
  /** Render as this mesh instead of the implicit unit quad. */
  mesh?: IkiMesh;
  /** Per-vertex warp keyforms applied to `mesh` each frame, every entry's interpolated offsets summed; requires `mesh`. */
  warps?: IkiWarp[];
  /**
   * Per-vertex offsets keyed on TWO parameters; each keyform's `offsets` has the
   * same length and order as `mesh.vertices`. Summed with `warps` (a part may
   * declare both, even on the same parameter); requires `mesh`.
   */
  warp2d?: IkiGrid2DWarp;
  /**
   * More two-parameter keyforms, on any pairs, all summed with `warps` and
   * `warp2d`: a lid that bends with its smile and slants with its
   * form carries both. Requires `mesh`. Read a part's through `partWarps2d`.
   */
  warps2d?: IkiGrid2DWarp[];
  /**
   * Clipping mask. This part renders only inside the (union of the) alpha
   * coverage of the referenced mask parts — e.g. an iris clipped to the eye
   * sclera so it never spills past the eye at extreme gaze. Each id must
   * reference another part that carries a `mesh` and is not itself clipped
   * (masks are flat — no nesting). Mask parts still render normally in their
   * own `order` slot. To hide a part where others cover it instead, see
   * `occlusion`.
   */
  clip?: { masks: string[] };
  /**
   * Hides this part where the `by` parts cover it, by an amount keyed on a
   * parameter. The amount is linear between the stops and held before the
   * first and after the last (one stop is a constant); 1 hides the part
   * wherever the union of the occluders' coverage lies over it, 0 leaves it
   * alone. An occluder may be drawn before or after this part: its coverage is
   * its own drawn shape (alpha at least 0.5 at that pose), whatever is drawn
   * over it. Each `by` id must reference another part that carries a `mesh`
   * and is neither clipped nor itself occluded; a part is not both clipped and
   * occluded, and a clip mask is never occluded. The parameter may not be a physics output.
   */
  occlusion?: IkiOcclusion;
}

/** Matrix-only subset of {@link IkiTransformChannel} — opacity is not representable as a matrix. */
export type IkiMatrixChannel = Exclude<IkiTransformChannel, "opacity">;

/** Base transform for a deformer (no opacity — a matrix cannot represent opacity). */
export type IkiDeformerTransform = Omit<IkiTransform, "opacity">;

/** A binding on a deformer; drives only matrix channels (no opacity). */
export interface IkiDeformerBinding {
  parameter: string;
  channel: IkiMatrixChannel;
  from: number;
  to: number;
}

/** A deformer node in the rig hierarchy; matrix-only (no opacity). */
export interface IkiMatrixDeformer {
  kind?: "matrix";
  id: string;
  /**
   * Id of the parent deformer — a matrix OR a warp deformer; omit for a root
   * deformer. Under a warp the child rides it RIGIDLY: its `pivot` is mapped
   * through the warp's deformed grid and it gains the warp's local rotation
   * there, but no scale or shear. Its `pivot` MUST then lie inside the warp's
   * rest grid (validator-enforced).
   */
  parent?: string;
  /** Pivot point in model space (origin = canvas center, +y up). */
  pivot: { x: number; y: number };
  transform?: IkiDeformerTransform;
  bindings?: IkiDeformerBinding[];
}

/**
 * A 2D control-point grid in MODEL space (origin = canvas center, +y up),
 * row-major. `cols`/`rows` are CELL counts (same convention as
 * `generateGridMesh`); there are `(cols+1)*(rows+1)` control points.
 *
 * The REST grid MUST be a regular axis-aligned lattice with this EXACT ordering
 * (the validator enforces it; binding + sampling assume it):
 *   - column 0 has the smallest x; x strictly INCREASES with column index;
 *   - row 0 has the largest y (TOP, since +y is up); y strictly DECREASES with
 *     row index;
 *   - every cell has nonzero width and height.
 * Keyforms (`IkiGridWarp`) may then deform this regular rest grid arbitrarily.
 */
export interface IkiWarpGrid {
  cols: number;
  rows: number;
  /** Flat `[x0,y0, x1,y1, ...]` of (cols+1)*(rows+1) points, MODEL space. */
  points: number[];
}

/** A single authored pose of a warp grid within an {@link IkiGridWarp}. */
export interface IkiGridKeyform {
  /** The driving parameter's own-range value (NOT normalized). */
  value: number;
  /** Flat per-control-point delta, same length as `grid.points`; ADDED to the rest grid. */
  offsets: number[];
}

/**
 * A single authored pose within an {@link IkiGrid2DWarp} at one (valuesX[i], valuesY[j]) cell.
 * No per-entry `value` — the (i,j) lattice index plus valuesX/valuesY carry the parameter values.
 */
export interface IkiGrid2DKeyform {
  /**
   * Flat delta, ADDED to the rest position: same length as `grid.points` on a
   * deformer, as `mesh.vertices` on a part.
   */
  offsets: number[];
}

/**
 * Per-point warp driven by TWO parameters (a 2D parameter grid): a deformer's
 * control points, or a part's mesh vertices.
 *
 * Layout (row-major):
 * - `keyforms2d.length === valuesX.length * valuesY.length`
 * - Cell index: `k(i, j) = j * valuesX.length + i`
 *   where `i` indexes `valuesX` (X-axis parameter) and `j` indexes `valuesY` (Y-axis parameter).
 * - `valuesX` and `valuesY` are each strictly ascending, length ≥ 2; asymmetric N×M grids
 *   (N,M ≥ 2) are allowed.
 * - `parameter !== parameterY` (validator-enforced).
 *
 * These are documented invariants enforced by the validator; the type itself is structural.
 */
export interface IkiGrid2DWarp {
  /** Id of the driving parameter along the X axis. */
  parameter: string;
  /** Id of the driving parameter along the Y axis. */
  parameterY: string;
  /** Strictly ascending parameter values along the X axis (length ≥ 2). */
  valuesX: number[];
  /** Strictly ascending parameter values along the Y axis (length ≥ 2). */
  valuesY: number[];
  /**
   * Row-major grid of keyforms; `length === valuesX.length * valuesY.length`.
   * Cell (i, j) is at index `j * valuesX.length + i`.
   */
  keyforms2d: IkiGrid2DKeyform[];
}

/**
 * Per-control-point grid warp driven by one parameter. Same clamp+lerp runtime
 * semantics as {@link IkiWarp}, but targets grid control points, not mesh vertices.
 */
export interface IkiGridWarp {
  parameter: string;
  /** Non-empty list of keyforms sorted ascending by `value`. */
  keyforms: IkiGridKeyform[];
}

/**
 * A warp deformer: bends its child parts through `grid`. Children reference it
 * via `part.deformer` and MUST carry a `mesh`. Its parent (if any) must be a
 * matrix deformer (validator-enforced) — e.g. a neck-rotation `headDeformer`:
 * the rigid turn stays on the parent, curvature lives in the grid keyforms.
 * Matrix deformers may hang from it (see {@link IkiMatrixDeformer.parent}).
 *
 * A deformer carries EITHER `warps` (one or more 1D grid warps, each on its own
 * parameter, their interpolated offsets summed on the rest grid) XOR `warp2d`,
 * never both (validator-enforced).
 */
export interface IkiWarpDeformer {
  kind: "warp";
  id: string;
  /** Id of the parent deformer; omit for a root deformer. */
  parent?: string;
  grid: IkiWarpGrid;
  /**
   * Grid keyforms applied each frame; optional (rest grid if absent). Each entry
   * is clamped + lerped on its own parameter and added to the rest grid; a
   * repeated `parameter` is rejected (validator-enforced).
   */
  warps?: IkiGridWarp[];
  /**
   * Two-parameter (2D) grid warp; mutually exclusive with `warps` (validator-enforced).
   * Absent means rest grid (same as omitting `warps`).
   */
  warp2d?: IkiGrid2DWarp;
}

/** A deformer node: a rigid matrix deformer or a group warp deformer. */
export type IkiDeformer = IkiMatrixDeformer | IkiWarpDeformer;

/**
 * One driver of a physics rig ({@link IkiPhysics}): its parameter's current
 * value, signed-normalized around its engine-effective default, × `weight` is
 * its share of the spring's target.
 *
 * `mode` decides what that share does to the output. `"follow"` (also when
 * absent): the output carries the spring's position, so a held value holds the
 * output displaced. `"lag"`: the output carries `scale·(x − target)` for this
 * share, so it swings while the value moves and a held value returns it to rest.
 */
export interface IkiPhysicsInput {
  parameter: string;
  weight: number;
  mode?: "follow" | "lag";
}

/**
 * A 1D spring-mass-damper secondary-motion rig.
 *
 * Each input's parameter value is signed-normalized around its engine-effective
 * default (`nᵢ`); the spring's position `x` chases the target `T = Σ wᵢ·nᵢ` over
 * every input, and the output is
 * `out = outDefault + scale·(x − Σ_lag wᵢ·nᵢ)`, `outDefault` being
 * `output.parameter`'s engine-effective default — so the output param lags and
 * overshoots the inputs (hair/accessory sway), a follow input's share staying in
 * it and a lag input's settling out (see {@link IkiPhysicsInput}).
 * "Engine-effective default" means the declared `default` clamped into
 * `[min, max]`, matching how the runtime parameter store rests an out-of-range
 * default; host adapters must clamp likewise. Spring constants are
 * SECONDS-based. This is secondary motion only: it must not write a host-driven
 * input param (no input's `parameter` may equal `output.parameter`).
 *
 * A rig carries EITHER `input` XOR `inputs`, exactly one (validator-enforced);
 * read them through `physicsInputs`.
 */
export interface IkiPhysics {
  id: string;
  /** The rig's one driver; absent when `inputs` is present. */
  input?: IkiPhysicsInput;
  /**
   * Several drivers summed into one target, one per parameter (non-empty);
   * absent when `input` is present.
   */
  inputs?: IkiPhysicsInput[];
  /** Driven parameter; see the rig doc for what is added onto its default. */
  output: { parameter: string; scale: number };
  /** Spring mass (> 0). */
  mass: number;
  /** Spring stiffness (> 0). */
  stiffness: number;
  /** Damping coefficient (>= 0). */
  damping: number;
}

/**
 * One segment in a multi-segment angular-pendulum chain rig ({@link IkiPhysicsChain}).
 *
 * ANGLE CONVENTION: θ is the segment's DISPLACEMENT from its authored rest
 * orientation. The spring restores θ → 0 (NOT toward `restAngle`). The OUTPUT
 * PARAM receives θ in DEGREES so a `rotate` binding at rest reads 0. `restAngle`
 * (in degrees) enters ONLY the world-angle sum used for gravity:
 *   Φ_i = anchorWorldAngle + Σ_{j≤i}(restAngle_j + θ_j)
 * Absence of `restAngle` is preserved — the driver defaults it to 0 at runtime.
 */
export interface IkiPhysicsChainSegment {
  /** Driven parameter; receives θ (displacement from rest) in DEGREES. */
  output: { parameter: string; scale: number };
  /**
   * Authored local rest angle of this segment in DEGREES. Optional — absence
   * means the driver uses 0. Appears only in the world-angle sum for gravity,
   * NOT in the spring term.
   */
  restAngle?: number;
  /** Segment mass (> 0). */
  mass: number;
  /** Spring stiffness (>= 0; 0 = pure gravity-hang, no spring). */
  stiffness: number;
  /** Damping coefficient (>= 0). */
  damping: number;
}

/**
 * A multi-segment angular-pendulum chain secondary-motion rig.
 *
 * The chain follows the anchor deformer's MATRIX transform only — it does not
 * ride a warp deformer's foreshorten, so the strand hangs in world space.
 * Segments are ordered root → tip; each emits its angular displacement θ (in
 * degrees) on its output parameter.
 */
export interface IkiPhysicsChain {
  id: string;
  /**
   * Id of the matrix deformer that acts as the attachment point (root pivot).
   * Must reference a declared matrix deformer (not a warp deformer).
   */
  anchorDeformer: string;
  /**
   * World gravity direction and strength.
   * `angle` = the downward direction in degrees (e.g. -90 = straight down in
   * +y-up space); `strength` >= 0.
   */
  gravity: { angle: number; strength: number };
  /** Non-empty ordered list of chain segments (root → tip). */
  segments: IkiPhysicsChainSegment[];
}

/**
 * What generated a model: a record for people and tools, which nothing reads
 * to draw or to validate the rest. It is written once, when the model is
 * generated, and a later edit or save keeps it as it is. Each field is a
 * label of at most {@link IKI_GENERATOR_LABEL_MAX} characters, not blank and
 * with no control character, written `name@version` where there is a version.
 */
export interface IkiGenerator {
  /** The tool that generated the model, e.g. `@ikijs/mcp@0.39.0`. */
  tool: string;
  /** The auto-rigger that built the rig, e.g. `@ikijs/editor@0.36.0`. */
  rigger?: string;
  /** The plugin that drove the tool, when it said so, e.g. `iki@0.59.4`. */
  plugin?: string;
  /** The AI models that took part, as whoever called the tool named them: the
   *  tool cannot check them, as it can its own versions. */
  models?: IkiGeneratorModels;
}

/** The AI models behind a model, each a label as {@link IkiGenerator}'s are. */
export interface IkiGeneratorModels {
  /** What drew the character's picture. */
  picture?: string;
  /** What split the picture into layers, e.g. `gemini-nano-banana-3`. */
  layers?: string;
  /** The agent that did the rigging, e.g. `claude-opus-5-6`. */
  agent?: string;
}

/** The longest label an {@link IkiGenerator} or {@link IkiMeta} field may
 *  hold. */
export const IKI_GENERATOR_LABEL_MAX = 128;

/**
 * What a model's owner says about it, for the people it is passed on to:
 * nothing reads it to draw, and no tool fills it in by itself, since it is
 * published with the file. `author` and `license` are labels as
 * {@link IkiGenerator}'s are.
 */
export interface IkiMeta {
  /** Who made the character, as they want to be named. */
  author?: string;
  /** The terms it is shared under, e.g. `CC-BY-4.0`. */
  license?: string;
  /** Where it comes from: an `http` or `https` address, at most 2048
   *  characters, with no user name or password in it. */
  source?: string;
  /** The day it was made, `YYYY-MM-DD`. */
  created?: string;
}

/** A complete `.iki` puppet model. */
export interface IkiModel {
  /** Format version; see {@link IKI_FORMAT_VERSION}. */
  version: number;
  /**
   * The format features without which this model would be drawn wrong, by name.
   * A reader refuses a model that names one it does not know, where it would
   * drop an unknown field without a word. No feature has a name yet: every
   * reader that knows this list knows all the fields there were before it. A
   * reader from before 0.20.0 ignores the list.
   */
  requires?: string[];
  name: string;
  /** What generated the model; absent on one written by hand or by a host
   *  that does not say. A model keeps it through a load and a save. */
  generator?: IkiGenerator;
  /** What its owner says about it; kept like `generator`. */
  meta?: IkiMeta;
  /** Logical model-space canvas the parts are laid out in. */
  canvas: { width: number; height: number };
  parameters: IkiParameter[];
  /** Atlas table; parts reference entries by index. */
  textures?: IkiTexture[];
  parts: IkiPart[];
  deformers?: IkiDeformer[];
  /** Optional spring-mass-damper secondary-motion rigs. */
  physics?: IkiPhysics[];
  /** Optional multi-segment angular-chain secondary-motion rigs. */
  physicsChains?: IkiPhysicsChain[];
  /** Optional named parameter poses a host plays by id. */
  expressions?: IkiExpression[];
  /**
   * Optional motion clips keyed by non-empty group name, each a non-empty list.
   * Every group plays one-shot; a group named `DEFAULT_LOOP` is refused (it
   * belongs in `loops`).
   */
  motions?: Record<string, IkiMotionClip[]>;
  /**
   * Optional looping clip groups keyed by non-empty group name, each a
   * non-empty list; one is active at a time. The active loop takes from the
   * procedural idle the head and gaze parameters it animates
   * (`AngleX/Y/Z`, `EyeballX/Y`) and leaves it the others. Every clip of a
   * loop animates the same parameters, because the loop, not the clip
   * playing, decides what it takes from the idle; a clip that would leave one
   * alone keys it at a constant. A loop may not animate blink, breath or the
   * ambient sway.
   */
  loops?: Record<string, IkiMotionClip[]>;
}
