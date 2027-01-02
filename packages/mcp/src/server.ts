import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type {
  ClosedMouthReport,
  EyeSetReport,
  PatchReport,
  RigBakes,
  RigPatch,
} from "@ikijs/editor";
import { IkiFormatError, type IkiGenerator } from "@ikijs/format";
import {
  validateIki,
  describeIki,
  describeIkiAt,
  listStandardParameters,
  describeRigPlan,
  formatRigPlanReport,
  autoRigFromLayers,
  type AutoRigCustomPartInput,
  type AutoRigInput,
  type AutoRigResult,
  type CustomPartReport,
  type BakeCheck,
} from "./tools";
import type { MouthInkReport } from "./mouth-ink";
import { composeLayersFromParts } from "./compose";
import { toolGenerator } from "./generator";
import { formatFoldReport } from "./fold-report";
import { formatCustomGate } from "./custom-gate";
import { formatHairSideReport } from "./hair-side-report";
import { formatPhysicsReport } from "./physics-report";
import { formatNodReport, formatSweepReport } from "./sweep-report";
import { SWEEP_PRESETS } from "./sweep";
import { measureLayers, formatMeasureReport } from "./measure";
import { measureTurnReference, formatTurnReport } from "./measure-turn";
import { renderPoses } from "./render-poses";
import { renderRigPlanLadder } from "./rig-plan-ladder";
import { probeRig, type ProbeInput } from "./probe";
import { viewIllustrationGrid } from "./illustration-grid";
import { formatLiftReport, liftEyeSet } from "./eye-set-lift";
import { cutLayersFromIllustration, formatCutReport } from "./illustration-cut";
import {
  COARSE_FACTOR,
  COARSE_SCALES,
  COARSE_SHIFT,
  FINE_SCALE_STEP,
  FINE_SHIFT,
  formatMergeReport,
  MAX_MISMATCH_SHARE,
  MIN_PAINT_CORRELATION,
  MIN_PAINT_SHARE,
  mergeGeneratedLayer,
  SEARCH_SCALES,
  SEARCH_SHIFT,
} from "./merge-generated";
import { MAX_COLOUR_RADIUS, MAX_LANDMARK_BODY_ONLY } from "./limits";

/** Injected by tsup (and vitest) from this package's package.json version. */
declare const __MCP_VERSION__: string;

/** One `PATCH` line per op `auto_rig_from_layers` replayed. */
function formatPatchReports(reports: PatchReport[]): string[] {
  return reports.map((r) => {
    const at = Object.keys(r.at)
      .sort()
      .map((p) => `${p}=${r.at[p]}`)
      .join(" ");
    const where =
      r.cols !== undefined && r.rows !== undefined
        ? `cols ${r.cols[0]}-${r.cols[1]}, rows ${r.rows[0]}-${r.rows[1]}`
        : "vertices";
    return `PATCH ${r.index} ${r.target} at ${at}: ${r.moved} of ${r.of} points (${where}), largest move ${r.maxPx} model px`;
  });
}

/** Canvas px to two decimals, signed. `+ 0` drops a -0. */
const signedPx = (v: number) => {
  const r = Math.round(v * 100) / 100 + 0;
  return `${r >= 0 ? "+" : ""}${r.toFixed(2)}`;
};

/** The `DRAWNARMS:` line: what `auto_rig_from_layers`' `drawnArms` rigged, one
 *  entry per given side; none for `{}`. */
function formatDrawnArmReports(
  drawn: NonNullable<Extract<AutoRigResult, { ok: true }>["drawnArms"]>,
): string[] {
  const sides = (["L", "R"] as const).flatMap((side) => {
    const r = drawn[side];
    return r === undefined
      ? []
      : [
          `${side} shoulder ${r.shoulder[0]},${r.shoulder[1]} turns on ${r.parameter} over ${r.range[0]}..${r.range[1]}`,
        ];
  });
  return sides.length === 0 ? [] : [`DRAWNARMS: ${sides.join(", ")}`];
}

/** The `CLOSEDMOUTH:` line: what `auto_rig_from_layers`' `closedMouth` moved. */
function formatClosedMouthReport(r: ClosedMouthReport): string {
  return `CLOSEDMOUTH: span x ${r.span[0]}..${r.span[1]}, ends moved ${signedPx(r.straight[0])} ${signedPx(r.straight[1])} px down (held at every MouthOpen stop), curvature ${r.curvature.toFixed(2)} px (eased out by MouthOpen 0.3)`;
}

/** The `MOUTHINK:` line: what `closedMouth.inkPath` painted. */
function formatMouthInkReport(r: MouthInkReport): string {
  return `MOUTHINK: painted ${r.painted} texels, ${r.covered} of ${r.inkPixels} ink px covered`;
}

/** One `EYESET` line per eye set `auto_rig_from_layers` put in the model, after
 *  the `CLOSEDMOUTH:` and `MOUTHINK:` lines. */
function formatEyeSetReports(reports: EyeSetReport[]): string[] {
  const box = (b: { x: number; y: number; w: number; h: number }) =>
    `${b.x},${b.y} ${b.w}x${b.h}`;
  const grown = (g: EyeSetReport["grown"]["L"]) =>
    `left ${g.left} right ${g.right} up ${g.up} down ${g.down}`;
  return reports.map(
    (r) =>
      `EYESET ${r.expression}: parameter ${r.parameter}, parts ${r.parts.join(",")}, eyes L ${box(r.eyes.L)} R ${box(r.eyes.R)}${r.covers === undefined ? "" : `, covers L ${box(r.covers.L)} R ${box(r.covers.R)}`}, eye lattice grew L ${grown(r.grown.L)} R ${grown(r.grown.R)} px`,
  );
}

/** One `CUSTOM` line per custom part `auto_rig_from_layers` put in the model. */
function formatCustomPartReports(parts: CustomPartReport[]): string[] {
  return parts.map((p) => {
    const line = `CUSTOM ${p.id}: box ${p.box.x},${p.box.y} ${p.box.w}x${p.box.h} px, mesh ${p.mesh.vertices} vertices ${p.mesh.triangles} triangles, order ${p.order}, atlas page ${p.page}`;
    if (p.occlusion === undefined) return line;
    const { by, parameter, stops } = p.occlusion;
    return `${line}, hidden by ${by.join(",")} on ${parameter} at ${stops.map((s) => `${s.value}:${s.amount}`).join(" ")}`;
  });
}

/** One `BAKE` line per part and parameter a bake moved, after the `CUSTOM` lines. */
function formatBakeChecks(bakes: BakeCheck[]): string[] {
  return bakes.map(
    (b) =>
      `BAKE ${b.part} ${b.param}: ${b.vertices} vertices, stops ${b.stops.join(",")}, error ${Math.round(b.errorPx * 1000) / 1000} px`,
  );
}

/** An `extraPhysics` input; the rig refuses an unknown key, so it crosses. */
const physicsInput = z
  .object({
    parameter: z.string(),
    weight: z.number(),
    mode: z.enum(["follow", "lag"]).optional(),
  })
  .passthrough();

/** The generator inputs `auto_rig_from_layers` and `render_rig_plan_ladder`
 *  share, so each description is written once. */
