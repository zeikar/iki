/**
 * How far each region of a head moves at the extremes of each head
 * parameter. The rules are a 2D rig's usual ones. A turn is parallax, not a
 * reshaped face: the face plate translates, the features in front of it lead
 * it by their depth (the nose most), the chin leads it too, the front hair
 * rides the face, the back hair (the head's shell) follows the head a
 * little, and the torso,
 * which the head hangs from, follows it only a little (`body.ts`). A nod
 * curves the jaw and eyes. A roll turns the head about the chin. The
 * feature grids sample the turn between these extremes (`grid.ts`).
 *
 * The magnitudes are our own values, `PROFILE_VALUES`: the head's picked by
 * eye on our own characters, the body's still provisional
 * (`packages/editor/AUTO-RIG.md`); what the rig reads — `TURN`, `NOD`,
 * `ROLL_DEG`, `AMPLITUDE` and `BODY` — is derived from them.
 * Lengths are in the head unit `hh`, the eye row → chin tip at rest.
 */

/** The values the profile is derived from, each at its parameter's extreme
 *  (±30 for the head angles). */
export interface ProfileValues {
  /** AngleX: the face plate translates this far, hh. */
  slide: number;
  /** AngleX: the chin's lead over the plate, hh. */
  lead: number;
  /** AngleX: nose lead as a multiple of the change in eye spacing. */
  noseDepth: number;
  /** AngleX: the front hair rides the face at this share of its slide. */
  hairFollow: number;
  /** AngleX: the default of the rig plan's `hair.crown`, which is what the
   *  turn reads. At its top row the front hair keeps this share of its ride over
   *  the back hair's turn; the ride eases evenly from the whole of it on the
   *  grade's end row (the lowest vertex row at or above the eyes' and the
   *  irises' top) and every row under it (1: no grade, the whole front hair
   *  rides as one piece; 0: its top row turns exactly as the back hair
   *  does). */
  hairCrown: number;
  /** AngleX: the far eye narrows to 1 − fore of its width, the near eye
   *  widens to 1 + fore / 4. The far eye and brow give up fore / 2 of
   *  the chin's lead to keep room at the temple. */
  fore: number;
  /** The head's outer shell takes this share of the plate's motion on
   *  turns and nods. The parting rolls inside that outline. */
  backShare: number;
  /** AngleX: the far ear's outer edge moves this share of the plate's slide
   *  (the near ear rides the head). At 0 it holds still and the head slides
   *  over the ear. The default of the rig plan's `turn.farEar`, which is what
   *  the turn reads. */
  earFar: number;
  /** AngleX: the far ear narrows to 1 − earFore of its width, about its
   *  outer edge. */
  earFore: number;
  /** AngleY −30 (looking down): the plate's top drops this far, hh. */
  nodDown: number;
  /** AngleY +30 (looking up): the plate's top rises this far, hh. */
  nodUp: number;
  /** AngleY: feature depth beyond the centre of the face, hh. The nose
   *  takes `noseDepth` times this. */
  nodLead: number;
  /** AngleY +30: extra rise shared by the features, hh. */
  featureRise: number;
  /** AngleY: how far the sides trail the centre at the same height, hh. */
  cheekLag: { up: number; down: number };
  /** AngleY: curvature across the eyes and brows, hh per squared head radius. */
  eyeCurve: number;
  /** Extra lag per head radius toward the far eye on a full turn and nod. */
  eyeTurnLag: number;
  /** AngleY −30: the chin drops this share of the plate's top. */
  chinShare: number;
  /** AngleZ ±30 rolls the head this many degrees about the chin. */
  rollDeg: number;
  /** The iris travels this many iris widths sideways, half as far up and
   *  down. */
  gaze: number;
  /** How far the upper lid comes down, over the eye's height. */
  blink: number;
  /** A single mouth drawing opens to this height over its rest width. */
  mouthOpen: number;
  /** A single mouth drawing or the closed/open pair widens to this much of
   *  its width open; the lip set opens at its drawn width. */
  mouthWiden: number;
  /** A brow raises and lowers this far, hh. */
  brow: number;
  /** A breath lifts the shoulders this far, hh, and the head two thirds of
   *  it. */
  breath: number;
  /** A tip of the bangs or a side lock travels this far at full sway (±20),
   *  hh; the back hair's own travel is `hair.ts`'s. */
  sway: number;
  /** At Cheek 0 the blush shows at this opacity; at Cheek 1, as drawn. */
  blushRest: number;
  // The six body values each move the body warp's weight-1 band (`body.ts`),
  // fading to nothing at the hips.
  /** BodyAngleX ±10: the upper body slides this far, hh. */
  bodySlide: number;
  /** BodyAngleX ±10: the upper body narrows by this share of its width,
   *  about the body's centre, either way. */
  bodyNarrow: number;
  /** BodyAngleY +10: the upper body rises this far, hh; −10 bows it as far. */
  bodyBow: number;
  /** BodyAngleZ ±10 rolls the upper body this many degrees about the hips. */
  bodyRoll: number;
  /** AngleX ±30: the body follows the head's turn at this share of
   *  BodyAngleX ±10. */
  bodyFollowX: number;
  /** AngleZ ±30: the body follows the head's tilt at this share of
   *  `bodyRoll`. */
  bodyFollowZ: number;
}

