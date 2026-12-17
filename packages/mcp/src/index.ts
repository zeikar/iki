export { PLUGIN_ENV, toolGenerator } from "./generator";
export {
  validateIki,
  describeIki,
  describeIkiAt,
  listStandardParameters,
  describeRigPlan,
  formatRigPlanReport,
  autoRigFromLayers,
  type ValidateResult,
  type DescribeResult,
  type IkiSummary,
  type PartSummary,
  type DeformerSummary,
  type StandardParameterInfo,
  type AutoRigInput,
  type AutoRigLayerInput,
  type AutoRigCustomPartInput,
  type AutoRigEyeSetInput,
  type EyeSetReport,
  type CustomPartReport,
  type DrawnArmReport,
  type BakeCheck,
  type AutoRigResult,
  type AutoRigTurnTargets,
  type TurnSolveReport,
} from "./tools";
export {
  composeLayersFromParts,
  type ComposeInput,
  type ComposeResult,
  type LayoutOverride,
} from "./compose";
export {
  measureLayers,
  formatMeasureReport,
  type MeasureInput,
  type MeasureResult,
} from "./measure";
export { type RigPlanReport } from "@ikijs/editor";
export { checkModelFolds, formatFoldReport } from "./fold-report";
export {
  checkCustomGate,
  formatCustomGate,
  failedCustomGate,
  CUSTOM_GATE_LIMITS,
  type CustomGateLimits,
  type CustomGateAreaReading,
  type CustomGatePart,
  type CustomGateOptions,
  type CustomGateReading,
  type CustomGateTip,
  type CustomGatePartReport,
  type CustomGateReport,
} from "./custom-gate";
export { formatPhysicsReport } from "./physics-report";
export { formatHairSideReport } from "./hair-side-report";
export {
  measureTurnReference,
  formatTurnReport,
  type MeasureTurnInput,
  type MeasureTurnResult,
  type TurnMeasurement,
  type TurnImageMeasure,
  type IrisBlob,
  type IrisColor,
} from "./measure-turn";
export {
  checkNod,
  checkSweep,
  formatNodReport,
  formatSweepReport,
  type NodReport,
  type SweepReport,
} from "./sweep-report";
export {
  SWEEP_PRESETS,
  type RequestedSweep,
  type SweepManifest,
  type SweepPreset,
} from "./sweep";
export {
  renderPoses,
  type RenderPosesInput,
  type RequestedPose,
  type RenderPosesResult,
} from "./render-poses";
export {
  probeRig,
  type ProbeInput,
  type ProbeQuery,
  type ProbePoint,
  type ProbeQueryResult,
  type ProbeResult,
  type PaintRuns,
} from "./probe";
export {
  renderRigPlanLadder,
  type LadderInput,
  type LadderMovedPart,
  type LadderPose,
  type LadderRegion,
  type LadderResult,
  type LadderValueResult,
} from "./rig-plan-ladder";
export {
  viewIllustrationGrid,
  type GridCrop,
  type ViewIllustrationGridInput,
  type ViewIllustrationGridResult,
} from "./illustration-grid";
export {
  liftEyeSet,
  formatLiftReport,
  type EyeSetSideReport,
  type LiftEyeSetInput,
  type LiftEyeSetResult,
} from "./eye-set-lift";
export {
  cutLayersFromIllustration,
  formatCutReport,
  type CutCheck,
  type CutCustomPart,
  type CutLayer,
  type CutMeasure,
  type CutLayersFromIllustrationInput,
  type CutLayersFromIllustrationResult,
} from "./illustration-cut";
export type {
  DecompositionEntry,
  DecompositionInput,
  DecompositionLayerReport,
  DecompositionRegistration,
  DecompositionReport,
  DecompositionRole,
  EntryRole,
} from "./illustration-decomposition";
export type {
  FaceFeatureEntry,
  FaceFeaturePart,
  FaceFeaturesInput,
  FaceFeaturesRegistration,
  FaceFeaturesReport,
  LashCorner,
  LashCornerReport,
} from "./illustration-face-features";
export {
  mergeGeneratedLayer,
  formatMergeReport,
  type ChromaKey,
  type ColourTransfer,
  type MergeCustomPartInput,
  type MergeGeneratedInput,
  type MergeGeneratedResult,
  type MergeMode,
  type Registration,
  type RegistrationFit,
} from "./merge-generated";
export type {
  IllustrationBrow,
  IllustrationCustomCut,
  IllustrationEye,
  IllustrationLandmarks,
  IllustrationPolygonCut,
  IllustrationSamples,
  IllustrationSideCut,
} from "./illustration-landmarks";
export { createIkiMcpServer } from "./server";