const GENERATOR_INPUTS = {
  layers: z
    .array(
      z.object({
        fileName: z
          .string()
          .optional()
          .describe(
            "Role-bearing filename; defaults to the basename of `path`.",
          ),
        path: z.string().describe("PNG file path (resolved against cwd)."),
      }),
    )
    .describe("Full-canvas PNG layers; all must share the same size."),
  quantizeColors: z
    .number()
    .int()
    .min(2)
    .max(256)
    .optional()
    .describe(
      "Palette-quantize the atlas to this many colours (2..256). Flat-shaded art keeps its look at 256 and the atlas usually shrinks to between a third and a half; omit for lossless. A `nose` layer, the lip set and the `crease_*` layers stay lossless on a second atlas page of their own, since the palette rims a soft-shaded nose's feather and a lip's soft shade and greys a crease's soft line; that page adds a content-dependent amount, since splitting it off also changes how page 0 re-quantizes without it; the result's `atlasBytes` sums every page.",
    ),
  turnTargets: z
    .object({
      eyeShift: z.number().optional(),
      farEyeRatio: z.number().optional(),
      silhouetteRatio: z.number().optional(),
      noseShift: z.number().optional(),
      mouthShift: z.number().optional(),
    })
    .passthrough()
    .optional()
    .describe(
      "What the head turn is fitted to, as `measure_turn_reference` reports it off a front/turned reference pair. `eyeShift` (and the optional `noseShift`/`mouthShift`) is how far that feature slides across the head at full turn, as a fraction of the head's half-width — a MAGNITUDE: the rig turns both ways, so the sign is ignored. `farEyeRatio` is the far/near eye width at full turn over that same ratio at rest, `silhouetteRatio` the head's half-width turned over at rest. The half-width the shifts are fractions of is measured off the layers themselves, so it is not an input. An omitted field leaves that part of the turn at the profile the rig defaults to. A passed `eyeShift` is fitted by the turn's amount and clamped to the room the art leaves the far eye — the face plate's edge, or the bangs' side strand over the far iris (the result's `turn.clamped` lists every clamped field, `turn.achieved` what the rig reaches, and `turn.strandOverlap` how much of a far iris the bangs still cover). A passed `silhouetteRatio` is clamped too, only on a face drawn without hair and with ear islands, where narrowing the head that far would no longer cover the far ear's slide. Any other passed target this layer set cannot reach comes back as `INVALID: …` naming the field and the attainable range, since it is a measurement rather than a preference. A field not named here is refused the same way. A pair that shows a custom part crossing the eye row reads a wider head than the rig fits to, since the rig measures the role layers alone: measure a pair drawn without the custom parts.",
    ),
  style: z
    .unknown()
    .optional()
    .describe(
      "Removed in @ikijs/mcp 0.30.0: pass `rigPlan`. Any value here is refused with the field map.",
    ),
  rigPlan: z
    .object({
      turn: z
        .object({
          amount: z.number().optional(),
          angle: z.number().optional(),
          featureLead: z.number().optional(),
          eyeForeshorten: z.number().optional(),
          noseLead: z.number().optional(),
          farEar: z.number().optional(),
        })
        .passthrough()
        .optional(),
      nod: z.object({ angle: z.number().optional() }).passthrough().optional(),
      hair: z
        .object({
          follow: z.number().optional(),
          outlineFollow: z.number().optional(),
          crown: z.number().optional(),
          surface: z.number().optional(),
          sway: z.number().optional(),
        })
        .passthrough()
        .optional(),
      eyes: z.object({ blink: z.number().optional() }).passthrough().optional(),
      body: z.object({ angle: z.number().optional() }).passthrough().optional(),
      legs: z.object({ sway: z.number().optional() }).passthrough().optional(),
    })
    .passthrough()
    .optional()
    .describe(
      "Optional tuning in six groups. `turn` (`amount`; `angle`: the projected turn in degrees, default 34. Set 0 to use the profile's parallax and nod; `featureLead`, `eyeForeshorten`, `noseLead`: the last two turn only, the nod untouched, and fitted by `turnTargets.farEyeRatio` / `turnTargets.noseShift` when those are given, which the `RIGPLAN:` line then reports as overridden; `farEar`: how far the far ear's outer edge follows the face on the turn), `nod` (`angle`: the projected nod in degrees down, default 22, with 88% of that up. Set 0 for the profile's nod. Requires positive `turn.angle`), `hair` (`follow`, `outlineFollow`, `crown`, `surface`, `sway`), `eyes` (`blink`), `body` (`angle`: over 0, the torso turns that many degrees at ParamBodyAngleX 10, half of it with the head's turn, as a projected rotation of the chest instead of the profile's slide) and `legs` (`sway`: over 0, on a full body the hips shift, tilt and sink over the planted feet as the body turns, leans and bows, the legs leaning and the knees bending with them; 1 is the rig's own poses). `describe_rig_plan` lists every field's default, range, recommended span, step and poses. A value out of range, or a group or key not named there, comes back as `INVALID: rigPlan.<path> …`; an omitted plan or `{}` uses both projected angles. With projection, `hair.outlineFollow`, `hair.crown` and `hair.surface` have no effect. The result reports what the rig built with as `rigPlan` and a `RIGPLAN:` line.",
    ),
  customParts: z
    .array(
      z
        .object({
          id: z
            .string()
            .describe(
              "The part's id: a plain identifier, not a role's name or a part id.",
            ),
          path: z
            .string()
            .describe(
              "The part's own PNG, the same size as the role layers (resolved against cwd), drawn alone and whole on a transparent ground.",
            ),
          anchor: z
            .string()
            .describe("The role whose layer the part is fixed against."),
          tie: z
            .array(z.number())
            .length(2)
            .describe(
              "[x, y] in canvas px where the part meets the anchor: inside both the part's alpha box and the anchor layer's.",
            ),
          after: z
            .string()
            .describe(
              "A role of the set: the part is drawn right after that role's last part.",
            ),
          deformer: z
            .string()
            .optional()
            .describe(
              "What it hangs on: `headDeformer` (the default), or from @ikijs/mcp 0.56.0 `bodyWarp` for a part worn on the body (a bow on the chest), which then moves with the torso and not with the head. `bodyWarp` needs a `body` layer, and a `bakes` target moves such a part only on a parameter `extraParameters` declares. The part may reach past the body (a skirt) from @ikijs/mcp 0.58.0; an older server refuses one over 6 px past the body's box.",
            ),
          rigid: z
            .boolean()
            .optional()
            .describe(
              "The art does not bend (a hairpin, a ribbon): a bake that bends it by more than 0.0025 face widths at a stop, from its best-fit rotation and translation, is refused as `INVALID: bakes…` with nothing written. Give a rigid part one displacement for every control point, or a rotation.",
            ),
          occlusion: z
            .object({
              by: z
                .array(z.string())
                .describe(
                  "Roles of the set whose paint hides the part (an arm role is its three parts); a non-empty list with no role repeated, each a role of the set. A role with a clipped or meshless part (`iris_L`, a brow drawn on the face, an arm of `drawnArms`) is refused.",
                ),
              parameter: z
                .string()
                .describe(
                  "A parameter the rig declares, never a physics output (a spring's or a chain segment's) and never one `extraParameters` adds.",
                ),
              stops: z
                .array(
                  z
                    .object({
                      value: z.number(),
                      amount: z
                        .number()
                        .describe(
                          "0 to 1: 1 hides the part wherever the roles' paint lies over it.",
                        ),
                    })
                    .passthrough(),
                )
                .describe(
                  "At least one, `value` strictly ascending and inside the parameter's range. The amount is linear between stops and held before the first and after the last.",
                ),
            })
            .passthrough()
            .optional()
            .describe(
              "Hide the part where the named roles' paint covers it, by an amount keyed on a parameter: `{ by, parameter, stops: [{ value, amount }] }`. Cover is where a role's drawn alpha at that pose is at least 0.5, a hard edge; a role that fades (`mouth_open`, a blush) covers only while drawn at half strength or more, a forearm that a raise swaps only where it shows. Use the stops as a short switch starting a degree or more off rest (so the rest pose never sits on it; the idle turns the head through the switch), the hiding's progress coming from the part's baked motion. Needs @ikijs/mcp 0.35.0; an older server refuses the key as an unknown key (`INVALID: customParts[i]…`). An unknown key, a bad stop or a part the key cannot be written for comes back as `INVALID: customParts[i].occlusion…` with nothing written.",
            ),
        })
        .passthrough(),
    )
    .optional()
    .describe(
      "Parts the auto-rigger has no role for, each `{ id, path, anchor, tie, after, deformer?, rigid?, occlusion? }`. A custom layer is read apart from `layers`: never role-parsed or measured, so its name is free and it does not widen the head the turn is fitted to; it counts toward the layer and pixel limits. All custom parts share one extra atlas page, the last, quantized on a palette of its own, so the other pages keep their bytes. An entry the rig refuses (an unknown key, a bad tie) comes back as `INVALID: customParts[i]…` with nothing written; a missing field or one of the wrong type (a `tie` that is not two numbers, say) is refused by the schema itself, as the SDK's input validation error. `[]` is the same rig as leaving the field out, plus an empty `customParts` in the result.",
    ),
  extraParameters: z
    .array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          min: z.number(),
          max: z.number(),
          default: z.number(),
        })
        .passthrough(),
    )
    .optional()
    .describe(
      "Parameters of your own, appended to the model's list for a host or a spring of `extraPhysics` to drive: `[{ id, name, min, max, default }]`, all five required, at most 16. `id` is a plain identifier (letters, digits, underscore, not starting with a digit), not `__proto__`, not a standard parameter (declared by this rig or not), not an id one of this call's `eyeSets` declares (`ParamEyeSetSqueeze` is free on a call without a `squeeze` set), not one the rig declares and not repeated; `name` is the panel label, a non-empty string; `min < max` and `min <= default <= max`. A refused entry comes back as `INVALID: extraParameters[i]…` with nothing written; extra keys cross to the rig, which refuses them. A `bakes` target names the parameter with `param` and may then move `hair_back`, `hair_front`, `hair_side_L`, `hair_side_R`, `ear_L`, `ear_R` and `body` as well as custom parts. A host, a page, a spring of `extraPhysics` or an `extraExpressions`, `extraMotions` or `extraLoops` entry sets the parameter: the idle, the default expressions and a custom part's `occlusion` never read it. Needs @ikijs/mcp 0.48.0: an older server drops the key, so the `bakes` that names the parameter is refused: as `INVALID: bakes needs customParts…` on a call without custom parts, as `INVALID: bakes.targets[i].param…` on one with them. Absent or `[]` is the same rig.",
    ),
  extraPhysics: z
    .array(
      z
        .object({
          id: z.string(),
          input: physicsInput.optional(),
          inputs: z.array(physicsInput).optional(),
          output: z
            .object({ parameter: z.string(), scale: z.number() })
            .passthrough(),
          mass: z.number(),
          stiffness: z.number(),
          damping: z.number(),
        })
        .passthrough(),
    )
    .optional()
    .describe(
      "Springs of your own, each driving a parameter `extraParameters` declares, so a channel a user hand-wrote into the model (a bangs lag behind the head's turn) survives a re-rig: `[{ id, input | inputs, output: { parameter, scale }, mass, stiffness, damping }]`, the format's own `IkiPhysics` (an input is `{ parameter, weight, mode? }`, `mode` `follow` or `lag`), appended to the model's physics after the rig's own springs, at most 16. Rules, each refused with nothing written, the `extraPhysics[i].<field>` path in the message (as `INVALID: extraPhysics[i].<field>…` from `auto_rig_from_layers`; `render_rig_plan_ladder` prefixes its field and candidate value): `id` a plain identifier, not one of the rig's own (`hairSway`, `hairTilt`, `hairBack`, `hairBackWave`, `hairBackLift`, `hairBackLiftWave`, `hairFrontLift`, `hairFrontLiftB`, `hairSideWave`, `hairSideLift`; whether or not this set builds them), not repeated; `output.parameter` a parameter `extraParameters` declares, one spring per parameter (not a rig parameter, not an id nothing declares, not an earlier entry's output); an input any parameter the model declares that no spring drives (`ParamAngleX`, `ParamBodyAngleX`, an arm, `ParamAmbientSway` on a set with hair, or a declared parameter a host drives), never a rig spring's output (`ParamHairSwayX`, `ParamHairSwayZ`, the `ParamHairBack…`, `ParamHairFrontLift…` and `ParamHairSide…` ones) and never an `extraPhysics` output, so a spring that should move like the hair takes the hair spring's inputs (`ParamAngleX` in lag mode, `ParamAmbientSway`); one entry per parameter inside a rig; `input` or `inputs`, not both; every number finite, `mass > 0`, `stiffness > 0`, `damping >= 0`, any `weight` and `scale`; and constants the 1/60 s step cannot hold (`INVALID: extraPhysics[i]: spring step map radius … over 1 at 1/60 s`, or `spring on its undamped boundary`: a mass too small for its stiffness, or damping 0 with a very stiff spring). An unknown key at any level crosses to the rig, which refuses it by path. Picking `scale`: each input is read as -1..1 around its default, the wider side of its range being 1; the spring writes `default + scale * (position - the lag inputs' share)`, clamped to the parameter's range, and the part's warp is read at that value. A lag input moves the output against the move (the trail), then it swings back through the default and settles; the damping ratio `damping / (2 * sqrt(stiffness * mass))` is a rough guide (under 1 it swings back, 0 never settles), and the sizes come from measuring, not a formula (one spring at the 1/60 s step, mass 1, stiffness 34, damping 3.6: an instant step peaks at 0.99 of `scale * weight` and overshoots by 0.36); a follow input settles at `default + scale * weight * n`. `scale` is in the parameter's units: `scale * sum|weight|` over the room on the narrower side of the default is the share of the range one instant full step uses, and that is the estimate for one such instant jump (a turn over a few frames asks for less; repeated excitation builds up past it, so judge a spring on a sweep). Past the range end the part holds the end key. Declare a lag spring's range symmetric about the default, or the swing is cut off. The spring writes the parameter on every update (under the keys of a motion or a loop on it, while that plays), over a host's earlier write, and moves only when something moves its input (the idle moves the head's angles and `ParamAmbientSway`, the default motions and loops the head's angles and `ParamBodyAngleY`, with `ParamBodyAngleX` in Shake and TurnAway alone and `ParamBodyAngleZ` in Tilt, Wink, Wave and Swaying, while an `extraMotions` or `extraLoops` clip may). Reading the result: in `auto_rig_from_layers` and `render_poses` each spring adds one `PHYSICS` line after the rig's own, report-only (`render_rig_plan_ladder` prints none). `frozen — drives nothing`: bake the parameter (a bake may come later). `frozen — moves N model px over the step`: under 1 px, so a larger stop or `scale`. `unstable — pinned at <param> <end> …`: the raw output stays past the range for 60 frames, so a smaller `scale`, or a wider range with the bake's stops re-keyed. The line does not show whether a spring settles (`final` is one sample of the last frame). A `render_poses` sweep is the motion check, not a settle reading: it drives the input continuously, so its `manifest.json` shows frame by frame what the spring does while the input moves (`turn` moves `ParamAngleX`, `roll` `ParamAngleZ`, `turn-nod` both `ParamAngleX` and `ParamAngleY`), and a lag value off rest at the end is normal. A settle reading needs a held input, which no tool takes yet; the damping ratio is the rough guide, 0 never settling. Needs @ikijs/mcp 0.49.0: an older server drops the key without a word, so check that this tool's input schema has an `extraPhysics` field before relying on it. Absent or `[]` is the same rig.",
    ),
  extraExpressions: z
    .array(
      z
        .object({
          id: z.string(),
          description: z.string().optional(),
          parameters: z.array(
            z
              .object({
                parameter: z.string(),
                value: z.number(),
                blend: z.enum(["add", "multiply", "overwrite"]).optional(),
              })
              .passthrough(),
          ),
        })
        .passthrough(),
    )
    .optional()
    .describe(
      "Expressions of your own, so a look a user asked for (a pout, a pose of the ears) survives a re-rig: `[{ id, description?, parameters: [{ parameter, value, blend? }] }]` (`ExtraExpression` in @ikijs/editor; a term is the format's, `blend` `add` (also when absent), `multiply` or `overwrite`). An `id` the rig emits for this model merges into that expression: a term on a parameter it has replaces that term in place, value and blend, any other term is appended, and a given `description` replaces its own. Any other `id` (any non-empty string, `half-smile` and `윙크` too; a default the rig left out for this model, `shy` without a blush or a gaze or `squeeze` without its set, among them) is a new expression appended after the rig's in list order, and needs a `description`, the text a host's picker chooses by. An entry takes no `fadeIn` or `fadeOut`: the rig's fades apply. A term goes only on a parameter the model declares (the rig's, the eye sets', `extraParameters`'), never on a physics output (a rig spring's or an `extraPhysics` output: physics writes it after every expression, so the term would never show; give the pose its own `extraParameters` parameter beside the spring's) and never on a parameter this call's `eyeSets` declare (name the expression in `eyeSets` instead; a new expression whose id is a plain identifier can carry a set). Each entry the rig refuses comes back with nothing written and the path in the message: as `INVALID: extraExpressions[i]…` from `auto_rig_from_layers`, while `render_rig_plan_ladder` prefixes its field and candidate value (its candidate directories are made by then). Besides the rules above, it refuses a repeated id, a new id without a description (the message lists the ids the rig emits), an unknown key at any level, a blank description, an empty term list, a parameter given twice and a non-finite value. An entry that is not an object, or a field of the wrong type, is the SDK's input validation error, not an `INVALID` line. Needs @ikijs/mcp 0.53.0: an older server drops the key without a word, so check that this tool's input schema has an `extraExpressions` field before relying on it. Absent or `[]` is the same rig.",
    ),
  // Unparsed: the installed zod's `z.record` and `.passthrough()` both drop a
  // `__proto__` key, a group name the format keeps, and the rig checks the
  // whole record anyway.
  extraMotions: z
    .custom<AutoRigInput["extraMotions"]>()
    .optional()
    .describe(
      "Motion groups of your own, so a one-shot a user asked for (an ear flick) survives a re-rig: an object whose keys are group names and whose values are non-empty lists of clips, each clip the format's `IkiMotionClip` `{ description, duration, fadeIn?, fadeOut?, curves }`, a curve `{ parameter, keys, interpolation? }` with `keys` a non-empty list of `[t, value]` pairs (`t` seconds, strictly increasing, inside `[0, duration]`) and `interpolation` `smooth` (also when absent) or `linear`. A host plays a clip as (group, index). A group the rig emits (`Nod`, `Shake`, `Tilt`, `Flinch`, `Bounce`, `Droop`, `Wink`, `Giggle`, `Bow`, `TurnAway`, `Wave`) is replaced whole, in its place; any other is added after the rig's. The model's groups enumerate in JavaScript's own-key order, so an integer-like name (`\"1\"`) comes before `Nod`. `Idle` is refused here: it is the loop the model starts on, so it goes in `extraLoops`. A curve goes only on a parameter the model declares and never on a parameter this call's `eyeSets` declare (a clip holding it would keep a second pair of eyes drawn). A curve on a physics output (a rig spring's, as `ParamHairSwayX`, or an `extraPhysics` output) takes it from the spring while the clip plays, fading from the spring's value and back to it; a player on an `@ikijs/engine` before 0.18.0 shows the spring alone. A one-shot reads best starting and ending at the parameter's rest value. Each group the rig refuses comes back with nothing written and the path in the message: as `INVALID: extraMotions[\"<group>\"][k]…` from `auto_rig_from_layers` (`extraMotions` alone for a value that is not an object), while `render_rig_plan_ladder` prefixes its field and candidate value (its candidate directories are made by then). It refuses, besides the rules above, an empty group name or clip list, a blank description, a duration not over 0, a fade outside `[0, duration]`, an empty curve list, a parameter animated twice in a clip, keys out of order or outside the clip, and an unknown key at any level. Needs @ikijs/mcp 0.53.0: an older server drops the key without a word, so check that this tool's input schema has an `extraMotions` field before relying on it. Absent or `{}` is the same rig.",
    ),
  extraLoops: z
    .custom<AutoRigInput["extraLoops"]>()
    .optional()
    .describe(
      "Loop groups of your own (a host switches to one with the engine's `IkiMotion.setLoop`), so a loop a user asked for (a tail's slow sway) survives a re-rig: the shape of `extraMotions` (group name to a non-empty list of clips), merged as it is: a group the rig emits (`Listening`, `Thinking`, `Swaying`) replaced whole in its place, any other added after the rig's, in own-key order. `Idle` is allowed and is the loop the model starts on; it takes from the procedural idle only the head and gaze parameters it keys. A loop's clips play one after another, so every clip of a group animates the same parameters as its first (key a parameter at a constant in the clips that lack it), and no clip animates blink, breath or the ambient sway (`ParamEyeLOpen`, `ParamEyeROpen`, `ParamBreath`, `ParamAmbientSway`), which stay procedural. A smooth curve comes to rest at its first and last key, so start and end each at one value at a turning point; keep the keys inside the parameter's range, where the store clamps them. A curve goes only on a parameter the model declares and never on an `eyeSets` parameter, and takes a physics output from its spring for as long as the loop is active, as in `extraMotions`. Each group the rig refuses comes back with nothing written and the path in the message: as `INVALID: extraLoops[\"<group>\"][k]…` from `auto_rig_from_layers` (`extraLoops` alone for a value that is not an object), while `render_rig_plan_ladder` prefixes its field and candidate value; the clip rules are `extraMotions`', except that a loop's `fadeIn` and `fadeOut` time a switch between loops and may exceed the clip's duration. Needs @ikijs/mcp 0.53.0: an older server drops the key without a word, so check that this tool's input schema has an `extraLoops` field before relying on it. Absent or `{}` is the same rig.",
    ),
  bakes: z
    .object({
      targets: z.array(
        z
          .object({
            id: z.string().optional(),
            param: z.string(),
            parts: z.array(z.string()),
            box: z
              .object({
                x: z.number(),
                y: z.number(),
                w: z.number(),
                h: z.number(),
              })
              .passthrough()
              .optional(),
            grid: z
              .object({ cols: z.number(), rows: z.number() })
              .passthrough(),
            stops: z.record(z.string(), z.array(z.array(z.number()).length(2))),
            mirror: z.boolean().optional(),
            why: z.string().optional(),
          })
          .passthrough(),
      ),
      meshes: z
        .record(
          z.string(),
          z
            .object({
              rows: z.array(z.number()).optional(),
              cols: z.number().optional(),
              cellPx: z.number().optional(),
            })
            .passthrough(),
        )
        .optional(),
    })
    .passthrough()
    .optional()
    .describe(
      "Lattices that move a CUSTOM part when a parameter does, which an unrigged custom part otherwise does not, and on a parameter `extraParameters` declares also `hair_back`, `hair_front`, `hair_side_L`, `hair_side_R`, `ear_L`, `ear_R` and `body` (a custom part on `bodyWarp` moves on such a parameter only): `{ targets, meshes? }`; it needs custom parts (`customParts`) or declared parameters (`extraParameters`) and moves no other part (the face plate, the features and the arms are refused). A role part on a rig parameter is refused too: its motion there is the rig's own (tune the hair with `rigPlan`, correct one stop with `patches`; the body has neither). A target `{ id?, param, parts, box?, grid: { cols, rows }, stops, mirror?, why? }` is `(cols + 1) x (rows + 1)` control points laid evenly over `box` (canvas px; absent, the union of the parts' rest boxes grown by 2 px), listed row-major from the top-left; `stops` is `{ \"<value>\": [[dx, dy], … one per control point] }`. FRAME: every position and displacement is in canvas px, origin top-left, x right, y DOWN, the frame of the layer PNGs and of `describe_iki`'s boxes and `probe_rig`. A STOP is the part's TOTAL landed displacement from rest when `param` alone is at that value and every other parameter is at its default: the head's own carry is inside it, so a neighbour's displacement as `probe_rig` measures it is written as it is. Stop keys are values of `param` inside its range, never its default (rest is implicit). The landing is exact at rest, at each stop and at one end key at the range end on a side whose outermost stop is inside the range (it holds that stop's displacement); a side with no stop is not moved by the target. Between keys the offsets blend linearly, so under the head's roll (ParamAngleZ) the path bows off the line, about 1 px midway over 15°: put a stop where the path matters. Each vertex takes the bilinear value of the lattice at its REST position, and a vertex outside `box` takes the nearest edge's value. `mirror: true` fills a missing stop from the one at the value mirrored about the rest value, when that value is inside the parameter's range: the lattice reflected about the box's vertical centre line, `dx` negated; a stop you wrote is never overwritten. Targets that name the same part and parameter SUM; a part in targets on two parameters gets one warp per parameter, and the two add in the head's frame, so under a roll a sway tilts with the head. On a declared parameter the rig keys nothing, so a stop is the part's displacement from rest, added in the head's frame (the hair) or in the body warp's (`body`: the head, the neck and the arms do not follow it). The body's lattice ends 6 px past its box (further where a custom part on `bodyWarp` reaches further: it widens to that part and its bakes), and the channels' displacements of one vertex add: for `body` the sum of the parameters' largest pulls must stay inside it or the bake is refused, naming the targets. `meshes` re-meshes a custom part (a role part is refused) before the bake, `{ <id>: { rows: [canvas-px y, …], cols } }` (the first row at the part's top and the last at its bottom, within 0.5 px) or `{ <id>: { cellPx } }`; the rest picture is unchanged. The written model is then landed through the engine at every stop and at the range end each side holds its outermost stop to, and refused when one is off by 0.1 px or more. An input the rig refuses comes back as `INVALID: bakes…` (`bakes.targets[2].stops[\"30\"][7]…`) and nothing is written; a field of the wrong type is refused by the schema itself, as the SDK's input validation error. A stop on a rig parameter (a custom part) is measured on one rig: after a retune of the layout or `rigPlan`, a regenerated anchor, a changed custom layer or an accepted patch batch, measure it again. A stop on a declared parameter copies nothing off the rig and stays as written; look at it again when the part's layer was redrawn, and read its fold lines again after a retune. The checks come back as the result's top-level `bakes` and one `BAKE` line each.",
    ),
  patches: z
    .array(
      z
        .object({
          target: z.string(),
          at: z.record(z.string(), z.number()),
          region: z
            .object({
              role: z.string(),
              // Not z.tuple: its JSON Schema is the array-form `items`
              // draft 2020-12 forbids. The rig checks the pair's order.
              x: z.array(z.number()).length(2),
              y: z.array(z.number()).length(2),
            })
            .passthrough(),
          by: z.object({ dx: z.number(), dy: z.number() }).passthrough(),
          falloff: z.number().optional(),
          why: z.string().optional(),
        })
        .passthrough(),
    )
    .optional()
    .describe(
      "Displacements ADDED to EXISTING keyform stops of the freshly generated rig, each op `{ target, at, region, by, falloff?, why? }`. They are replayed on every rig of these inputs, over whatever the rig now bakes, so they hold through a layout or `rigPlan` retune; ops on one stop add up, whatever their order. `target` is a feature grid — `eyeWarp_L`, `eyeWarp_R`, `browWarp_L`, `browWarp_R`, `noseWarp`, `mouthWarp`, whose `at` names both `ParamAngleX` and `ParamAngleY`, each -30, 0 or 30, never both 0 — or a mesh part with warps (`face`, `hair_front`, …), whose `at` names exactly one parameter at one of that part's warp keyform values, never the parameter's default nor the stop where the rig shuts the part on purpose (`eye_*` and `lash_lower_*` at their `ParamEye*Open` 0, the lip set and its tongue and teeth at `ParamMouthOpenY` 0, the forearms of a raise off the end of `ParamArmPose*` where they are as drawn), which the fold check exempts, nor a `ParamAngleZ` or `ParamBodyAngleZ` stop (they roll the deformers the part hangs under, so a displacement there is turned off the screen axes). The rest pose is the drawn art and no patch changes it. `bodyWarp` and the matrix deformers are not targets, and a patch adds no stop and changes no parameter range. `region` `{ role, x: [from, to], y: [from, to] }` is a rectangle in fractions of the REST layer box (the opaque crop) of `role`, origin top-left, x right, y DOWN, and may reach past the box: the target's points whose REST position lies inside take the whole of `by`, those within `falloff` of it a smooth share, the rest nothing. `by` `{ dx, dy }` and `falloff` are in face widths (the `face` layer's crop width), on screen axes: +dx toward the viewer's right (a character's `_L` side), +dy DOWN. Between stops the engine blends linearly, so a fix at ParamAngleX -30 shows at half strength at -15 and none at rest. `why` is a note the rig ignores. An op this schema accepts but the rig refuses — an unknown key, target, role or stop, the rest stop or a shut stop, a region running backwards or catching none of the target's points — comes back as `INVALID: patches[i]…`, listing the keys, targets, stops or roles there are, or where the target's points lie in the role's box, and nothing is written; a missing field or one of the wrong type is refused by the schema itself, as the SDK's input validation error.",
    ),
  detailLayers: z
    .array(z.object({ path: z.string(), fileName: z.string().optional() }))
    .optional()
    .describe(
      "Crops of role layers with more pixels than the layers have: the JSON array of `cut_layers_from_illustration`'s `DETAILLAYERS […]` line, or `compose_layers_from_parts`' `detailLayers`, passed as it is. Each is a PNG named after its role (`detail/lip_upper.png`), exactly 2, 3 or 4 times its layer's own alpha box, and its pixels go on the atlas in the layer's place, so a mouth stays clean where a face is shown large; the rig is measured off the layers alone and is the same without them. One of another size is refused (`INVALID: detailLayers[i]…`), and after painting on a layer by hand leave that role's entry out: the model would show the crop, without the change. 0.65.0 on: an older server drops the key.",
    ),
  closedMouth: z
    .object({
      line: z.array(z.array(z.number()).length(2)),
      inkPath: z.string().optional(),
    })
    .passthrough()
    .optional()
    .describe(
      "The picture's drawn closed mouth, for a lip set: `{ line, inkPath? }`, the JSON of `cut_layers_from_illustration`'s `CLOSEDMOUTH {…}` line passed as it is, or its `line` alone where the set's own tips already reach the corners (the ink would double them). `line` is the drawn mouth's centre line as `[x, y]` points in canvas px (origin top-left, y down, a pixel's centre at +0.5), x strictly ascending, linear between points. Shut, the set then lies on the line; the line's straight part (the chord through its two ends, where the corners go) is held at every `ParamMouthOpenY` stop and its curvature eases out by 0.3, so the corners keep their height while it talks; a lip tip that droops where the line rises into its corner is lifted onto it up to 0.3 and let down by 1. `inkPath` is a PNG the size of the layers (the drawn mouth's corner ink): once the rig is built, every texel of `lip_upper`, painted or clear, whose rest landing is a pixel of it over alpha 128 takes that pixel's colour, opaque; the layer files and the rig's meshes and warps are the same as without it. The `CLOSEDMOUTH:` line (the result's `closedMouth`: `span`, `straight`, `curvature`, canvas px, y down) and, with `inkPath`, the `MOUTHINK: painted <n> texels, <c> of <w> ink px covered` line (the result's `mouthInk`: `painted`, `covered`, `inkPixels`) follow the `RIGPLAN:` line. A line the rig refuses (under 2 points, a point off the canvas, x not ascending, no lip set, covering under half the opening's columns, or further from the set's closed line than the set is tall), an unknown key, or an ink that is missing, not the layers' size or without a pixel over alpha 128 comes back as `INVALID: closedMouth…` with nothing written; a point that is not two numbers is the SDK's input validation error. Needs @ikijs/mcp 0.40.0: an older server drops the field, rigs the lip set on its own line and prints no `CLOSEDMOUTH:` line.",
    ),
  drawnArms: z
    .object({
      L: z
        .object({ shoulder: z.array(z.number()).length(2) })
        .passthrough()
        .optional(),
      R: z
        .object({ shoulder: z.array(z.number()).length(2) })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional()
    .describe(
      "Arms the picture drew away from the body, in the pose they were drawn in: `{ L?: { shoulder }, R?: { shoulder } }`, the JSON of `cut_layers_from_illustration`'s `DRAWNARMS {…}` line passed as it is (`L` is `arm_L`, `R` is `arm_R`). `shoulder` is `[column, row]`, a canvas pixel (origin top-left, y down) on the arm's shoulder round, inside that arm layer's bounding box; the arm turns about the pixel's centre. A side given rigs as ONE rigid part `arm_<side>` with no elbow, no `forearm_<side>` or `elbow_<side>` part and no `ParamElbow<side>`, turning on `ParamArmL` / `ParamArmR` over -12..12 degrees; a side left out is read as a hanging arm, which puts the shoulder and an elbow where a hanging arm's would be (wrong for an arm drawn raised or bent), and `{}` is the rig without the field. The `DRAWNARMS:` line (the result's `drawnArms`: per given side the `shoulder` as passed, the `parameter` and its declared `range`) follows the `RIGPLAN:` line. A shoulder off the canvas or outside its arm layer, a side without its arm layer, a side that also has a `forearm_pose_<side>` or `forearm_bent_<side>` layer (each needs a hanging arm's elbow), or an unknown key comes back as `INVALID: drawnArms…` with nothing written; a shoulder that is not two numbers is the SDK's input validation error. Needs @ikijs/mcp 0.45.0 on: an older server's schema has no such key, drops it and rigs the layer as a hanging arm, and prints no `DRAWNARMS:` line.",
    ),
  armsBehind: z
    .array(z.enum(["L", "R"]))
    .optional()
    .describe(
      "The sides whose upper arm goes behind the body, any of `L` (`arm_L`) and `R` (`arm_R`): the upper arm is hidden wherever the body covers it, at every angle, while the forearm still passes in front of the body. Pass it for a picture that draws the jacket or the chest over the sleeve, with each arm layer drawn on under the body's edge (the shoulder round whole); by default an arm lies on the body whole, its shoulder over the jacket. A hanging arm's only: a side without its arm layer, a side given in `drawnArms` (one piece, with no forearm to pass in front) or a repeated side comes back as `INVALID: armsBehind[i]…` with nothing written, and a custom part's `occlusion.by` cannot then name that arm. The elbow has to hang clear of the body: its round cap is drawn in front. Absent or `[]` is the same rig. Needs @ikijs/mcp 0.56.0: an older server drops the key without a word and draws the arm over the body.",
    ),
  eyeSets: z
    .array(
      z
        .object({
          expression: z.string(),
          eyes: z.object({ L: z.string(), R: z.string() }).passthrough(),
          covers: z
            .object({ L: z.string(), R: z.string() })
            .passthrough()
            .optional(),
        })
        .passthrough(),
    )
    .optional()
    .describe(
      "Eyes an image model drew for an expression, shown INSTEAD of the normal eyes while that expression plays, each `{ expression, eyes: { L, R }, covers?: { L, R } }` (`EyeSet` in @ikijs/editor, with a PNG path in place of each layer). `expression` is an expression the model has, each once, with a plain-identifier id (letters, digits, underscore, not starting with a digit): a default the rig kept (all of them but `shy`, which needs a blush or a gaze), or `squeeze` (the `> <` face), which exists with its set, or a new expression `extraExpressions` adds; a set on any other id is refused. `ParamEyeSet<Expression>` is the parameter for any of them, and this step draws `squeeze`, `laugh` and `surprised`; `L` and `R` are the roles' sides (`eye_L`, `eye_R`). Every path is a PNG the size of the role layers holding that eye drawn alone on a transparent ground (the tool takes its box from the layer's alpha); `covers` is optional, both sides or neither: the redraw's own skin over what the picture's face keeps around its eyes (a lid crease, lash specks), shown only with the set. The rig gains the parameter `ParamEyeSet<Expression>` (0..1, default 0: `ParamEyeSetSqueeze`, `ParamEyeSetLaugh`, `ParamEyeSetSurprised`, `ParamEyeSetSmile`), the parts `eyes_<expression>_L/R` (and `eyes_<expression>_cover_L/R`), and the expression reads that parameter, so a host plays the expression and never writes the parameter; the default `squeeze` exists only with its set (a described `squeeze` in `extraExpressions` needs none), while the other default expressions show the drawn eyes when they have one. The normal eyes fade out as the set fades in, the set's eyes follow the head's turn and nod but do not blink or look around, and an expression with a set fades in over 0.12 s and out over 0.2 s. Under `quantizeColors` the set's crops are on the lossless page. Each set prints one `EYESET <expression>: parameter <id>, parts <ids>, eyes L <x>,<y> <w>x<h> R …, covers L … R …, eye lattice grew L left <px> right <px> up <px> down <px> R … px` line after the `CLOSEDMOUTH:` and `MOUTHINK:` lines (the result's `eyeSets`: `expression`, `parameter`, `parts`, `eyes`, `covers?`, `grown`, present whenever the input was passed, `[]` included). An empty or wrong-size layer, a path that is not there, or an entry the rig refuses (an expression that is not a plain identifier or not one of the model's, or is given twice, one side of `covers`, an eye that does not overlap its side's `eye_<side>` layer: a swapped pair) comes back as `INVALID: eyeSets[i]…` with nothing written. The rig is the same without the field. Needs @ikijs/mcp 0.43.0: an older server drops the field and prints no `EYESET` line; an expression outside `squeeze`, `laugh` and `surprised` needs 0.53.0 (an older server answers `INVALID: eyeSets[i].expression must be one of …`).",
    ),
};

// `auto_rig_from_layers` lists `outputPath` between the two, as it always has.
const { layers: LAYERS_INPUT, ...OTHER_GENERATOR_INPUTS } = GENERATOR_INPUTS;

export function createIkiMcpServer(): McpServer {
  const server = new McpServer({ name: "iki", version: __MCP_VERSION__ });

  server.registerTool(
    "validate_iki",
    {
      description:
        "Validates a raw .iki model (object or JSON string); fail-fast — returns at most ONE error, so fix one, re-run.",
      inputSchema: {
        model: z
          .unknown()
          .describe("Raw .iki model JSON (object or JSON string)"),
      },
    },
    async ({ model }) => {
      try {
        const r = validateIki(model);
        const text = r.ok ? "OK" : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "describe_iki",
    {
      description:
        "Summarizes a valid model's canvas/params/parts/deformers and its expressions, motion clips and loops (with the descriptions a host picks them by, and the parameters each loop animates), its `generator` (what wrote it: tool, rigger and plugin, each name@version, and the AI models named for it) and its `meta` (what its owner says about it) where it has them; returns an error for an invalid model. It is also the patch writer's view of a rigged model: each part's rest box in model px and in bust-render px, each part's warp stops, each part's own two-parameter keyforms (`keyforms2d` and, where it has more than one, `moreKeyforms2d`; shown, not a patch target), each warp2d deformer's stops, and faceWidth, which is what an auto_rig_from_layers `patches` op is aimed with. Pass exactly one of model or modelPath; prefer modelPath for a written rig so a large model never crosses your context.",
      inputSchema: {
        model: z
          .unknown()
          .optional()
          .describe("Raw .iki model JSON (object or JSON string)"),
        modelPath: z
          .string()
          .optional()
          .describe(
            "Path to a written .iki model (relative to the working directory, inside it)",
          ),
      },
    },
    async ({ model, modelPath }) => {
      try {
        if ((model === undefined) === (modelPath === undefined)) {
          const error = "pass model or modelPath";
          return {
            content: [{ type: "text", text: `INVALID: ${error}` }],
            structuredContent: { ok: false, error },
          };
        }
        const r =
          modelPath !== undefined
            ? describeIkiAt(modelPath)
            : describeIki(model);
        const text = r.ok
          ? JSON.stringify(r.summary, null, 2)
          : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "list_standard_parameters",
    {
      description:
        "Lists the recommended standard parameter ids a host can drive without per-model wiring.",
      inputSchema: {},
    },
    async () => {
      const params = listStandardParameters();
      const text = params.map((p) => `${p.id} — ${p.description}`).join("\n");
      return {
        content: [{ type: "text", text }],
        structuredContent: { parameters: params },
      };
    },
  );

  server.registerTool(
    "describe_rig_plan",
    {
      description:
        "Lists the fields of the `rigPlan` input of auto_rig_from_layers: each one's path, default, range, recommended span, step, unit, the poses it shows at, the report reading that shows it and the `turnTargets` cue that fits it when given. The one source of those numbers. `render_rig_plan_ladder` rigs and renders one of these fields at several values.",
      inputSchema: {},
    },
    async () => {
      const { fields } = describeRigPlan();
      const text = fields
        .map(
          (f) =>
            `${f.path} default ${f.default} range ${f.range[0]}..${f.range[1]} recommended ${f.recommended[0]}..${f.recommended[1]} step ${f.step} ${f.unit} — ${f.what}; shows at ${f.poses.map((p) => JSON.stringify(p)).join(" ")}; cue ${f.cue ?? "none"}; fitted by ${f.fitBy ?? "none"}${f.provisional ? "; provisional" : ""}`,
        )
        .join("\n");
      return {
        content: [{ type: "text", text }],
        structuredContent: { fields },
      };
    },
  );

  server.registerTool(
    "auto_rig_from_layers",
    {
      description:
        "Auto-rigs role-named PNG layers (face, eye_L/eye_R and either mouth or the lip set (mouth_inner + lip_lower + lip_upper, a mouth that folds open instead of crossfading) required; iris_L/R, brow_L/R, crease_L/R (the eyelid's fold line drawn apart from the skin), ear_L/ear_R (each ear drawn apart from the face, its root running in under the cheek; the face layer must then have no ears), hair_front, body, arm_L/arm_R, forearm_pose_L/forearm_pose_R, forearm_bent_L/forearm_bent_R (the hanging forearm drawn again in place, with the hand a bent arm shows: it takes over past 30° of ParamElbowL/R), hair_side_L/hair_side_R, mouth_tongue/mouth_teeth (only with the lip set: drawn under its lips and clipped to mouth_inner), etc. optional; an arm needs the body, a pose or bent forearm needs its arm, a side lock needs hair_front, and a partial lip set, one mixed with mouth/mouth_open, or mouth_tongue/mouth_teeth without it is refused) into a renderable .iki written to disk. Pass full-canvas PNG file paths; returns the output path + summary (the model is NOT inlined). Filenames map to roles unless `fileName` is given. The result's `folds` is the written rig's fold report, printed after the path the way render_poses prints it, and report-only: a fold never refuses the rig. The `RIGPLAN:` line (the result's `rigPlan`: `effective`, `clamped`, `overriddenBy`) follows the path and precedes the `PATCH` lines. With `drawnArms` (see its field) its `DRAWNARMS:` line comes right after the `RIGPLAN:` line, and with `closedMouth` (see its field) its `CLOSEDMOUTH:` and `MOUTHINK:` lines come right after that, and with `eyeSets` (see its field) one `EYESET <expression>:` line per set follows them. The `PHYSICS` lines follow the fold report (the result's `physics`), one per physics rig output — a spring's (those a caller's `extraPhysics` declares come after the rig's own), or each chain segment's — reading ok, frozen or unstable with the step and idle amplitudes, or `PHYSICS: no rigs`; report-only too. With side locks and a `nose` (which `turn` needs) the `HAIRSIDE` lines follow the `PHYSICS` lines (the result's `turn.hairSide`), each naming the lock's role, report-only as well. `patches` (see its field) adds displacements to existing keyform stops of the freshly generated rig; each op then prints one line between the path and the fold report — `PATCH <i> <target> at <Param=v …>: <moved> of <of> points (cols a-b, rows c-d), largest move <maxPx> model px`, with `(vertices)` in place of the columns and rows for a mesh part — and the result's `patches` carries the same reports (`index`, `target`, `at`, `moved`, `of`, `cols`/`rows` for a grid, `maxPx`), present whenever `patches` was passed, `[]` included. An op the input schema accepts but the rig refuses comes back as `INVALID: patches[i]…` and nothing is written; an op with a missing field or a field of the wrong type is the SDK's input validation error. `customParts` adds parts the rig has no role for (a twin tail, a hairpin), each from a canvas-sized PNG of its own, as an unrigged mesh on `headDeformer` (or on the torso, its `deformer`) after its `after` role's parts; it needs @ikijs/mcp 0.34.0, and an older server drops the field and returns no `customParts`. A part can declare `occlusion` (hidden where named roles' paint covers it, by an amount keyed on a parameter; it needs 0.35.0, and an older server refuses the key as `INVALID: customParts[i]…`); its `CUSTOM <id>:` line then ends `, hidden by <id>,<id>… on <parameter> at <value>:<amount> <value>:<amount>…`, and the result's part carries `occlusion` (`by` as the part ids written, `parameter`, `stops`). The result's `customParts` (`parts`: `id`, rest `box`, `mesh`, `order`, atlas `page`) is present whenever the input was passed, `[]` included, and one `CUSTOM <id>: …` line per part follows the `HAIRSIDE` lines. `bakes` (see its field) moves custom parts with a parameter, and on a parameter `extraParameters` declares the hair and the body too; it needs custom parts or declared parameters. Each part and parameter it moves then prints one `BAKE <part> <param>: <n> vertices, stops <values>, error <px> px` line after the `CUSTOM` lines (the result's top-level `bakes`: `part`, `param`, `vertices`, `stops`, `errorPx`; present whenever `bakes` was passed), the written model having been landed through the engine, and a stop off by 0.1 px or more comes back as `INVALID: BAKE ERROR <part> <param>=<value>: …`, and a part the bake moves at rest as `INVALID: BAKE ERROR <part> at rest: …`, with nothing written (the rig and the engine disagree: report it as a bug in the packages). Whenever `customParts` was passed, the written model is also measured per custom part (the result's `customParts.gate`: `ok`, `limits`, `parts`, `failed`) and the text ends with its lines, `CUSTOM <id> FOLDS|TIE|SLIDE|EXPOSED|RIGID|TIP: …` then `CUSTOM GATE pass` or `CUSTOM GATE FAIL: <part LINE, …>`, always the last line: a part's least triangle area ratio, its tie's displacement against the anchor where the head does not turn and where it does, the hidden art showing, how far a rigid part bends and where its free end lands, each in px and face widths with its worst pose; `TIP` never fails the gate and the other lines do. The model is written either way; from 0.34.0 on `customParts` always carries `gate` (a gate that throws still writes the file and ends the text `CUSTOM GATE FAIL: gate error: <message>`), so a result without `customParts` is from an older server and was never gated. The custom layers are not role layers: they are left out of the head's width and turn measurements, and an empty or wrong-size one, or an entry the rig refuses, comes back as `INVALID: customParts[i]…` with nothing written. A missing field or one of the wrong type (a `tie` that is not two numbers, say) is refused by the schema itself, as the SDK's input validation error. The written model records what made it as `generator`: this server and the auto-rigger, each name@version, and the plugin named in the server's IKI_PLUGIN environment variable, if any; it is no input, but for the AI `models` you name.",
      inputSchema: {
        layers: LAYERS_INPUT,
        outputPath: z
          .string()
          .optional()
          .describe(
            "Output .iki path (resolved against cwd; parent dir must exist).",
          ),
        name: z
          .string()
          .optional()
          .describe("The character's name, the model's `name` (0.70.0 on)."),
        models: z
          .object({
            picture: z.string().optional().describe("What drew the picture."),
            layers: z
              .string()
              .optional()
              .describe("What split the picture into layers."),
            agent: z
              .string()
              .optional()
              .describe("You: the model doing the rigging."),
          })
          .strict()
          .optional()
          .describe(
            "The AI models behind the character, by their ids, written as the model's `generator.models` (0.70.0 on). Name only what you know, and leave out a step no AI model did.",
          ),
        meta: z
          .object({
            author: z.string().optional(),
            license: z.string().optional(),
            source: z.string().optional().describe("An http(s) address."),
            created: z.string().optional().describe("YYYY-MM-DD"),
          })
          .strict()
          .optional()
          .describe(
            "What the character's owner wants said about it to whoever gets the file (0.70.0 on). It is published with the model: pass only what the user asked to have in it, never a name or an address you came by otherwise.",
          ),
        ...OTHER_GENERATOR_INPUTS,
      },
    },
    async ({ models, ...args }) => {
      try {
        let generator: IkiGenerator;
        try {
          generator = toolGenerator();
        } catch (e) {
          if (!(e instanceof IkiFormatError)) throw e;
          return {
            content: [{ type: "text", text: `INVALID: ${e.message}` }],
            structuredContent: { ok: false, error: e.message },
          };
        }
        const r = await autoRigFromLayers({
          ...args,
          generator:
            models === undefined ? generator : { ...generator, models },
          // `.length(2)` makes each region span a pair, which its inferred
          // `number[]` cannot say.
          patches: args.patches as RigPatch[] | undefined,
          customParts: args.customParts as AutoRigCustomPartInput[] | undefined,
          // Each stop's `.length(2)` makes it a pair, which its inferred
          // `number[]` cannot say.
          bakes: args.bakes as RigBakes | undefined,
          // Each point's `.length(2)` makes it a pair, likewise.
          detailLayers: args.detailLayers,
          closedMouth: args.closedMouth as AutoRigInput["closedMouth"],
          // Each shoulder's `.length(2)` makes it a pair, likewise.
          drawnArms: args.drawnArms as AutoRigInput["drawnArms"],
        });
        const text = r.ok
          ? [
              r.path,
              formatRigPlanReport(r.rigPlan),
              ...formatDrawnArmReports(r.drawnArms ?? {}),
              ...(r.closedMouth === undefined
                ? []
                : [formatClosedMouthReport(r.closedMouth)]),
              ...(r.mouthInk === undefined
                ? []
                : [formatMouthInkReport(r.mouthInk)]),
              ...formatEyeSetReports(r.eyeSets ?? []),
              ...formatPatchReports(r.patches ?? []),
              ...formatFoldReport(r.folds, r.canvas),
              ...formatPhysicsReport(r.physics),
              ...formatHairSideReport(r.turn?.hairSide, r.canvas),
              ...formatCustomPartReports(r.customParts?.parts ?? []),
              ...formatBakeChecks(r.bakes ?? []),
              ...(r.customParts ? formatCustomGate(r.customParts.gate) : []),
            ].join("\n")
          : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "render_rig_plan_ladder",
    {
      description:
        "Rigs ONE `rigPlan` field (a `describe_rig_plan` path) at several values, renders the rigs side by side and prints what moved, so a value is picked from pictures and numbers instead of by guessing. Takes `auto_rig_from_layers`' generator inputs (the layers, `rigPlan`, `customParts`, `bakes`, `turnTargets`, `patches` and the rest) and no `outputPath`, `name`, `models` or `meta`: it never writes your model. Each value is rigged into `<outDir>/v<value>/model.iki` (`outDir` an existing directory under the working directory). `values` are any numbers inside the field's range, on its catalog step grid or off it; the current value (your `rigPlan` at the field, else the catalog default) is always added and is the baseline of every difference. Without `values` the ladder is the field's recommended span in catalog steps (an overview, not a ranking: an image model tells two clearly different pictures apart reliably and a whole ladder of near ones not). Two or three values make a side-by-side comparison. At least 2 values and at most 10, or 4 with `sweep: true`, else `INVALID: \u2026`. Poses are the field's own plus the halfway pose either side of its default (the turn fields: -30, -15, 15, 30 on ParamAngleX); a pose parameter the model does not declare is dropped. Needs a browser as `render_poses` does (Chrome, Edge or Chromium, or CHROME_PATH). A value takes about 2 to 2.4 s to rig and 1.1 to 1.4 s to render, and a sweep about 4 s more (9 on `nod.angle`), so a default call stays under the 60 s request timeout. Files: `<outDir>/sheet.png` (a row per value, a column per pose, the whole frame; a cell reads like `r2_AX_-30`: the row's place in the text's `values`, the current row in brackets, then the parameter's capitals and its value; the crop sheets label the value itself), `<outDir>/crops-<pose>.png` (that pose's moved region at every value, current one marked; none when no region), the per-value stills `<outDir>/v<value>/<pose>.png` and `<pose>-crop.png`, and with `sweep: true` (the turn sweep cropped to the region) `<outDir>/v<value>/turn/sheet.png` (`turn-nod/sheet.png` on `nod.angle`), whose directory is cleared first. Only the paths this call's text lists are this call's pictures. Text: `LADDER` header (field, current, values, recommended span, step, poses); `SHEET` and `CROP` paths and the `REGION` (or `NO REGION`: no sample moved over 0.5 px between the lowest and highest value, so no crops, and the values may rig the same picture on this character); one `VALUE` line per value (the field's effective value and its clamp, the turn's achieved readings and clamps or `turn none`, the fold offenders' count and the new ones against the current value, the model path and the sweep sheet); one `MOVED <part>` line per part that moved 0.05 px or more (per value: largest px, its rest point and pose, mean px: check it with `probe_rig` at that pose), a count of parts that did not, and an `UNMEASURED` line for parts with no rest point in both models (judge them on the pictures); with `customParts`, one `CUSTOM <id>` line per part (each value's tie and slide and gate verdict from that value's own rig) and with `bakes` a `BAKES` line: the bakes were applied unchanged at every value and not measured again per value, so a custom part's slide can read worse at values the bakes were not measured at. A refusal is `INVALID: \u2026` (an unknown field, a `rigPlan` the editor refuses, a value out of range, too few or too many values, a bad `outDir`, no browser, a value the rig refuses, a field a `turnTargets` cue fitted or projection overrides on this layer set); a rig whose custom gate threw, or a render that could not load a texture, is `LADDER STOPPED: \u2026`. Neither is an `isError`. No model call. Needs @ikijs/mcp 0.47.0.",
      inputSchema: {
        ...GENERATOR_INPUTS,
        field: z
          .string()
          .describe("A `describe_rig_plan` path, e.g. `hair.crown`."),
        values: z
          .array(z.number())
          .optional()
          .describe(
            "The values to rig, any inside the field's range; the current value is added. Default: the recommended span in catalog steps.",
          ),
        outDir: z
          .string()
          .describe(
            "An existing directory under the working directory; the models, stills and sheets are written into it.",
          ),
        sweep: z
          .boolean()
          .optional()
          .describe(
            "Also render each value's turn sweep cropped to the moved region (`turn-nod` for `nod.angle`; about 4 s more a value, 9 for the nod; at most 4 values). Default false.",
          ),
      },
    },
    async (args) => {
      try {
        let generator: IkiGenerator;
        try {
          generator = toolGenerator();
        } catch (e) {
          if (!(e instanceof IkiFormatError)) throw e;
          return {
            content: [{ type: "text", text: `INVALID: ${e.message}` }],
            structuredContent: { ok: false, error: e.message, kind: "refusal" },
          };
        }
        const r = await renderRigPlanLadder({
          ...args,
          generator,
          patches: args.patches as RigPatch[] | undefined,
          customParts: args.customParts as AutoRigCustomPartInput[] | undefined,
          bakes: args.bakes as RigBakes | undefined,
          detailLayers: args.detailLayers,
          closedMouth: args.closedMouth as AutoRigInput["closedMouth"],
          drawnArms: args.drawnArms as AutoRigInput["drawnArms"],
        });
        const text = r.ok
          ? r.report
          : r.kind === "refusal"
            ? `INVALID: ${r.error}`
            : r.error;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "compose_layers_from_parts",
    {
      description:
        "Composes AI-generated part PNGs into canvas-aligned, role-named PNG layers on disk, ready for auto_rig_from_layers (the eyewhite split, alpha-trim/white-key, and placement pipeline the character-generation skill needs), with the same geometry report measure_layers returns standalone included inline. face, eyewhite, iris, brow, hair_front are required, with mouth.png — or the lip set's mouth_keyed.png (the open mouth, its inside painted flat #00FF00) + mouth_interior.png (the cavity, teeth and tongue alone), which the composer keys and splits into mouth_inner / lip_lower / lip_upper on one frame so auto_rig_from_layers folds the mouth open like the eyelid, the interior's light paint (luma 100 and over) written as mouth_tongue and mouth_teeth on the same frame, riding the opening's bottom and the upper line and clipped to the cavity (listed in `skipped` when the interior has none); the two routes cannot be mixed, one keyed file without the other is refused, and a key that fails (no green, green outside the opening, an outline not closed round it, more than one opening, no skin under the opening, an interior that is only lips, or one drawn opaque on a non-white or noisy ground) is refused naming the regeneration; with the lip set neither mouth nor mouth_open is written, preview.png shows the mouth closed, as the rig draws the rest pose, and the result's `detailLayers` lists the lip layers' crops at twice the pixels (`detail/<role>.png`, no role layers), for auto_rig_from_layers' `detailLayers` as it is, so the mouth stays clean where the face is shown large (none when the keyed drawing is under twice the layers' width, or its outline has a break that shows only at that size). hair_back, body, mouth_open (legacy route only), blush (one blush.png makes the blush_L/blush_R pair), hair_side (one hair_side.png makes the hair_side_L/hair_side_R pair) and nose are optional — without a nose layer the head still turns on the rig's default profile, but it has no nose to lead the turn, and `auto_rig_from_layers` fits no turn to the art (`turnTargets` is inert, no `turn` report). The hair_side.png is the front side lock on the screen LEFT, hanging beside the ear with its root at the image's top: hair_side_R is as drawn and hair_side_L mirrored, both drawn over the face, brows and lashes and under hair_front, and without the file both are listed in `skipped`. One arm.png — the arm on the screen LEFT, drawn hanging with its shoulder at the top — makes both arms of a full body: arm_R takes it as drawn and arm_L mirrored. The arms are opt-in: without arm.png the compose is a bust's and `skipped` never lists them. arm.png needs body.png, and each arm is hung on the body's shoulder by default (see `layout`). One forearm_pose.png — the arm's forearm raised, on the screen LEFT, standing up from its elbow with the hand at the top — makes both pose forearms (forearm_pose_R as drawn, forearm_pose_L mirrored): each is scaled so its elbow end is as wide as its arm's elbow run and pinned on that arm's elbow (see `layout`), and it needs arm.png. With one, preview-pose.png shows the switch at 1 as the rig draws it (the hanging forearms hidden below the elbow, the pose forearms over everything) while preview.png stays the rest pose; without one it is removed. The inline report carries the full-body checks too: a body whose feet a tall canvas's bottom cuts off, an arm without a body, an arm whose shoulder cap does not reach under the torso's edge (with both readings — a neck, or shoulders over a wider garment — when its pivot row is much narrower than the body below it), and a pose forearm without its arm or off its arm's elbow in pivot, width or length. A nose whose dense core is a speck — under a quarter of its trimmed part's width or height, such as a lone nostril mark or highlight — is sized and placed whole, and the inline report warns of it. A light mark drawn detached above the eye white, such as a double-eyelid crease, is dropped from the sclera (the iris's clip); dark strokes there stay lash ink. The eyewhite's dark lower lid — its line and lashes — becomes lash_lower_L/lash_lower_R, drawn over the iris; a white with none writes none and lists them in `skipped`.",
      inputSchema: {
        partsDir: z
          .string()
          .describe(
            "Directory of the source part PNGs (resolved against cwd).",
          ),
        outDir: z
          .string()
          .describe(
            "Existing directory to write the role layer PNGs + preview.png (and preview-pose.png when there is a forearm_pose.png) into (resolved against cwd; must already exist; confined to the working directory). Reused across runs: a role this run does not write — one it skips, or an arm or pose forearm once arm.png or forearm_pose.png is gone, preview-pose.png included — has its stale PNG from an earlier run deleted.",
          ),
        layout: z
          .record(
            z.string(),
            z
              .object({
                cx: z.number(),
                cy: z.number(),
                w: z.number(),
                h: z.number(),
              })
              .partial(),
          )
          .optional()
          .describe(
            "Per-role override merged over the built-in defaults, keyed by role — hair_back, body, arm_L, arm_R, face, blush_L, blush_R, nose, mouth, mouth_open, mouth_inner, eye_L, eye_R, iris_L, iris_R, lash_L, lash_R, brow_L, brow_R, hair_side_L, hair_side_R, hair_front, forearm_pose_L, forearm_pose_R — e.g. `{ eye_L: { cx: 660 } }`. `w` is an integer in 1..1100 (the canvas width) and `h` in 1..canvasHeight; omit `h` to keep the part's own aspect, set it to stretch. The defaults of the face's features — blush, nose, mouth, mouth_open, mouth_inner, eyes, irises, lashes, brows, side locks — are proportions of the face: an override of face.cx, face.cy or face.w carries them with it (scaled by the width; face.h stretches the face alone), while a feature's own override names canvas px. The nose is sized and placed by its dense core (its pixels at alpha >= 128, the drawing inside a soft nose's feather), not its whole part: `w`/`h` size the core, `cx` centres it, and a set `cy` centres its rows. A nose whose core is a speck — under a quarter of the trimmed part's width or height, such as a lone nostril mark or highlight — is sized and placed whole instead, and the report warns of it. Its `cy` defaults to unset, which lands the core's bottom row (the tip) 0.66 of the way from the eye row down to the mouth's, so the nose follows a retuned eye or mouth row. eye_L/lash_L and eye_R/lash_R are cut from one eyewhite into one frame, so each pair must land on the same frame — a pair set to land apart is rejected. lash_lower_L/lash_lower_R are cut from it too and have no key: they land on their eye's frame. mouth_inner is the lip set's one frame (mouth_open's place by default; lip_lower, lip_upper, mouth_tongue and mouth_teeth have no key and land on it, so a retune moves them together), and with the lip set the nose's tip rule reads layout.mouth_inner.cy. arm_L/arm_R have no cx/cy/w defaults: an unset `w` is 0.4 of the placed body's width, and an unset `cx` or `cy` hangs the arm's shoulder pivot — the one auto_rig_from_layers turns it about — on the body box's shoulder corner on that axis: its left edge for arm_R, its right edge for arm_L, 0.12 of its height under its top. A set one centres the arm as for every other role. forearm_pose_L/forearm_pose_R have no cx/cy/w defaults either: an unset `w` scales the forearm so its elbow end (the shoulder rule run from its bottom) is as wide as the placed arm's elbow run, and an unset `cx` or `cy` pins that elbow end's pivot on the arm's elbow — the one auto_rig_from_layers hangs it from.",
          ),
        mirrorParts: z
          .array(z.string())
          .optional()
          .describe(
            "Part files to flip left-right as they are read, e.g. `[\"eyewhite.png\"]`. The composer reads eyewhite.png as the eye on the screen LEFT (lash wing at the image's left end, lash-free tear duct at its right), brow.png as the brow on the screen RIGHT (thick head at the image's left end, tail at its right), blush.png as the blush on the screen LEFT (outer end, toward the face's edge, at the image's left end, inner end at its right), hair_side.png as the front side lock on the screen LEFT (hanging, its root at the image's top), arm.png as the arm on the screen LEFT (the character's right, hanging, its shoulder at the image's top), and forearm_pose.png as the raised forearm on the screen LEFT (standing up from its elbow, the hand at the image's top, the thumb toward the body at the image's right); a part drawn the other way round is fixed here for free. It flips the source, so every role cut from it flips together and an eye's sclera and lash stay in one frame.",
          ),
        canvasHeight: z
          .number()
          .optional()
          .describe(
            "The canvas's height in px: an even integer in 1100..4096, default 1100 (a square bust canvas; at 1100 every output is byte-identical to leaving it out). The width stays 1100. The canvas grows downward: every default and every override keeps its canvas px from the top-left, so the head lands where it does on a bust and a full body gets room below. An odd height is refused — model space is centred on the canvas, so it would put the head on a half pixel — and it is checked before any part decodes.",
          ),
      },
    },
    async (args) => {
      try {
        const r = await composeLayersFromParts(args);
        const text = r.ok
          ? [
              ...r.layers.map((l) => l.path),
              formatMeasureReport({ ...r.measure, layersDir: r.outDir }),
            ].join("\n")
          : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "measure_layers",
    {
      description:
        "Reports read-only geometry checks over an already-composed layers directory — the same checks compose_layers_from_parts returns inline (iris ratio/offset, eye aspect, cropped/cut edges, a nose whose dense core is a speck of its crop, missing optional roles, a body whose feet a tall canvas's bottom cuts off, an arm without a body, an arm whose shoulder cap does not reach under the torso's edge on its shoulder pivot's row (with both readings — a neck, or shoulders over a wider garment — when that row is much narrower than the body below it), a pose forearm without its arm or whose elbow end is off its arm's elbow in pivot, width or length, a front side lock without hair_front, one whose top row shows past the bangs at rest, one covering the eye white's outer corner at rest, one whose lean on the turn away from it would bare columns neither hair_back nor the face or an ear's own layer paints, a hair_side.png drawing two locks, and the lip set: a partial one or one beside mouth/mouth_open, the fold's contract per column of the opening, an opening too narrow or short, a line too thin, green left, an interior with holes, and of mouth_tongue/mouth_teeth: one with no lip set, one on another canvas, one whose box leaves mouth_inner's — with the opening's size and the MouthOpen below which no slit shows). Every preview*.png is skipped. Use to re-check a layers dir without recomposing. Its nose check reads the composed file against its crop, which is what auto_rig_from_layers acts on. Compose's inline report does the same unless the composer found the source part's core a speck, which it reports instead — so a speck that resampling erased from the layer shows there and not here.",
      inputSchema: {
        layersDir: z
          .string()
          .describe(
            "Directory of role-named layer PNGs (resolved against cwd).",
          ),
      },
    },
    async ({ layersDir }) => {
      try {
        const r = await measureLayers({ layersDir });
        const text = r.ok ? formatMeasureReport(r) : `INVALID: ${r.error}`;
        // Spread into a fresh object: MeasureResult's ok:true arm is an
        // intersection with the MeasureReport interface, which TS won't accept
        // directly against the SDK's `Record<string, unknown>` structuredContent
        // — spreading drops that nominal interface identity, same value.
        return {
          content: [{ type: "text", text }],
          structuredContent: { ...r },
        };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "measure_turn_reference",
    {
      description:
        "Measures how far a head turns between two images of the same character — a front view and a turned one, at the SAME scale — as three ratios, so a rigged turn can be compared to a reference turn (or to an earlier rig) without registering the images: farEyeRatio (turned far/near iris width over the same ratio at rest), eyeShift (how far the eye pair slides across the head, in units of the FRONT head half-width; NEGATIVE = toward the image's left), silhouetteRatio (head half-width, turned over front). The ratios divide out crop and position, not scale, so the pair must already share framing and head size; since a yaw never changes iris height, a pair whose mean iris height differs by more than 10% is refused instead of measured as a turn. Reads engine renders (transparent backdrop) and opaque reference art alike. A pair that shows a custom part crossing the eye row reads a wider head than the rig fits to, so measure a pair drawn without the custom parts.",
      inputSchema: {
        front: z
          .string()
          .describe("Front-facing PNG file path (resolved against cwd)."),
        turned: z
          .string()
          .describe("The same character turned, as a PNG file path."),
        iris: z
          .object({
            hueMin: z.number().min(0).max(360),
            hueMax: z.number().min(0).max(360),
            satMin: z.number().min(0).max(1),
          })
          .partial()
          .optional()
          .describe(
            "Iris colour window override merged over the violet default (hue 230..300, sat > 0.22) — set it for a character whose eyes are another colour.",
          ),
        debugDir: z
          .string()
          .optional()
          .describe(
            "Existing directory (resolved against cwd; confined to the working directory) to write `front-<name>.debug.png` / `turned-<name>.debug.png` overlays into, with the iris boxes and head edges drawn.",
          ),
      },
    },
    async (args) => {
      try {
        const r = await measureTurnReference(args);
        const text = r.ok ? formatTurnReport(r) : `INVALID: ${r.error}`;
        // Spread into a fresh object: the ok:true arm is an intersection with
        // the TurnMeasurement interface, which TS won't accept directly against
        // the SDK's Record<string, unknown> structuredContent.
        return {
          content: [{ type: "text", text }],
          structuredContent: { ...r },
        };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "render_poses",
    {
      description:
        "Renders a rigged .iki into the pose PNGs an agent checks, with the real engine, through the installed Chrome, Edge or Chromium run headless (set CHROME_PATH to pick one). The model decides the set: a bust gets 560x560 shots (rest, turns, nod, blinks, gaze, combined — ParamAngleX/Y/Z all at 30 — and stress: ParamAngleX/Y/Z all at -30, ParamMouthOpenY 1, both eyes at 0.5, the brows at opposite extremes (ParamBrowLY -1, ParamBrowRY 1, ParamBrowLAngle 1, ParamBrowRAngle -1) and each body angle the model declares at -10); a mouth adds 720x480 mouth crops; a full body (taller than wide) adds the full-canvas body, arm and elbow poses on a 1400-wide canvas, and a model with a pose forearm adds the full-pose-* shots. Given `poses` (see its field), the standard set is not rendered: only those poses are, each crop clamped to the model's canvas. Writes <pose>.png files into outDir, overwriting same-named files in place; returns the written paths one per line, then the model's fold report (the result's `folds`), checked by the engine over its own pose set plus any `poses`, each of which a `FOLD` line names by its settings, not its PNG name: a `FOLD` line per warp deformer or mesh part that flips (ratio <= 0) or collapses (under 0.1) at some pose — its cell or triangle, the ratio of its area there to at rest, the pose as its parameter settings (`rest` for none) and where it rests, in model space and in model px from the top-left (the layer PNGs' own pixels, not a render's) — or `FOLDS: none over N poses`, then a `FOLDS expected:` line naming the closures the rig draws on purpose (an eye shut, a mouth shut, pursed or half open), each by part id, ratio and the parameter that shuts it. Report-only: a fold never fails the render. The `PHYSICS` lines follow the fold report (the result's `physics`), one per physics rig output of the model's own rigs — `poses` do not enter it — reading ok, frozen or unstable with the step and idle amplitudes, or `PHYSICS: no rigs`; report-only too. Given `sweep`, also renders an eased turn of the head (see its field) and prints its paths and `SWEEP` lines (and, with `sweeps`, the turn-and-nod box). `background` paints a colour under every image. Fails with INVALID when no browser is found or an input is refused; a browser that cannot start is a tool error.",
      inputSchema: {
        modelPath: z
          .string()
          .describe(
            "Rigged .iki file path (resolved against cwd; must sit under the working directory).",
          ),
        outDir: z
          .string()
          .describe(
            "Existing directory to write the pose PNGs into (resolved against cwd; must already exist; confined to the working directory).",
          ),
        poses: z
          .array(
            z.object({
              name: z.string(),
              values: z.record(z.string(), z.number()),
              crop: z
                .object({
                  x: z.number(),
                  y: z.number(),
                  w: z.number(),
                  h: z.number(),
                })
                .optional(),
            }),
          )
          .optional()
          .describe(
            "Caller-named poses rendered INSTEAD of the standard set, each `{ name, values, crop? }`, in order. `name` becomes `<outDir>/<name>.png` and the result's pose name: letters, digits, `_`, `.` and `-` only, unique in the list ignoring case. `values` are parameter settings (every other parameter at its default; an id the model lacks is ignored). `crop` `{ x, y, w, h }` is a rectangle in model px from the top-left — the frame of describe_iki's boxes and of the `FOLD` lines — clamped to the model's canvas, then drawn 720 px wide at its own aspect; without one a pose is framed as the standard shots (560x560, the middle square on a full body). Each pose is also added to the fold sweep, after the engine's own poses. An empty list, a bad or repeated name, a non-finite value, or a crop that misses the canvas or would draw under 1 or over 8192 px tall comes back as `INVALID: poses…` and nothing is rendered.",
          ),
        sweep: z
          .object({
            name: z.string(),
            preset: z.literal("turn"),
            crop: z
              .object({
                x: z.number(),
                y: z.number(),
                w: z.number(),
                h: z.number(),
              })
              .optional(),
          })
          .optional()
          .describe(
            "A turn sweep rendered IN ADDITION to the poses, `{ name, preset: \"turn\", crop? }`: an eased `ParamAngleX` turn (0 to -30 to +30 to 0 over 3 s, sinusoidal) at 30 fps on a 60 Hz physics clock, with the hair physics running and the idle off, every other parameter at its default. `crop` is a rectangle in model px as a pose's, fixed for every frame; without one the frames are framed as the standard shots. Written into `<outDir>/<name>/` (created; `name` starts with a letter or digit, then letters, digits, `_`, `.`, `-`): `fNNN.png` (90 frames), `manifest.json` (each frame's time, angle and effective values), `sheet.png` (nine frames of the -30 to +30 leg, labelled with angle and time, at most 2000 px a side), `kymograph.png` (the eye row of every frame stacked over time), `index.html` (a flipbook to open from disk; add `?b=<relative dir of another sweep>` for two side by side). The text then lists the paths and, after the `PHYSICS` lines, a `SWEEP turn` line per landmark (eyes, nose) from the engine's geometry: amplitude in face widths, the kink of x and of the eye width through angle 0, the lead over the local face plate at each end, and the pop — report-only, like `FOLD` and `PHYSICS`. `sweeps` renders more sweeps beside this one. The `SWEEP nod` and `SWEEP corner` lines follow the `SWEEP turn` ones.",
          ),
        sweeps: z
          .array(
            z.object({
              name: z.string(),
              preset: z.enum(SWEEP_PRESETS),
              crop: z
                .object({
                  x: z.number(),
                  y: z.number(),
                  w: z.number(),
                  h: z.number(),
                })
                .optional(),
            }),
          )
          .optional()
          .describe(
            "More sweeps rendered after `sweep`, each `{ name, preset, crop? }` into its own `<outDir>/<name>/` (files and `crop` as `sweep`'s). Names are distinct from `sweep`'s and from each other's ignoring case, and presets are distinct (at most one of each). `turn` is `sweep`'s. `roll` is the same eased curve on `ParamAngleZ` (0 to -30 to +30 to 0 over 3 s, 90 frames, physics running, idle off); its `sheet.png` is the nine frames nearest the turn sheet's angles on the -30 to +30 leg, labelled with the angle (Z) and time, and it has no kymograph (the eye row moves with the roll). `turn-nod` is the box (0,0) -> (0,-30) -> (-30,-30) -> (-30,+30) -> (+30,+30) -> (+30,-30) -> (0,-30) -> (0,0) of `ParamAngleX` x `ParamAngleY`, each leg eased, 6 s, 180 frames; its `sheet.png` is a 3 x 3 grid BY ANGLE (columns AngleX -30/0/+30, rows AngleY +30/0/-30, rest in the centre, cells labelled X, Y and t) and it has no kymograph. `manifest.json` is version 2 (`parameters`, and per frame `t` and `values`). A sweep dir's earlier frames, sheet, kymograph, manifest and flipbook are cleared first. An empty list, a repeated name or preset, or a bad crop comes back as `INVALID: sweeps...`. A server before 0.32.0 strips `sweeps` and renders the rest. The `SWEEP nod` lines (the eye-pair and iris-pair gap range and the mouth width range along the nod at each turn, in face widths) and `SWEEP corner` lines (the additivity residual per landmark at the four corners, the rest term included; 0 on an additive rig) print once per call whenever `sweep` or `sweeps` was asked for, report-only like `FOLD` and `PHYSICS`. A `roll` adds no `SWEEP` line of its own and changes none: they are read from the model. `roll` needs @ikijs/mcp 0.34.0; an older server refuses it as an input validation error.",
          ),
        hideParts: z
          .array(z.string())
          .optional()
          .describe(
            "Part ids left out of the drawn frames (poses and sweeps); the fold, physics and sweep reports still read the whole model. Use it to render a character without its custom parts, so `measure_turn_reference` reads the rig's own head (a custom part crossing the eye row widens the head it measures, as it does on a drawn reference). An id the model lacks, or one that is the clip mask of a part that stays, or one a part that stays names in its `occlusion.by` (hide that part too), comes back as `INVALID: hideParts[i] …` and nothing is rendered. Needs @ikijs/mcp 0.34.0; an older server drops the field and draws every part.",
          ),
        background: z
          .string()
          .optional()
          .describe(
            "A hex colour, `#RGB` or `#RRGGBB` (any case), painted under every image written: the pose PNGs and the sweep frames, hence the sheet's cells and the kymograph (the sheet's own grey ground and labels stay). Default: none, transparent as before. Use it to look at the model on a dark page, where a light rim on a layer's edge shows up. Such renders are for looking at: a render with a background has no transparent pixel, so `measure_turn_reference` would read it as keyed reference art, and the turn pair given to it must be rendered without one. A malformed string comes back as `INVALID: background …` and nothing is rendered (a value that is not a string is refused by the tool's input schema). Needs @ikijs/mcp 0.42.0; an older server drops the field and renders on transparency.",
          ),
      },
    },
    async (args) => {
      try {
        const r = await renderPoses(args);
        const text = r.ok
          ? [
              ...r.poses.map((p) => p.path),
              ...[...(r.sweep ? [r.sweep] : []), ...(r.sweeps ?? [])].flatMap(
                (w) => [
                  w.dir,
                  w.sheet,
                  ...(w.kymograph ? [w.kymograph] : []),
                  w.flipbook,
                  w.manifest,
                ],
              ),
              ...formatFoldReport(r.folds, r.modelCanvas),
              ...formatPhysicsReport(r.physics),
              ...((r.sweep ?? r.sweeps?.[0])
                ? [
                    ...formatSweepReport((r.sweep ?? r.sweeps![0]).report),
                    ...formatNodReport((r.sweep ?? r.sweeps![0]).nod),
                  ]
                : []),
            ].join("\n")
          : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "probe_rig",
    {
      description:
        "Measures a rigged .iki without rendering it, through the engine's own landing. Each query is one of: `paint` (the opaque runs, alpha 128 and over, of a layer PNG, per canvas row, as `{ y0, rows }` with `[x0, x1)` runs; read from the PNG you give, not the atlas, so a quantized model reads the same, and the PNG must be the model's canvas size), `land` (where each canvas-px point of a part lands in a pose) or `displacement` (the landing minus the point). The frame is canvas px, origin top-left, x right, y down — the frame of the layer PNGs and describe_iki's boxes. A point is `[x, y]` and must lie on the part at rest, inside one of its mesh triangles (a part without a mesh, its unit quad); its landing is then found by barycentric interpolation inside that triangle. A point outside the part's mesh comes back as `null`, never an extrapolation. `pose` is parameter settings: every parameter it does not name is at its default, a value outside the parameter's range is clamped as the player does, and an id the model does not declare or a non-finite value is refused. The text is the results as JSON, one entry per query in order. With `outputPath` (a `.probe.json` under the working directory, its folder existing) the results are written there as the same JSON and the text is the path and one line per query, so a part's paint stays out of your context for a rigging program to read. A query's refusal comes back as `INVALID: queries[i].<field> …`, any refusal writes nothing.",
      inputSchema: {
        modelPath: z
          .string()
          .describe(
            "Rigged .iki file path (resolved against cwd; must sit under the working directory).",
          ),
        queries: z
          .array(
            z.discriminatedUnion("op", [
              z.object({
                op: z.literal("paint"),
                path: z
                  .string()
                  .describe(
                    "Canvas-sized layer PNG (resolved against cwd), the drawing the part was built from.",
                  ),
              }),
              z.object({
                op: z.enum(["land", "displacement"]),
                part: z.string().describe("A part id of the model."),
                points: z
                  .array(z.array(z.number()).length(2))
                  .describe(
                    "Canvas-px points `[x, y]`, at most 5000, each on the part at rest.",
                  ),
                pose: z
                  .record(z.string(), z.number())
                  .optional()
                  .describe(
                    "Parameter id to value; the others stay at their defaults.",
                  ),
              }),
            ]),
          )
          .describe("The queries, answered in order; at most 64 per call."),
        outputPath: z
          .string()
          .optional()
          .describe(
            "A path ending in `.probe.json` (resolved against cwd, under it; its folder must exist) to write the results to.",
          ),
      },
    },
    async (args) => {
      try {
        // `points` is a plain number array in the schema (no tuple, see the
        // patches'); probeRig checks each is a [x, y] pair.
        const r = await probeRig(args as ProbeInput);
        const text = !r.ok
          ? `INVALID: ${r.error}`
          : "results" in r
            ? JSON.stringify(r.results)
            : [r.outputPath, ...r.lines].join("\n");
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "view_illustration_grid",
    {
      description:
        "Writes a PNG of one finished character picture (PNG, JPEG or WebP) for reading coordinates off it: the picture scaled to the 1100 px wide layer canvas (height by its aspect, Lanczos), the same canvas the in-place cut works on, cropped, zoomed by an integer factor nearest-neighbour so the pixels stay readable, with a grid line every `step` canvas px labelled along the top and left edges. FRAME: canvas px, origin top-left, x right, y down; a line labelled v sits on the left (top) edge of canvas pixel v, and a landmark coordinate v names that pixel, drawn through its centre. A picture is turned upright by its EXIF orientation first. The picture is shown as given, its backdrop included; only real transparency shows the view's green. With `landmarks`, each shape in it is drawn over the picture, in its key's colour between a dark and a light stroke so it reads over any paint, and labelled with its key path (`eyes.L.iris`, `skinSeeds[2]`): a 4-number array is a box `[x0, y0, x1, y1]`, `{ cx, cy, rx, ry }` an ellipse, a list of `[x, y]` a polyline (closed under `frontHair`, `skull`, `polygon`, `bodyOnly` and `sideHair`), a lone `[x, y]` or a list under a key ending in `Seeds` or anywhere under `samples` point markers; anything else is walked into or skipped, never refused. Defaults: the whole canvas, zoom 1, step 50. With `grid: false`, `outputWidth` writes the crop resampled (Lanczos3) to that width from the picture's own pixels instead of the canvas's, to hand an image model more pixels than the canvas has. Returns the written path, the crop used (whole pixels, clamped to the canvas), zoom, step, `outputWidth` and `outputHeight` when given and the canvas size. A zoom outside 1..8 or not an integer, a step under 5 or not an integer, an `outputWidth` outside 16..4096, not an integer, without `grid: false` or with a zoom other than 1, or giving an output over 16,777,216 px, a crop with no size or missing the canvas, a view over 16,777,216 px, an output path not ending in `.png` or outside the working directory (its folder must exist), a missing, unsupported or corrupt picture, or one over 16,777,216 px or whose canvas would be over 4096 px tall comes back as `INVALID: …` and nothing is written.",
      inputSchema: {
        imagePath: z
          .string()
          .describe("The picture (PNG, JPEG or WebP; resolved against cwd)."),
        outputPath: z
          .string()
          .describe(
            "A `.png` path (resolved against cwd, under it; its folder must exist). Overwritten if present.",
          ),
        crop: z
          .object({
            x: z.number(),
            y: z.number(),
            w: z.number(),
            h: z.number(),
          })
          .optional()
          .describe(
            "The rectangle to show, in canvas px; clamped to the canvas. The whole canvas when omitted.",
          ),
        zoom: z
          .number()
          .optional()
          .describe(
            "Output px per canvas px, an integer 1..8; 1 when omitted.",
          ),
        step: z
          .number()
          .optional()
          .describe(
            "Grid spacing in canvas px, an integer of at least 5; 50 when omitted.",
          ),
        landmarks: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "Shapes to draw over the picture, by shape (see the description); unknown shapes are skipped. Refused with `grid: false`.",
          ),
        grid: z
          .boolean()
          .optional()
          .describe(
            "False writes the crop alone, as the picture is (a transparent part over the view's backdrop): no grid lines, labels or landmarks. It is the crop to hand an image model for `lift_eye_set`. True when omitted.",
          ),
        outputWidth: z
          .number()
          .optional()
          .describe(
            "Only with `grid: false` and zoom 1: write the crop resampled (Lanczos3) to this width, an integer 16..4096, its height by the crop's aspect, from the picture's own pixels rather than the canvas's. `crop` in the result is still canvas px, and is what `cut_layers_from_illustration`'s `faceFeatures.crop` takes.",
          ),
      },
    },
    async (args) => {
      try {
        const r = await viewIllustrationGrid(args);
        const text = r.ok
          ? `${r.path}\ncrop ${r.crop.x},${r.crop.y} ${r.crop.w}x${r.crop.h} on the ${r.canvas.width}x${r.canvas.height} canvas, zoom ${r.zoom}, step ${r.step}${r.outputWidth === undefined ? "" : `, written ${r.outputWidth}x${r.outputHeight}`}`
          : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "cut_layers_from_illustration",
    {
      description:
        "Cuts ONE finished front-facing character picture (PNG, JPEG or WebP) into in-place role layers for auto_rig_from_layers, from landmarks you read off `view_illustration_grid` (no ML: every part is found from your landmarks and colour samples). The picture is scaled to the 1100 px wide layer canvas (height by its aspect), the canvas `view_illustration_grid` shows; a transparent picture is used as is (`keyedFrom` takes a green rim out of one keyed elsewhere), an opaque one has its flat backdrop keyed from the border's colour (a border that is not one flat colour is refused), a green screen's spill with it. FRAME: canvas px, origin top-left, x right, y down; a coordinate names a pixel; `L` is the character's left, the viewer's right (but `mouth.cornerL` is the viewer's left end). Writes into `outputDir`, every layer a canvas-sized PNG with the paint where the picture has it: hair_back, body, arm_L/arm_R (only with a `decomposition` that has an `arms` entry), ear_L/ear_R (likewise an `ears` entry; the ears are on the face otherwise), face, nose, mouth, eye_L/eye_R (the sclera), iris_L/iris_R, lash_lower_L/lash_lower_R, lash_L/lash_R, crease_L/crease_R (only with `faceFeatures`), brow_L/brow_R, hair_side_L/hair_side_R (a side lock per `sideHair` polygon) and hair_front; a feature that is not found writes no layer, and a role this cut does not write is removed if an earlier run left it. Each custom part is `custom/<id>.png`, never a role layer: pass it as one of auto_rig_from_layers' `customParts`, tied at its `tie` and drawn after its `after`. preview-labels.png (the labels over the picture) and preview-landmarks.png (the landmarks over it) are for looking at. What a layer hides when the rig moves it (the forehead under the bangs, the hair behind the face, the neck behind the chin, the skin under each feature, what a side lock covers) is filled from the paint around it. With `mouthKeyed` + `mouthInterior` the lip set (mouth_inner, lip_lower, lip_upper, and mouth_teeth / mouth_tongue when the interior has light paint) is written instead of `mouth`, scaled uniformly and centred on the drawn corners, not turned. With `decomposition` (an image model's layers of this picture) hair_back, body, face, hair_front and the custom parts take the picture's own pixels where they are the visible layer, the decomposition's where another layer hides them, and the cut's own fill where the decomposition drew nothing. With `faceFeatures` (an image model's brows, eye whites, irises, lashes and lid creases drawn from an enlarged crop of the face, 0.51.0 on) those layers replace the landmark cut's eye and brow layers when every check on them passes, all together or not at all, over the face's own skin; the nose and the mouth stay the landmarks'. Text result, in order: the written files one per line; `CHECK <id>: pass|WARN|FAIL <value> (limit <limit>) <hint>` per check; `MEASURE:` lines, measure_layers' checks a cut can act on; with `keepDrawnLine`, `MOUTHLINE: …` and `CLOSEDMOUTH {…}` (auto_rig_from_layers' `closedMouth` as it is); with the lip set, `DETAILLAYERS […]` (auto_rig_from_layers' `detailLayers` as it is: the lip layers' crops at twice the pixels, `detail/<role>.png`, no role layers; none when the keyed drawing is under twice the layers' width, or its outline has a break that shows only at that size); with `decomposition`, `DECOMPOSITION …` lines (where the layers were registered, what each layer took from where, and `DECOMPOSITION mark cleared: <layers>` when the star the Gemini web app stamps at the bottom right was cleared off a layer); with `faceFeatures`, `FACEFEATURES …` lines (the registration, then `used`, `used on the caller's word, although: <check> (<rule>)` or `not used, the landmark cut's eyes and brows stand: <checks>`, `accept not needed: <parts>`, for a used set the whites' shift and the `lashCorner` pixels moved, and `mark cleared: <parts>` as above); with an `arms` entry, `DRAWNARMS {…}` (auto_rig_from_layers' `drawnArms` as it is); last `CUT pass` or `CUT FAIL: <failed check ids>`. READING THE CHECKS: each hint names the landmark to move and often by how much; move it and cut again. Only `stack` (the layers stacked against the picture), `seeds` (a seed or sample on the wrong paint), `opening.L|R` (an eye box that clips the eye) and `mouth` (nothing drawn in its box) can fail the cut; every other check is a WARN that deserves a look at the place it names and may be the picture itself (`fills.*` under heavy bangs, `pockets` between strands); a `decomposition.*` one is about the layers passed in, or an arm's shoulder landmark; the `faceFeatures.*` ones (the registration, the six parts, and `faceFeatures.stack`, the layers' own share off the picture, recorded with no limit) never fail the cut, they decide whether the layers are used. A hint reads paint, not intent: look at preview-labels.png and the layer before obeying one. A refusal writes nothing and comes back as `INVALID: …`, naming the field: `landmarks.<path>`, `decomposition.<path>`, `faceFeatures.<path>`, or the file or option at fault (one lip-set file without the other, an output dir missing or outside the working directory). `INVALID: write: … the cut stopped part-way …` is the exception: `outputDir` then holds a mix of two cuts until the cut is run again. Limits: a picture of 16,777,216 px, a canvas 4096 px tall, 2000 points a landmark list, 32 samples a class, 16 custom parts, 16 bodyOnly polygons.",
      inputSchema: {
        imagePath: z
          .string()
          .describe(
            "The finished picture (PNG, JPEG or WebP; resolved against cwd).",
          ),
        outputDir: z
          .string()
          .describe(
            "Existing directory to write the layers into (resolved against cwd; confined to the working directory). Reused across rounds: same-named files are overwritten.",
          ),
        landmarks: z
          .object({
            samples: z
              .unknown()
              .optional()
              .describe(
                "Required. `{ hair: { base, shadow?, highlight? }, skin: { base, shadow? } }`, each a list of PTS (base 1 or more): points on flat patches of each tone. A pixel is hair or skin by which set it is nearer in colour; a sample on a line or on the other class's paint moves that paint across the whole picture. At most 32 points per class.",
              ),
            eyes: z
              .unknown()
              .optional()
              .describe(
                "Required. `{ L, R }`, each `{ box: [x0, y0, x1, y1], iris: { cx, cy, rx, ry } }`: `box` the whole drawn eye, lashes included (inclusive corners; one that clips the eye fails `opening`), `iris` the drawn disc as an ellipse, its centre inside the box (one wider than the disc pulls white or lash into the iris). L is the character's left eye, on the viewer's right.",
              ),
            brows: z
              .unknown()
              .optional()
              .describe(
                "Optional, each side optional: `{ L?, R? }`, each `{ line, halfWidth?, tailHalfWidth? }`: `line` the brow's centreline as PTS, tail first, 2 or more; `halfWidth` the band's half-width (8 when omitted), `tailHalfWidth` at the tail (5). A brow left out stays painted on the face; a brow drawn through the bangs passes under the strand.",
              ),
            nose: z
              .unknown()
              .optional()
              .describe(
                "Optional: `{ box: [x0, y0, x1, y1] }` around the drawn nose; left out, the nose stays on the face.",
              ),
            mouth: z
              .unknown()
              .optional()
              .describe(
                "Required: `{ box: [x0, y0, x1, y1], cornerL: [x, y], cornerR: [x, y] }`: `box` the whole drawn mouth, `cornerL` the VIEWER's left end of the mouth line and `cornerR` its right end (cornerL's x the smaller), both inside the box. A lip set's corners land on them.",
              ),
            frontHair: z
              .unknown()
              .optional()
              .describe(
                "Required: polygon PTS, 3 or more, round the bangs and the strands beside the face: its hair is hair_front. Keep it to the face's width (wider warns `frontHairWidth`); the hair outside it is hair_back, or a side lock's inside `sideHair`.",
              ),
            sideHair: z
              .unknown()
              .optional()
              .describe(
                "Optional, each side optional: `{ L?, R? }`, each a polygon PTS, 3 or more, round a lock that hangs from under the bangs in front of the ear and the cheek's edge (L the character's left, on the viewer's right): its hair is hair_side_<side>, drawn over the face and under hair_front, riding the face on the turn instead of staying behind it. Trace the lock's outline from up inside `frontHair` (they may overlap; the front hair keeps the paint both take) down round its tip, close to the lock: a polygon wider than it takes the back hair beside it. The lock's root is carried up to 12 px under the bangs from its top edge, wherever hair_front is opaque above it; skin is filled under the lock only where it crosses the face's own paint (the ear on one side and the cheek on the other: the ear then joins the face) and inside `skull`, which is the head's skin, not the ears; the back hair is filled under it down to `shellLower`, so lower `shellLower` at that side to where the hair behind the lock ends. Checked by `sideHair.L|R`.",
              ),
            skull: z
              .unknown()
              .optional()
              .describe(
                "Required: polygon PTS, 3 or more, round the head's skin, the part under the hair included, the ears not: skin is filled under the bangs and the side locks inside it.",
              ),
            shellLower: z
              .unknown()
              .optional()
              .describe(
                "Required: PTS, 2 or more, x strictly ascending: the back hair's lower edge behind the face; hair is filled behind the face and the bangs down to it.",
              ),
            skinSeeds: z
              .unknown()
              .optional()
              .describe(
                "Required: PTS, 1 or more, on the face's skin (cheeks, forehead, one on each ear): the face is flooded from them over skin, stopped by lines.",
              ),
            bodySeeds: z
              .unknown()
              .optional()
              .describe(
                "Required: PTS, 1 or more, on the neck and the clothes: the body is flooded from them.",
              ),
            backgroundSeeds: z
              .unknown()
              .optional()
              .describe(
                "Optional PTS: backdrop the figure encloses (a gap between the neck and a tail), which the border's flood cannot reach; the `pockets` check names them, lists the likely gaps and the regions it left, each at a point to give here.",
              ),
            paintSeeds: z
              .unknown()
              .optional()
              .describe(
                "Optional PTS: backdrop-coloured paint the hair rings that is paint (a pale clip between two locks), never keyed as a pocket: a point lying anywhere in the picture region a pocket's key would flood stops that key.",
              ),
            neckTopY: z
              .unknown()
              .optional()
              .describe(
                "Required: the top row of the neck behind the face. Start near the eye line. The cut widens this hidden end in the neck's own colour. Keep its top covered when the head turns, lifts and tilts.",
              ),
            bodyOnly: z
              .unknown()
              .optional()
              .describe(
                "Optional: polygons (PTS, 3 or more each, at most 16) where paint the samples call hair belongs to the body: a dark jacket under near-black hair.",
              ),
            customParts: z
              .unknown()
              .optional()
              .describe(
                "Optional, at most 16: parts cut out of the back hair as `custom/<id>.png` (twin tails, a ponytail). Each `{ id, tie, polygon }` (the back hair inside the polygon) or `{ id, tie, side, line, below, ribbonBox? }` (the back hair on `side` (`left` or `right`, as the viewer sees it) of `line`, PTS top to bottom with y strictly ascending, where the part leaves the head's hair; under the line's last point, everything on that side of the column x = `below`; `ribbonBox` [x0, y0, x1, y1] around a ribbon or tie goes with the part). Without `over` a part is drawn under the body and runs on 16 px under its edge (`fills.custom.<id>.underBody`). Either form may carry `over: \"body\"` (the only value): the part is hair lying over the body, over the shoulders or a collar, which drawn under the body would slide behind the clothes when it sways and, once the body's hole under it is filled in, be hidden by the body at rest. It is drawn right after the body instead, so it is carried nowhere under the body's edge (made-up hair over the clothes at rest), and the body has no paint under it (fill that in with merge_generated_layer). The result's part carries `after` (`body` or `hair_back`), the role to pass as its `after` to auto_rig_from_layers and merge_generated_layer. `id` a plain identifier no role takes, nor a part id a role yields (`elbow_L`, `forearm_R`, `lash_closed_L`, `lash_smile_L`); `tie` [x, y] where the part hangs from the head. A part left in the back hair widens the head the turn is fitted to.",
              ),
            arms: z
              .unknown()
              .optional()
              .describe(
                "Optional, 0.45.0 on (an older server refuses the key as unknown): `{ L?, R? }`, one side at least, each `{ shoulder: [x, y] }`: the pixel at the centre of that arm's shoulder round, on the arm's own paint and on the body's, the point the rig turns the arm about. `L` is the character's left, on the viewer's right: with both given, `L.shoulder`'s x must be the larger. It acts only with a `decomposition` that has an `arms` entry, which needs both sides; each piece of the arms layer goes to the nearest shoulder. A shoulder outside the box of its composed arm layer is refused; one inside the box but off the arm's paint or the body's warns (`decomposition.arm_<side>.shoulder`). Read it on the picture, then confirm it on the returned `arm_<side>.png` and `body.png`.",
              ),
          })
          .passthrough()
          .describe(
            "Where the picture's parts are, in canvas px read off `view_illustration_grid` (PTS: a list of [x, y] points, each a pixel on the canvas, at most 2000 per list). Required keys: samples, eyes, mouth, frontHair, skull, shellLower, skinSeeds, bodySeeds, neckTopY; optional: brows, nose, sideHair, backgroundSeeds, paintSeeds, bodyOnly, customParts, arms. Checked as a whole by the tool, which refuses the first fault as `INVALID: landmarks.<path> …`, the path to the field (an unknown key included).",
          ),
        mouthKeyed: z
          .string()
          .optional()
          .describe(
            "The lip set's open mouth, its inside painted flat #00FF00 (the composer's mouth_keyed.png; resolved against cwd). Needs `mouthInterior`.",
          ),
        mouthInterior: z
          .string()
          .optional()
          .describe(
            "The lip set's cavity, teeth and tongue alone (the composer's mouth_interior.png; resolved against cwd). Needs `mouthKeyed`.",
          ),
        decomposition: z
          .unknown()
          .optional()
          .describe(
            "Optional: an image model's layer decomposition of THIS picture, `{ layers: [{ path, role } | { path, parts }, …] }`. The tool makes no request of its own: the layers come from the caller. `role` is one of `hair_back`, `body`, `face` (the bare face, no features) and `hair_front`, each named exactly once, or the optional `arms` (0.45.0 on) and `ears` (0.68.0 on), once each; `parts` lists `landmarks.customParts` ids that share one layer, split by connected piece to the part whose `tie` is nearest (one draw position per entry: all behind the body, or all cut `over: \"body\"`; a part cut `over: \"body\"` needs an entry, one behind the body that no entry names is split out of the `hair_back` layer by its landmarks). Each layer is a PNG or WebP at the picture's framing (an aspect within 1% of it; it is resized to the canvas) with real alpha: clear where the model drew nothing, and some pixel at alpha 128 or over. The stack is registered to the picture as one (scale and shift searched, reported). The topmost layer with paint at a pixel owns it, so `bodyOnly`, `frontHair`, the colour samples and a custom part's `polygon` / `line` no longer move it; the eyes, brows, nose and mouth, the side locks and the front hair over a lock's root stay the landmarks'. The back hair behind the head is taken from its layer only above `shellLower`, the neck keeps the cut's own fill up to `neckTopY`, and the face keeps the cut's own skin under the features. An `arms` entry is ONE layer holding both arms, each whole from its shoulder to its fingertips and apart from the other, asked for with a body drawn without them; it needs both `landmarks.arms` shoulders, splits into `arm_L` and `arm_R`, drawn after the body and under the face, and nothing is filled in on the body under an arm. Arms drawn touching or crossing are refused. Never pass layers asked for with an armless body without their `arms` entry: the arm's pixels would fall to another layer and move with it. An `ears` entry is ONE layer holding the ears the picture shows (one or both), each with a root running in under the cheek, asked for with a `face` drawn without them; it needs no landmark, splits into `ear_L` and `ear_R` about the line midway between the irises, drawn right under the face, and the face takes nothing where an ear is. A face without its ears is never passed without the `ears` entry either. When a layer's ownership is wrong, or the arms cannot be cut, cut again without `decomposition`. 0.44.0 on: an older server's schema has no such key, drops it and prints no `DECOMPOSITION` line.",
          ),
        faceFeatures: z
          .unknown()
          .optional()
          .describe(
            "Optional: the brows, eye whites, irises, lashes and lid creases an image model drew as layers from an ENLARGED CROP of this picture's face, `{ crop: { x, y, w, h }, layers: [{ path, part }, …], lashCorner?, accept? }`. The tool makes no request of its own: the layers come from the caller. `crop` is the canvas crop `view_illustration_grid` returned for the picture the model was given (whole canvas px; `grid: false` with `outputWidth` writes it enlarged), and it must hold both of `landmarks.eyes`' boxes and every point of each declared brow's line. `part` is one of `brows`, `whites`, `irises`, `lashes_lower`, `lashes_upper` and `creases`, each named exactly once. Each layer is a PNG or WebP at the crop's aspect (within 1%; it is resized to the crop's size and laid at its place) with real alpha: clear where the model drew nothing; the star the Gemini web app stamps at the bottom right is cleared off it (0.61.0 on). The six are registered to the picture as one stack, then read part by part against where the landmark cut found that feature. They are used ALL TOGETHER OR NOT AT ALL: only when `faceFeatures.registration` and the six `faceFeatures.<part>` checks all pass (or `accept` covers the ones that did not) do they become `brow_L/R`, `eye_L/R` (the whites, in the picture's tone), `iris_L/R`, `lash_L/R`, `lash_lower_L/R` and `crease_L/R`, with the face's own skin under them; otherwise every file is the landmark cut's, and the `FACEFEATURES` lines say which checks decided it. A used layer's paint is written as it is; only a crease's past the face is dropped. The nose and the mouth stay the landmarks'. It works with or without `decomposition`. `lashCorner`: `{ L?: [x0, y0, x1, y1], R?: [...] }`, a box per side in canvas px inside the crop, read off the eye's zoomed view: the upper lash's paint inside it is written in `lash_lower_<side>` instead of `lash_<side>`, so the part of a lash that hangs below the lid's outer end follows the lower lid's fold when the eye shuts, not the upper lash's. Without a box nothing moves. `accept`: a list of parts whose `faceFeatures.<part>` check you have looked at and found right although it read over a limit; the layers are then used on your word, and the text names each check you overturned and the rule that did not pass. It overturns no more than a reading of a limit: not `faceFeatures.registration`, not a side with no paint, paint on the column between the eyes, or a missing landmark role, and the text says which check it could not overturn; a part named whose check passed is reported as not needed. 0.51.0 on: an older server's schema has no such key, drops it and prints no `FACEFEATURES` line.",
          ),
        keyedFrom: z
          .enum(["green"])
          .optional()
          .describe(
            "Only for a TRANSPARENT picture whose background was a green screen removed before it came here, and whose edge kept a green rim: takes the green out of the edge. The `rim.green` check measures it and warns; left out, a transparent picture is not touched. Green paint is kept where it is flat, but a green line under about 3 picture px wide, grainy pale green, or a green rim light that fades over a few px goes softer: leave the key out for a character with those, or clean its edge with a script of your own. Refused on an opaque picture, whose green screen is keyed and cleaned on its own. Needs @ikijs/mcp 0.50.0: an older server drops the key.",
          ),
        keepDrawnLine: z
          .boolean()
          .optional()
          .describe(
            'With the lip set: keep the drawn mouth\'s line and its corners\' ink for the rig, so the set shuts on the picture\'s own mouth. Only for a mouth drawn shut: the line is read off the drawn mouth\'s dark paint (runs at most 10 px tall, between `mouth.cornerL` and `mouth.cornerR`), and a mouth too pale, or open, is refused as `INVALID: keepDrawnLine: …`; leave the key out then. The text adds `MOUTHLINE: <n> dark columns x <a>..<b>, fit residual mean <r> px` (the `mouthLine` check warns over 1 px) and `CLOSEDMOUTH {"line":[…],"inkPath":"…"}`, whose JSON is auto_rig_from_layers\' `closedMouth` as it is; the corner ink is written as `drawn/mouth_ink.png`. Needs `mouthKeyed` and `mouthInterior`, and @ikijs/mcp 0.40.0: an older server drops the key and prints neither line.',
          ),
      },
    },
    async (args) => {
      try {
        const r = await cutLayersFromIllustration(args);
        const text = r.ok ? formatCutReport(r) : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "merge_generated_layer",
    {
      description: `Merges an image model's drawing of what a picture's cut hides (the body under the hair, the hair behind the head) into ONE layer of the cut, only on the pixels a layer drawn after it covers at rest, so the layers still flatten to the same picture, byte for byte, while the rig's moves uncover drawn paint instead of the cut's made-up fill. FRAME: canvas px, origin top-left, x right, y down, the layers' frame (the cut's, \`view_illustration_grid\`'s). The drawing is scaled to the canvas width and top-aligned, then registered: a scale about the canvas centre and a shift searched (coarse at 1/${COARSE_FACTOR} resolution over scale ${COARSE_SCALES[0]} to ${COARSE_SCALES[COARSE_SCALES.length - 1]} and shift up to ${COARSE_SHIFT * COARSE_FACTOR} px, then fine at full resolution, by ${FINE_SCALE_STEP} and 1 px up to ${FINE_SHIFT} px, round the coarse best). The search goes by the drawing's paint where the picture shows enough of it: over the \`fitTo\` paint the picture shows, it takes the registration whose luma correlates best with the picture's (a redrawn body's silhouette is never quite the picture's, its shading is), when that paint is at least ${MIN_PAINT_SHARE * 100}% of the canvas and the best correlation at least ${MIN_PAINT_CORRELATION}. Otherwise (flat paint, or too little of it showing) it goes by the outline: the registration that minimises the mismatch between the drawing's silhouette and the union of \`fitTo\`. Either way that mismatch is reported, counted only where no layer outside \`fitTo\` hides the silhouette: one drawn after the topmost \`fitTo\` layer that has paint there (alpha 128 or over), or after the lowest \`fitTo\` layer where none has, so \`fitTo\` paint that shows (the bangs over the face) counts; the layers that never cover left out: a layer drawn under them all still counts, since where it shows the drawing must be clear; \`registration\` skips the search. Pixels past the drawing's edges as registered are unknown: the target stays as it is there. Draw order: the roles in the rig's own order, each custom part right after its \`after\` role. Covered: a layer drawn after the target is fully opaque there (alpha 255) and so is every neighbouring pixel of that same layer (each covering layer is shrunk by one pixel on its own, the canvas edge no edge: the renderer's linear filtering blends a cover's edge texels with what lies past them, the target or another cover, so the merge keeps one pixel off each layer's edge, a seam between two covers included); a part the rig clips (an iris to its eye) covers only where the layer it is clipped to is alpha 255 too, and nothing when the set has no such layer; a custom part that declares \`occlusion\` does not cover where one of its \`by\` roles has paint, the rig possibly hiding it there at rest; a layer whose file is not what the rig draws at rest never covers (mouth_open, faded out at rest; forearm_pose_L/R, flat until the arm goes up; blush_L/R, drawn at the profile's rest opacity; the lip set, whose files are the open mouth). Only covered pixels inside \`region\` change. The drawing's colour is matched to the target's own visible paint (opaque and not covered) by \`colour\`. Text result: the written path, \`MERGE <target>: registration scale <s> shift (<dx>, <dy>), mismatch <n> of <care> px (<share>), matched on paint (correlation <z>)\` (or \`…, matched on outline\`; neither with a passed \`registration\`), \`MERGE <target>: mode <mode>, covered <n> px, painted <n> px, cleared <n> px, colour <colour>[ radius <r>]\`, and a \`WARN registration: …\` line when the mismatch is over ${MAX_MISMATCH_SHARE * 100}% of the care pixels (check \`fitTo\`) or a searched registration lands on the edge of the search (scale ${SEARCH_SCALES[0]} or ${SEARCH_SCALES[1]}, or a shift of ${SEARCH_SHIFT} px: the drawing is framed differently from the picture, so redraw it at the picture's framing or pass \`registration\`). The structured result carries \`registration\` (\`scale\`, \`dx\`, \`dy\`, \`mismatch\`, \`care\`, \`searched\`, and for a searched one \`matched\`, \`paint\` or \`outline\`, with \`correlation\` under \`paint\`): pass its \`scale\`, \`dx\`, \`dy\` as \`registration\` to merge the same drawing into a second target. A refusal writes nothing and comes back as \`INVALID: <field> …\`: a target that is no layer of the set, a custom part id the rig refuses or a \`customParts[i].after\` that is no role of the set, layers of different canvas sizes, a drawing whose top and side edges are not mostly the \`key\` colour, a \`region\` polygon under 3 points, an \`outputPath\` outside the working directory or the file of a layer other than the target, no covered pixel in the region (nothing to merge) or none left once one pixel is kept off each covering layer's edge, or every covered pixel past the drawing's edges as registered.`,
      inputSchema: {
        layers: z
          .array(
            z.object({
              fileName: z
                .string()
                .optional()
                .describe(
                  "Role-bearing filename; defaults to the basename of `path`.",
                ),
              path: z
                .string()
                .describe("PNG file path (resolved against cwd)."),
            }),
          )
          .describe(
            "The cut's role layers, as auto_rig_from_layers takes them: full-canvas PNGs, all the same size.",
          ),
        customParts: z
          .array(
            z.object({
              id: z.string().describe("The part's id, as the rig takes it."),
              path: z
                .string()
                .describe(
                  "The part's own canvas-sized PNG (resolved against cwd).",
                ),
              after: z
                .string()
                .describe(
                  "A role of the set: the part is drawn right after it, so it covers that role and the layers before it.",
                ),
              occlusion: z
                .object({ by: z.array(z.string()) })
                .passthrough()
                .optional()
                .describe(
                  "The part's occlusion, as auto_rig_from_layers takes it; only `by` is read. A part that declares one covers nothing where one of its `by` roles has paint (alpha 128 or over): the rig may hide it there at rest.",
                ),
            }),
          )
          .optional()
          .describe(
            "The custom parts the rig will take (the cut's `custom/<id>.png`): pass auto_rig_from_layers' own entries; only `id`, `path`, `after` and `occlusion.by` are read. A part left out covers nothing here.",
          ),
        target: z
          .string()
          .describe(
            "The layer merged into: a role of `layers` or a custom part's id.",
          ),
        generatedPath: z
          .string()
          .describe(
            "The image model's drawing (PNG, JPEG or WebP; resolved against cwd): the hidden part drawn whole, at the picture's framing, on one flat `key` backdrop.",
          ),
        key: z
          .enum(["green", "magenta"])
          .describe(
            "The flat backdrop the drawing was made on, keyed out: green #00FF00, or magenta #FF00FF for green paint.",
          ),
        fitTo: z
          .array(z.string())
          .optional()
          .describe(
            "The roles and custom part ids the drawing shows, whose union its silhouette is registered against; `[target]` when omitted. A drawing of the hair with its tails fits to the hair layers and the tails.",
          ),
        registration: z
          .object({
            scale: z.number().describe("Over 0, about the canvas centre."),
            dx: z.number().describe("Canvas px."),
            dy: z.number().describe("Canvas px."),
          })
          .optional()
          .describe(
            "Skips the search: a previous call's result `registration` for the same drawing, so a second target lands where the first did.",
          ),
        region: z
          .array(z.array(z.array(z.number()).length(2)))
          .optional()
          .describe(
            `Polygons in canvas px (each a list of [x, y], 3 or more; at most ${MAX_LANDMARK_BODY_ONLY}): only covered pixels inside them change. Keep a merge off what the drawing gets wrong, or to one side's tail. Every covered pixel when omitted.`,
          ),
        mode: z
          .enum(["fill", "over", "replace"])
          .optional()
          .describe(
            "How the drawing goes in; `fill` when omitted. `fill`: replace the cut's made-up fill only, where the target already has paint: the drawing blended over the target's colour by its alpha (a soft or partly keyed pixel mixes with it) and the target's alpha kept, so the layer never grows. `over`: paint the drawing over the target under the covering layers, growing it where the drawing reaches past it. `replace`: the target becomes the drawing there, cleared where the drawing is clear.",
          ),
        colour: z
          .enum(["local", "global"])
          .optional()
          .describe(
            "How the drawing's colour is matched to the target's visible paint; `local` when omitted. `local`: moved by the difference of the two blurred means, weighted by how much visible paint is near: follows shading, for a merge beside the target's own paint. `global`: one affine colour map fitted on the pixels both paint: for a drawing whose palette is off as a whole.",
          ),
        colourRadius: z
          .number()
          .optional()
          .describe(
            `The local transfer's blur radius in canvas px, over 0 and at most ${MAX_COLOUR_RADIUS}; 14 when omitted. Only with \`colour: local\`.`,
          ),
        outputPath: z
          .string()
          .describe(
            "A `.png` path (resolved against cwd, under it; its folder must exist): may be the target's own file, not another layer's (a link to one counts). Overwritten if present.",
          ),
      },
    },
    async (args) => {
      try {
        // The schema holds each point to two numbers (a tuple would be the
        // array-form `items` draft 2020-12 forbids).
        const region = args.region as [number, number][][] | undefined;
        const r = await mergeGeneratedLayer({ ...args, region });
        const text = r.ok ? formatMergeReport(r) : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "lift_eye_set",
    {
      description: `Lifts the four layers of one \`eyeSets\` entry for auto_rig_from_layers from an image model's redraw of the face with only the eyes changed: eyes drawn for an expression (\`squeeze\`, \`laugh\` and \`surprised\` are the ones this step draws; any expression the model has takes one) that the rig shows instead of the normal eyes while it plays. FRAME: canvas px, origin top-left, x right, y down, the layers' frame. THE CROP: write it with \`view_illustration_grid\` and \`grid: false\` (the picture alone, no lines or labels; a transparent part shows the view's backdrop), hand THAT image to the image model, and pass \`crop\` as the view returned it (whole pixels inside the canvas); the redraw is compared with those same pixels. Method (no ML, deterministic): the redraw is resampled onto the crop's place and registered to the picture outside the two eye windows by the same luma search \`merge_generated_layer\` uses (a scale about the canvas centre and a shift), and its colour moved by the median per channel offset there. A side's window is the cut's eye-family layers' box (eye, iris, lash, lash_lower of that side in \`layersDir\`) grown by 0.4 of its height. Per side, the changed region is the old eye's footprint plus the changed pieces that touch it (the lid crease and lash tips the cut leaves on the face), holes filled; changed pieces that touch nothing of the old eye (a brow the redraw nudged) are left alone and counted as \`dropped\`. The eye layer is the redraw's own paint in that region, not hair or a brow drawn over the eye (a pixel where the picture is not the face layer and not the old eye as the picture shows it) and not a piece that overlaps none of the old eye (a line eye, or a filled eye with its white, iris and lash), canvas-sized, to ride the eye lattice; the cover layer is the redraw's skin over the region, its shade kept (skin is read locally from the picture's bare skin round the region (where the cut's face.png is opaque and equals the picture: hair, lashes and brows over the face drop out), so a shade across the lids or a blush is carried through, not averaged to one colour), with the new eye filled in from around it and its low frequencies corrected to the face at its edge (the picture minus the cover on the bare-skin ring just outside it, diffused inward and added, so it meets the face without a pale patch; the report's cover edge step is the mean and max channel difference there), to ride the face plate and hide what the old eye left. Writes \`eyes_L.png\`, \`eyes_R.png\`, \`cover_L.png\` and \`cover_R.png\` into a NEW \`<outputDir>/eyes_<expression>/\` (a new attempt names another directory, an existing one is refused and left as it is). Text result: the directory, \`LIFT <expression>: registration scale <s> shift (<dx>, <dy>), correlation <z>, colour offset (<r>, <g>, <b>), changed outside the windows <n>%\`, per side \`LIFT <side>: window …, region <n> px, dropped <n> px, eye <n> px box <x0>,<y0>,<x1>,<y1>, cover <n> px, region on the window's edge <n> px, changed at the old eye <n>% of the window, cover edge step mean <m> max <M> (the share the 5% refusal reads)\`, \`WARN …\` lines (a high share changed outside the windows, region pixels on a window's edge, many dropped pixels, a cover edge over 4 levels off the face), and \`EYESET {…}\`: the entry to pass as \`eyeSets[i]\` (the structured result's \`entry\`), printed only once all four files are written. A WARN does not refuse: judge the lift from the numbers and the layers. A refusal writes nothing and comes back as \`INVALID: …\`: an \`expression\` that is not a plain identifier (letters, digits, underscore, not starting with a digit; checked first; the rig decides whether the model has it), an \`outputDir\` that is missing or outside the working directory, an existing \`eyes_<expression>\`, a \`crop\` that is not a rectangle of whole pixels inside the picture's canvas, an eye-family layer that is not the picture's canvas size or no \`eye_L\`/\`eye_R\` in \`layersDir\`, a redraw of another aspect than the crop, a crop that does not hold both windows or a redraw that does not cover them once registered, a redraw that cannot be registered (too little paint outside the eyes, or not the picture's), a side whose redraw differs from the picture at the old eye in under 5% of its window (the crop passed back as it was, or resampled or compressed; a thin-outlined line-art eye redrawn as a thin stroke can change under 5% and is refused: redraw it with heavier strokes, there is no override), a redraw file that cannot be read, a side with no bare skin round the old eye, no face.png in layersDir, and a side whose eye layer would hold no paint (an eye wiped to skin). A write that fails once writing has begun comes back as \`INVALID: write: …\` with no entry; the new directory is left part written, so name another.`,
      inputSchema: {
        imagePath: z
          .string()
          .describe(
            "The picture the cut was made from (PNG, JPEG or WebP; resolved against cwd).",
          ),
        layersDir: z
          .string()
          .describe(
            "The cut's directory (resolved against cwd): `eye_L.png`, `eye_R.png` and `face.png` are required, `iris_`, `lash_` and `lash_lower_` layers of each side are read when present; each the size of the picture's canvas.",
          ),
        redrawPath: z
          .string()
          .describe(
            "The image model's redraw of the crop (PNG, JPEG or WebP; resolved against cwd), the crop's aspect, only the eyes changed.",
          ),
        crop: z
          .object({
            x: z.number(),
            y: z.number(),
            w: z.number(),
            h: z.number(),
          })
          .describe(
            "The crop the redraw was made of, in canvas px, as `view_illustration_grid` returned it (whole pixels inside the canvas, holding both eyes with room round them).",
          ),
        expression: z
          .string()
          .describe(
            "The expression the set is for: a plain identifier (letters, digits, underscore, not starting with a digit), usually `squeeze`, `laugh` or `surprised`; the rig refuses one the model lacks. Another than those three needs @ikijs/mcp 0.53.0.",
          ),
        outputDir: z
          .string()
          .describe(
            "An existing directory (resolved against cwd, under it); the layers go into a new `eyes_<expression>/` in it.",
          ),
      },
    },
    async (args) => {
      try {
        const r = await liftEyeSet(args);
        const text = r.ok ? formatLiftReport(r) : `INVALID: ${r.error}`;
        return { content: [{ type: "text", text }], structuredContent: r };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Unexpected error: ${error}` }],
          structuredContent: { ok: false, error },
          isError: true,
        };
      }
    },
  );

  return server;
}