/** The values. The head's, `slide` to `blushRest`: round numbers picked by
 *  eye on our own characters (Bob and the long-haired one), each against its
 *  neighbours on a coarse grid in a blind A/B judged by a fresh agent and by
 *  us (2026-10); `AUTO-RIG.md` has the record. The two ear values, `earFar`
 *  and `earFore`, were picked again by eye on the twin-tailed character
 *  (2026-11): the far ear goes half under the face at a full turn. The turn and nod
 *  were revised on the nine corpus entries (2026-12). The six body values,
 *  `bodySlide` to `bodyFollowZ`, are provisional: our own but not yet picked
 *  by eye, which they will be on Bob's full body (full-body slice 3), never
 *  off a sample. `hairCrown` was picked by the owner by eye on 2026-12-14 from
 *  a ladder rendered on all nine corpus entries (stills at the turn and nod
 *  stops and corners, turn sweeps on the hero, stella and mint), shown blind:
 *  the front hair as it was (1), 0.5 and 0, each graded to the eyes' end row,
 *  and 0 graded over the cap's crown alone; then 0.25, graded to the eyes'
 *  end row, which was picked, between 0.5 and 0 and not the crown held to the
 *  back hair entirely. It is the default of the rig plan's `hair.crown`.
 *  `AUTO-RIG.md` has the record. */
export const PROFILE_VALUES: ProfileValues = {
  slide: 0.12,
  lead: 0.1,
  noseDepth: 2,
  hairFollow: 1,
  hairCrown: 0.25,
  fore: 0.2,
  backShare: 0.3,
  earFar: 0,
  earFore: 0.1,
  nodDown: 0.18,
  nodUp: 0.1,
  nodLead: 0.06,
  featureRise: 0.04,
  cheekLag: { up: 0.14, down: 0.04 },
  eyeCurve: 0.03,
  eyeTurnLag: 0.025,
  chinShare: 0.75,
  rollDeg: 14,
  gaze: 0.2,
  blink: 0.6,
  mouthOpen: 0.8,
  mouthWiden: 1.2,
  brow: 0.15,
  breath: 0.03,
  sway: 0.24,
  blushRest: 0.4,
  bodySlide: 0.1,
  bodyNarrow: 0.05,
  bodyBow: 0.06,
  bodyRoll: 4,
  bodyFollowX: 0.3,
  bodyFollowZ: 0.3,
};

