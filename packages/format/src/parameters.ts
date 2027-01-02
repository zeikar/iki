/**
 * Recommended parameter ids.
 *
 * Models that use these ids can be driven by any host — Charivo's render
 * adapter, the example editor app's preview, an AI generator — without per-model wiring.
 * The names intentionally echo Live2D's standard parameters so the mental
 * model (and future imports) carry over.
 *
 * SIDE CONVENTION — `Left`/`Right` name the CHARACTER's own side, not the
 * viewer's, matching Live2D. Since model space is +x-right as seen by the
 * viewer, the character's left eye/brow is the one at POSITIVE x (screen
 * right). A model that binds `EyeOpenLeft` to its screen-left eye is wired
 * backwards: a host winking one eye would close the wrong one. Authoring
 * tools follow the same rule — auto-rig's `*_L` role layers are the
 * character's left.
 */
export const StandardParameter = {
  /** Mouth open amount for lip-sync (0 closed .. 1 open). */
  MouthOpen: "ParamMouthOpenY",
  /** Mouth form / smile (-1 .. 1). */
  MouthForm: "ParamMouthForm",
  /** Mouth width (-1 .. 1): -1 the lips pursed to a small round "o", +1 pulled
   *  apart for an "ee". With MouthOpen it makes the vowels' shapes. */
  MouthWidth: "ParamMouthWidth",
  /** The mouth to one side (-1 .. 1). Positive toward the viewer's right, as
   *  AngleX turns the head. */
  MouthX: "ParamMouthX",
  /** One corner of the mouth up (-1 .. 1), a smirk: the character's left one
   *  above 0, the right one below. */
  MouthCorner: "ParamMouthCorner",
  /** Left eye open (0 closed .. 1 open). Drive with the right eye for a blink. */
  EyeOpenLeft: "ParamEyeLOpen",
  /** Right eye open (0 closed .. 1 open). */
  EyeOpenRight: "ParamEyeROpen",
  /** Left eye's smile (0 .. 1): the shape the eye shuts into, from the
   *  downward curve of a resting shut eye at 0 to the upward arch of a
   *  laughing one at 1. An open eye looks the same at either. */
  EyeSmileLeft: "ParamEyeLSmile",
  /** Right eye's smile (0 .. 1). */
  EyeSmileRight: "ParamEyeRSmile",
  /** Left eye's upper lid slant (-1 .. 1): -1 brings its inner end down (a
   *  glare), +1 its outer end (sad, worried). The same sign means the same
   *  look on both eyes. A shut eye looks the same at any value. */
  EyeFormLeft: "ParamEyeLForm",
  /** Right eye's upper lid slant (-1 .. 1). */
  EyeFormRight: "ParamEyeRForm",
  /** Eyeball gaze, horizontal (-1 .. 1). */
  EyeballX: "ParamEyeBallX",
  /** Eyeball gaze, vertical (-1 .. 1). */
  EyeballY: "ParamEyeBallY",
  /** Head angle, horizontal degrees. */
  AngleX: "ParamAngleX",
  /** Head angle, vertical degrees. */
  AngleY: "ParamAngleY",
  /** Head tilt / roll degrees. Positive tilts the top of the head toward the
   *  viewer's right (clockwise on screen), matching Live2D's ParamAngleZ so a
   *  host's head-tracking maps 1:1; note this is the opposite sense from the
   *  CCW-positive brow angles below. */
  AngleZ: "ParamAngleZ",
  /** Body turn, degrees (-10 .. 10). Positive turns the body toward the
   *  viewer's right, as AngleX does the head. */
  BodyAngleX: "ParamBodyAngleX",
  /** Body lean, degrees (-10 .. 10). Positive moves the upper body up, negative bows. */
  BodyAngleY: "ParamBodyAngleY",
  /** Body tilt, degrees (-10 .. 10). Positive tilts the top toward the viewer's
   *  right (clockwise on screen), as AngleZ does the head. */
  BodyAngleZ: "ParamBodyAngleZ",
  /** Idle breath (0 .. 1), cycled by the host. */
  Breath: "ParamBreath",
  /** Ambient sway (-1 .. 1): a slow zero-mean drift the idle writes for physics
   *  rigs to follow (the auto-rig's hair in idle). Not a wind: no bias. Stays
   *  procedural under a loop, as Breath does. */
  AmbientSway: "ParamAmbientSway",
  /** Left brow vertical raise/lower (-1 down .. 1 up). */
  BrowLeftY: "ParamBrowLY",
  /** Right brow vertical raise/lower (-1 down .. 1 up). */
  BrowRightY: "ParamBrowRY",
  /** Left brow tilt (-1 .. 1, CCW-positive). */
  BrowLeftAngle: "ParamBrowLAngle",
  /** Right brow tilt (-1 .. 1, CCW-positive). */
  BrowRightAngle: "ParamBrowRAngle",
  /** Cheek blush strength (0 .. 1), raised by an expression. */
  Cheek: "ParamCheek",
  /** The front hair's horizontal sway. Physics OUTPUT — driven by the spring, not set by the host. */
  HairSwayX: "ParamHairSwayX",
  /** The front hair's sway behind a head tilt. Physics OUTPUT — driven by the spring, not set by the host. */
  HairSwayZ: "ParamHairSwayZ",
  /** The back hair's sway behind the head's and the body's turn and tilt and the ambient drift: a strand swinging from its root, as slow as it is long. Physics OUTPUT — driven by the spring, not set by the host. */
  HairBackSway: "ParamHairBackSway",
  /** The back hair's second bend, an S that carries its tips behind its middle. Physics OUTPUT — driven by the spring, not set by the host. */
  HairBackWave: "ParamHairBackWave",
  /** The back hair on a nod: apart, and its tips up. Physics OUTPUT — driven by the spring, not set by the host. */
  HairBackLift: "ParamHairBackLift",
  /** The back hair's second bend on a nod, which spreads its tips after its middle. Physics OUTPUT — driven by the spring, not set by the host. */
  HairBackLiftWave: "ParamHairBackLiftWave",
  /** The bangs on a nod: apart and up, with `HairFrontLiftB` on the strands between. Physics OUTPUT — driven by the spring, not set by the host. */
  HairFrontLift: "ParamHairFrontLift",
  /** The bangs' other strands on a nod, a little faster than `HairFrontLift`'s. Physics OUTPUT — driven by the spring, not set by the host. */
  HairFrontLiftB: "ParamHairFrontLiftB",
  /** The side locks' curl behind the head's and the body's turn and tilt. Physics OUTPUT — driven by the spring, not set by the host. */
  HairSideWave: "ParamHairSideWave",
  /** The side locks on a nod: their tips aside and up. Physics OUTPUT — driven by the spring, not set by the host. */
  HairSideLift: "ParamHairSideLift",
  /** Left shoulder, degrees. Positive raises the arm outward (mirrored on the right). */
  ArmLeft: "ParamArmL",
  /** Right shoulder, degrees. Positive raises the arm outward (mirrored on the left). */
  ArmRight: "ParamArmR",
  /** Left elbow, degrees. Positive bends the forearm toward the body (the flexion of a hanging arm), negative a little outward (mirrored on the right). */
  ElbowLeft: "ParamElbowL",
  /** Right elbow, degrees. Positive bends the forearm toward the body (the flexion of a hanging arm), negative a little outward (mirrored on the left). */
  ElbowRight: "ParamElbowR",
  /** Left pose-forearm switch (0 .. 1): 0 the hanging forearm, 1 the drawn pose forearm, between them the arm swinging up: the hanging one shortens to the elbow over the first half, the drawn one grows from it over the second. Declared by auto-rigged models with a pose forearm. */
  ArmPoseLeft: "ParamArmPoseL",
  /** Right pose-forearm switch (0 .. 1): 0 the hanging forearm, 1 the drawn pose forearm, between them the arm swinging up: the hanging one shortens to the elbow over the first half, the drawn one grows from it over the second. Declared by auto-rigged models with a pose forearm. */
  ArmPoseRight: "ParamArmPoseR",
  /** Left pose forearm's own small rotation about the elbow, degrees. Positive tips the raised hand outward, away from the body (mirrored on the right). */
  ArmPoseAngleLeft: "ParamArmPoseAngleL",
  /** Right pose forearm's own small rotation about the elbow, degrees. Positive tips the raised hand outward, away from the body (mirrored on the left). */
  ArmPoseAngleRight: "ParamArmPoseAngleR",
} as const;

export type StandardParameterId =
  (typeof StandardParameter)[keyof typeof StandardParameter];