/** What the rig reads, derived from `v`. */
export function deriveProfile(v: ProfileValues) {
  const farLead = v.lead * (1 - v.fore / 2);
  // Bring the near eye round without pushing the far one under the hair.
  // The mouth follows the midpoint, leaving the nose ahead of both eyes.
  const convergence = 1.2 * v.lead;
  const nearLead = farLead + convergence;
  /** AngleX ±30, hh along the turn ("far" = the side the face turns toward). */
  const turn = {
    /** The face plate's translation. */
    face: v.slide,
    /** The chin tip's lead over the plate. */
    chinLead: v.lead,
    /** The plate's width at full turn: eye and cheek rows, then the jaw. The
     *  plate translates; it does not narrow. */
    widthUpper: 1,
    widthJaw: 1,
    eyeFar: v.slide + farLead,
    eyeNear: v.slide + nearLead,
    /** Each eye's width at full turn, about its own centre. */
    eyeFarScale: 1 - v.fore,
    eyeNearScale: 1 + v.fore / 4,
    browFar: v.slide + farLead,
    browNear: v.slide + nearLead,
    nose: v.slide + v.noseDepth * convergence,
    mouth: v.slide + (farLead + nearLead) / 2,
    mouthWidth: 0.92,
    /** The mouth's far corner rises (its near end drops) by this much: it
     *  stays level. */
    mouthTiltDeg: 0,
    /** The front hair (its bangs and its own side strands; a `hair_side_*` lock
     *  takes it only down to its root, `hairSideField`) rides the face at this
     *  share of its translation, from the grade's end row down. */
    hairFollow: v.hairFollow,
    /** Above that row its ride over the back hair's turn eases evenly to this
     *  share of itself at the hair's top row. */
    hairCrown: v.hairCrown,
    /** The head's outline at the eye row turns only as the back hair does
     *  (`hairBack`, which this share never undercuts): where the front hair draws
     *  it, its outer edge follows the face this much on a row where no back
     *  hair paints behind that edge. Where back hair does, the edge rides
     *  further, as far as that back hair stays behind it through the turn and
     *  the nod, up to the face's follow there (`hairFollow`; over the far
     *  eye's rows, as far as that eye's outer corner goes). On the cap (the
     *  rows above the eyes) it follows less where the turn would otherwise
     *  carry it further outside its back hair than the nod alone does. */
    outlineFollow: 0,
    /** The back hair turns with the head, a share of the plate's slide. */
    hairBack: v.backShare * v.slide,
    /** The ears lag the plate: the far one's outer edge moves this share of
     *  its slide; the near one rides the head. */
    earFar: v.earFar,
    earNear: 1,
    /** The far ear's width at full turn, about its outer edge, where the head
     *  leaves it room; less where it does not. */
    earFarScale: 1 - v.earFore,
  };
  // The plate's nod halfway between its top and the chin, looking down.
  const mid = (v.nodDown * (1 + v.chinShare)) / 2;
  const feature = (depth: number) => ({
    up: -(v.nodUp + v.featureRise + depth * v.nodLead),
    down: mid + depth * v.nodLead,
  });
  /** AngleY: screen displacement, hh, + = DOWN, at +30 (looking up) and −30
   *  (looking down). */
  const nod = {
    faceTop: { up: -v.nodUp, down: v.nodDown },
    // Half the mouth's lead keeps the lower face short without baring too much neck.
    chin: { up: (feature(1).up - v.nodUp) / 2, down: v.chinShare * v.nodDown },
    cheekLag: v.cheekLag,
    eyeCurve: v.eyeCurve,
    eyeTurnLag: v.eyeTurnLag,
    eye: feature(1),
    /** Compress round the eye centre so the iris and lashes stay together. */
    eyeHeight: { up: 0.94, down: 0.94 },
    brow: feature(1),
    nose: feature(v.noseDepth),
    mouth: feature(1),
    hairFront: { up: -v.hairFollow * v.nodUp, down: v.hairFollow * v.nodDown },
    /** The rim rises half as far as the plate and drops with the shell.
     *  The bangs roll from it toward the lashes on a downward nod. */
    hairFrontTop: { up: -v.nodUp / 2, down: v.backShare * v.nodDown },
    hairBack: { up: -v.backShare * v.nodUp, down: v.backShare * v.nodDown },
  };
  /** Everything else, at each parameter's extreme. */
  const amplitude = {
    /** Iris travel, in iris widths. */
    gazeX: v.gaze,
    gazeY: v.gaze / 2,
    /** How far the upper lid comes down, over the eye's height. */
    blink: v.blink,
    /** A single mouth drawing opens to this height over its rest width. */
    mouthOpenHeight: v.mouthOpen,
    /** The mouth widens this much open. */
    mouthOpenWidth: v.mouthWiden,
    /** Brow raise / lower, hh. */
    brow: v.brow,
    /** Breath lifts the shoulders and the head, hh. */
    breathBody: v.breath,
    breathHead: (v.breath * 2) / 3,
    /** The bangs' and the locks' tip travel at full sway (±20), hh. */
    sway: v.sway,
    /** The blush's opacity at Cheek 0; at Cheek 1 it is as drawn. */
    blushRest: v.blushRest,
    /** The neck under the face reaches this far above the jaw, hh — what the
     *  chin uncovers as it slides off it: half again the chin's full-turn
     *  slide, to the next 0.05. */
    hiddenNeck: Math.ceil(30 * (v.slide + v.lead) - 1e-9) / 20,
  };
  /** The body warp's motions (`body.ts`), each at its parameter's extreme:
   *  BodyAngleX/Y/Z ±10, the follow at AngleX/AngleZ ±30. */
  const body = {
    /** BodyAngleX: the upper body's slide, hh. */
    slide: v.bodySlide,
    /** BodyAngleX: how much narrower the upper body gets, either way. */
    narrow: v.bodyNarrow,
    /** BodyAngleY: the upper body's rise (+) or bow (−), hh. */
    bow: v.bodyBow,
    /** BodyAngleZ: the upper body's roll about the hips, degrees. */
    rollDeg: v.bodyRoll,
    /** AngleX: the body's follow, as a share of BodyAngleX's motion. */
    followX: v.bodyFollowX,
    /** AngleZ: the body's follow, as a share of its roll. */
    followZ: v.bodyFollowZ,
    /** The roll the follow gives the body at AngleZ ±30, degrees: β, the
     *  share of `ROLL_DEG` the head's own roll leaves to the body. */
    followRoll: v.bodyFollowZ * v.bodyRoll,
  };
  return {
    TURN: turn,
    NOD: nod,
    ROLL_DEG: v.rollDeg,
    AMPLITUDE: amplitude,
    BODY: body,
  };
}

export const { TURN, NOD, ROLL_DEG, AMPLITUDE, BODY } =
  deriveProfile(PROFILE_VALUES);

export type Profile = ReturnType<typeof deriveProfile>;
