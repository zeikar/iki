/**
 * The expressions, motions and loops an auto-rigged model declares, each with
 * a description a host (an LLM, say) picks it by.
 *
 * The values are our own, picked by eye from soft, medium and strong
 * candidates: the first six expressions and Nod, Shake and Tilt on Bob and
 * the long-haired character (2026-10), nervous, relieved, Flinch, Bounce and
 * Droop on Twin (2026-12), the Wave on street, the loops on the six corpus
 * characters (2026-12). A term's blend follows its
 * parameter: EyeOpen multiplies, so the procedural blink keeps running under
 * it (at 0 the eyes stay shut); MouthOpenY overwrites, and a host's
 * lip-sync, written after the expression, wins; everything else adds onto a
 * parameter that rests at 0, clamped to its range. Shake, Flinch and Bounce
 * peak too soon for the default fade and set their own; the other motions
 * and the expressions play with the format's `DEFAULT_FADE_SECONDS`, capped
 * at half a clip; a loop's absent fade is the full `DEFAULT_FADE_SECONDS`.
 * Only the Wave's switch sets an interpolation (linear), so every other curve
 * is smooth, and the Wave's fades equal that switch's ramp.
 */

import {
  StandardParameter as P,
  type IkiExpression,
  type IkiExpressionParameter,
  type IkiMotionClip,
} from "@ikijs/format";

/** Both brows up (+) or down (−), in BrowY units. */
function browsY(y: number): IkiExpressionParameter[] {
  return [
    { parameter: P.BrowLeftY, value: y, blend: "add" },
    { parameter: P.BrowRightY, value: y, blend: "add" },
  ];
}

/**
 * Both brows tilted as a mirror pair: + drops the inner ends (angry), − lifts
 * them (sad). Brow angles are raw per side and CCW-positive on screen, and the
 * character's left brow sits at +x, so its inner end is its screen-left end,
 * which a CCW turn drops; the right brow's inner end is its screen-right end,
 * which a CCW turn lifts. A mirror pair therefore takes opposite signs.
 */
function browsTilt(innerDown: number): IkiExpressionParameter[] {
  return [
    { parameter: P.BrowLeftAngle, value: innerDown, blend: "add" },
    { parameter: P.BrowRightAngle, value: -innerDown, blend: "add" },
  ];
}

function cheek(value: number): IkiExpressionParameter {
  return { parameter: P.Cheek, value, blend: "add" };
}

/** The expressions a drawn eye set can belong to (`options.eyeSets`): every
 *  rig emits `laugh` and `surprised`, and `squeeze` exists exactly when its set
 *  does, so a set is never tied to an expression the model lacks. */
export const EYE_SET_EXPRESSIONS = ["squeeze", "laugh", "surprised"] as const;

/** The parameter that shows an expression's drawn eye set, 0..1. */
export const eyeSetParameter = (expression: string): string =>
  `ParamEyeSet${expression.charAt(0).toUpperCase()}${expression.slice(1)}`;

/** The set's overwrite-to-1 term: the same on all three expressions, absent
 *  from a model that does not declare the parameter (`defaultExpressions`). */
const eyeSetTerm = (expression: string): IkiExpressionParameter => ({
  parameter: eyeSetParameter(expression),
  value: 1,
  blend: "overwrite",
});

/** A rig with a set swaps expressions in about seven frames at 60 fps rather
 *  than dissolving over the default 0.4 s; the set's own expression also leaves
 *  quickly. */
const EYE_SET_FADE_IN = 0.12;
const EYE_SET_FADE_OUT = 0.2;

const BROWS = [P.BrowLeftY, P.BrowRightY, P.BrowLeftAngle, P.BrowRightAngle];

interface DefaultExpression extends IkiExpression {
  /** The parameters its look rests on: a model that declares none of them
   *  could not show what the description promises, so it goes without. */
  needs?: string[];
}

// A model declares the brows, the gaze and Cheek only with the layers they
// move, so `defaultExpressions` filters these terms, and leaves out an entry
// whose look rests on a missing part: shy on the blush, angry and sad on the
// brows, squeeze on its drawn eye set. Every entry keeps a term on EyeOpen, MouthOpenY or MouthForm, which
// the rig always declares, so a kept one is never emptied (`parseIkiModel`
// would reject one that was).
const EXPRESSIONS: DefaultExpression[] = [
  {
    id: "smile",
    description:
      "Smiling and pleased: warm, friendly, content. For greetings, thanks, agreement and gentle happiness.",
    parameters: [
      { parameter: P.MouthForm, value: 1, blend: "add" },
      ...browsY(0.25),
      cheek(0.4),
    ],
  },
  {
    id: "laugh",
    description:
      "Laughing, eyes shut and mouth open: delighted, amused. For jokes, playfulness and big joy.",
    parameters: [
      { parameter: P.EyeOpenLeft, value: 0, blend: "multiply" },
      { parameter: P.EyeOpenRight, value: 0, blend: "multiply" },
      // Shut into the arch of a laughing eye, where the model has upper
      // lashes to draw it with.
      { parameter: P.EyeSmileLeft, value: 1, blend: "add" },
      { parameter: P.EyeSmileRight, value: 1, blend: "add" },
      { parameter: P.MouthForm, value: 1, blend: "add" },
      { parameter: P.MouthOpen, value: 0.8, blend: "overwrite" },
      ...browsY(0.4),
      cheek(0.65),
      eyeSetTerm("laugh"),
    ],
  },
  {
    id: "angry",
    description:
      "Angry or annoyed, frowning. For irritation, frustration, indignation or scolding.",
    needs: BROWS,
    parameters: [
      ...browsY(-0.5),
      ...browsTilt(0.8),
      { parameter: P.MouthForm, value: -0.9, blend: "add" },
    ],
  },
  {
    id: "sad",
    description:
      "Sad or disappointed, downcast. For sorrow, regret, apology or sympathy.",
    needs: BROWS,
    parameters: [
      ...browsY(0.35),
      ...browsTilt(-0.8),
      { parameter: P.MouthForm, value: -0.8, blend: "add" },
    ],
  },
  {
    id: "surprised",
    description:
      "Surprised, mouth dropped open: startled, amazed. For shock, sudden news or disbelief.",
    parameters: [
      ...browsY(0.8),
      { parameter: P.MouthOpen, value: 0.9, blend: "overwrite" },
      eyeSetTerm("surprised"),
    ],
  },
  {
    id: "shy",
    description:
      "Shy or embarrassed: bashful, flustered. For being praised, teased or caught off guard.",
    needs: [P.Cheek],
    parameters: [
      cheek(1),
      // Gaze down.
      { parameter: P.EyeballY, value: -0.65, blend: "add" },
      { parameter: P.MouthForm, value: 0.4, blend: "add" },
      ...browsTilt(-0.25),
    ],
  },
  {
    id: "nervous",
    description:
      "Nervous or worried: uneasy, tense, unsure. For a risky choice, waiting on an outcome or a close call ahead.",
    // The brows or the glance: the mouth alone would be a plain frown.
    needs: [...BROWS, P.EyeballX],
    parameters: [
      ...browsY(0.3),
      ...browsTilt(-0.6),
      // The brows may hide under the bangs, so the mouth and a glance away
      // carry the look too. No MouthOpen: held at a sliver, the two-drawing
      // mouth would show both drawings at once.
      { parameter: P.MouthForm, value: -0.6, blend: "add" },
      { parameter: P.EyeballX, value: 0.45, blend: "add" },
      { parameter: P.EyeballY, value: -0.2, blend: "add" },
    ],
  },
  {
    id: "relieved",
    description:
      "Relieved, the tension let go: eyes softened into a small smile. For a narrow escape, a risk that paid off or good news after worry.",
    parameters: [
      { parameter: P.EyeOpenLeft, value: 0.5, blend: "multiply" },
      { parameter: P.EyeOpenRight, value: 0.5, blend: "multiply" },
      { parameter: P.EyeSmileLeft, value: 0.5, blend: "add" },
      { parameter: P.EyeSmileRight, value: 0.5, blend: "add" },
      { parameter: P.MouthForm, value: 0.7, blend: "add" },
      ...browsY(0.1),
      ...browsTilt(-0.5),
      cheek(0.2),
    ],
  },
  {
    id: "squeeze",
    description:
      "Eyes squeezed tightly shut, the (>_<) face: flustered, overwhelmed, bracing, 'ugh!'. For embarrassment, frustration and a cute wince.",
    needs: [eyeSetParameter("squeeze")],
    // The old eye shuts as the drawn one fades in.
    parameters: [
      { parameter: P.EyeOpenLeft, value: 0, blend: "multiply" },
      { parameter: P.EyeOpenRight, value: 0, blend: "multiply" },
      eyeSetTerm("squeeze"),
    ],
  },
];

/** The default expressions a model with the `declared` parameters can show,
 *  each keeping only its terms on them, in table order. */
export function defaultExpressions(
  declared: ReadonlySet<string>,
): IkiExpression[] {
  // The player fades by the incoming expression's `fadeIn`, so with a set on
  // the rig every expression takes the short one: leaving drawn eyes for
  // another expression would otherwise hold them for the default 0.4 s.
  const hasSet = EYE_SET_EXPRESSIONS.some((id) =>
    declared.has(eyeSetParameter(id)),
  );
  return EXPRESSIONS.filter(
    (e) => e.needs === undefined || e.needs.some((id) => declared.has(id)),
  ).map(({ needs: _needs, ...e }) => ({
    ...e,
    ...(hasSet ? { fadeIn: EYE_SET_FADE_IN } : {}),
    ...((EYE_SET_EXPRESSIONS as readonly string[]).includes(e.id) &&
    declared.has(eyeSetParameter(e.id))
      ? { fadeOut: EYE_SET_FADE_OUT }
      : {}),
    parameters: e.parameters.filter((t) => declared.has(t.parameter)),
  }));
}

/**
 * The motions every model plays, one clip per group: a host plays (`Nod`, 0).
 * AngleX, AngleY and AngleZ are always declared; the body's are not, and
 * `defaultMotions` filters them out. AngleY −30
 * looks down and +30 up, so a nod dips negative; AngleZ + tilts the top of
 * the head toward the viewer's right.
 */
const MOTIONS: Record<string, IkiMotionClip[]> = {
  Nod: [
    {
      description: "Nods yes: agreement, acknowledgement, understanding.",
      duration: 1,
      curves: [
        {
          parameter: P.AngleY,
          keys: [
            [0, 0],
            [0.3, -18],
            [0.6, 4],
            [0.8, -1],
            [1, 0],
          ],
        },
      ],
    },
  ],
  Shake: [
    {
      description: "Shakes the head no: disagreement, refusal, disbelief.",
      duration: 1.2,
      // The first swing peaks at 0.2 s, which the default fade would still
      // be damping.
      fadeIn: 0.15,
      curves: [
        {
          parameter: P.AngleX,
          keys: [
            [0, 0],
            [0.2, -18],
            [0.45, 18],
            [0.7, -16],
            [0.95, 10],
            [1.2, 0],
          ],
        },
      ],
    },
  ],
  Tilt: [
    {
      description:
        "Tilts the head to one side and back: curiosity, puzzlement, a question.",
      duration: 1.4,
      curves: [
        {
          parameter: P.AngleZ,
          keys: [
            [0, 0],
            [0.35, 20],
            [1, 20],
            [1.4, 0],
          ],
        },
      ],
    },
  ],
  // The three below also move the body, where the model has one
  // (`defaultMotions` drops a curve on an undeclared parameter). BodyAngleY
  // + rises and − bows. Flinch and Bounce peak sooner than the default fade
  // would let them, so they set their own.
  Flinch: [
    {
      description:
        "Flinches back in a short start: a sudden scare, a jolt, something going wrong at once.",
      duration: 0.7,
      fadeIn: 0.05,
      fadeOut: 0.2,
      curves: [
        {
          parameter: P.AngleY,
          keys: [
            [0, 0],
            [0.08, 8],
            [0.3, 5],
            [0.7, 0],
          ],
        },
        {
          parameter: P.BodyAngleY,
          keys: [
            [0, 0],
            [0.08, 4],
            [0.3, 2],
            [0.7, 0],
          ],
        },
      ],
    },
  ],
  Bounce: [
    {
      description:
        "Bounces twice with excitement: cheering, celebrating, a win or big joy.",
      duration: 1,
      fadeIn: 0.1,
      curves: [
        {
          parameter: P.BodyAngleY,
          keys: [
            [0, 0],
            [0.15, 6],
            [0.3, 0],
            [0.45, 6],
            [0.6, 0],
            [1, 0],
          ],
        },
        {
          parameter: P.AngleY,
          keys: [
            [0, 0],
            [0.18, 6],
            [0.33, -2],
            [0.48, 6],
            [0.63, -2],
            [1, 0],
          ],
        },
      ],
    },
  ],
  Droop: [
    {
      description:
        "Droops the head and slumps, then slowly recovers: defeat, disappointment, a deflated sigh.",
      duration: 2.4,
      curves: [
        {
          parameter: P.AngleY,
          keys: [
            [0, 0],
            [0.5, -20],
            [1.6, -18],
            [2.4, 0],
          ],
        },
        {
          parameter: P.AngleZ,
          keys: [
            [0, 0],
            [0.5, 4],
            [1.6, 4],
            [2.4, 0],
          ],
        },
        {
          parameter: P.BodyAngleY,
          keys: [
            [0, 0],
            [0.6, -4],
            [1.6, -4],
            [2.4, 0],
          ],
        },
      ],
    },
  ],
};

/**
 * The Wave: the right hand raised, rocked three times, lowered. Declared only
 * with the pose forearm's three parameters, because the validator rejects a
 * curve on an undeclared parameter and a bust has none of them (`defaultMotions`).
 * The switch is `linear` and ramps over the clip's first and last 0.15 s; the
 * clip's `fadeIn` / `fadeOut` equal that ramp, because a clip's fade blends
 * every curve, the switch included, and the absent fade (0.4 s) would stretch
 * the crossfade. Every curve is keyed 0 at both ends, so the clip starts and
 * ends at rest. The values are our own, picked by eye on street.
 */
const WAVE: Record<string, IkiMotionClip[]> = {
  Wave: [
    {
      description:
        "Waves hello with the right hand: greeting, goodbye, getting attention.",
      duration: 2.2,
      fadeIn: 0.15,
      fadeOut: 0.15,
      curves: [
        {
          parameter: P.ArmPoseRight,
          interpolation: "linear",
          keys: [
            [0, 0],
            [0.15, 1],
            [2.05, 1],
            [2.2, 0],
          ],
        },
        {
          parameter: P.ArmRight,
          keys: [
            [0, 0],
            [0.4, 10],
            [1.8, 10],
            [2.2, 0],
          ],
        },
        {
          parameter: P.ArmPoseAngleRight,
          keys: [
            [0, 0],
            [0.5, 0],
            [0.7, 12],
            [1.0, -12],
            [1.3, 12],
            [1.7, 0],
            [2.2, 0],
          ],
        },
      ],
    },
  ],
};

/** Each clip of `table` keeping only its curves on the `declared` parameters. */
function keepDeclaredCurves(
  table: Record<string, IkiMotionClip[]>,
  declared: ReadonlySet<string>,
): Record<string, IkiMotionClip[]> {
  return Object.fromEntries(
    Object.entries(table).map(([group, clips]) => [
      group,
      clips.map((clip) => ({
        ...clip,
        curves: clip.curves.filter((c) => declared.has(c.parameter)),
      })),
    ]),
  );
}

/**
 * The loops every model declares, one clip per group: a host switches to one
 * with `setLoop`. A loop takes from the procedural idle the head and gaze
 * parameters it animates and leaves it the rest. Listening keys the tilt and
 * the nod, so the turn and the eyes stay the idle's: saccades, a host's gaze
 * target and the head's turn toward it keep working (the head no longer
 * follows a target up and down while listening). Its nods are a few degrees,
 * far smaller than the `Nod` motion's 18, which still plays over the loop,
 * and sit unevenly inside one long clip (a single nod, then a double one) so
 * the loop does not tick like a metronome; the body already follows the
 * head's tilt. Thinking keys all
 * five head and gaze parameters, so the head does not follow gaze picks the
 * loop hides. Every curve starts and ends on one value at a turning point, so
 * a `smooth` curve, which rests at its first and last key, loops without a
 * hitch. Keys stay inside the parameter's range, because a loop key outside
 * it stalls a switch. No `Idle` (the procedural idle is the default) and no
 * `Speaking` (lip-sync is the host's). AngleZ + tilts the top of the head
 * toward the viewer's right, AngleX + turns it toward the viewer's right and
 * AngleY + looks up.
 */
const LOOPS: Record<string, IkiMotionClip[]> = {
  Listening: [
    {
      description:
        "Listening with the head tilted a little, nodding along now and then: attentive, taking it in. For while the user is speaking or typing.",
      duration: 18,
      curves: [
        {
          parameter: P.AngleY,
          keys: [
            [0, 0],
            [2.2, 1],
            [3.6, 0.6],
            [3.9, -5],
            [4.2, 1.2],
            [4.5, 0],
            [5.8, 0.8],
            [8, 0.2],
            [10, 1.2],
            [13.2, 0.5],
            [13.5, -5],
            [13.8, 0.8],
            [14.1, -3],
            [14.4, 1],
            [14.8, 0.2],
            [16.5, 0.8],
            [18, 0],
          ],
        },
        {
          parameter: P.AngleZ,
          keys: [
            [0, 7.8],
            [2.4, 10.4],
            [4.8, 8.5],
            [7.5, 10.8],
            [10, 8.2],
            [13, 11.1],
            [15.6, 8.8],
            [18, 7.8],
          ],
        },
      ],
    },
  ],
  Thinking: [
    {
      description:
        "Thinking it over, looking up and aside with the head tilted: pondering, recalling, working something out. For the wait before a reply.",
      duration: 9,
      curves: [
        {
          parameter: P.AngleX,
          keys: [
            [0, 9],
            [3.5, 11],
            [9, 9],
          ],
        },
        {
          parameter: P.AngleY,
          keys: [
            [0, 5],
            [5, 7],
            [9, 5],
          ],
        },
        {
          parameter: P.AngleZ,
          keys: [
            [0, -6],
            [4.5, -8],
            [9, -6],
          ],
        },
        {
          parameter: P.EyeballX,
          keys: [
            [0, 0.55],
            [4, 0.65],
            [9, 0.55],
          ],
        },
        {
          parameter: P.EyeballY,
          keys: [
            [0, 0.45],
            [5.5, 0.55],
            [9, 0.45],
          ],
        },
      ],
    },
  ],
};

/** The loops a model with the `declared` parameters can switch to: each clip
 *  keeping only its curves on them (the head's are always declared, so no clip
 *  empties). */
export function defaultLoops(
  declared: ReadonlySet<string>,
): Record<string, IkiMotionClip[]> {
  return keepDeclaredCurves(LOOPS, declared);
}

/** The motions a model with the `declared` parameters can play: each clip
 *  keeping only its curves on them (the head's are always declared, so no
 *  clip empties), and the Wave when the right arm, its pose switch and its
 *  pose angle are all declared. */
export function defaultMotions(
  declared: ReadonlySet<string>,
): Record<string, IkiMotionClip[]> {
  const motions = keepDeclaredCurves(MOTIONS, declared);
  const waves = [P.ArmRight, P.ArmPoseRight, P.ArmPoseAngleRight].every((id) =>
    declared.has(id),
  );
  return waves ? { ...motions, ...WAVE } : motions;
}

/** The default expressions, motions and loops for a model that declares the
 *  `declared` parameter ids: what the auto-rig writes into every model. */
export function defaultAnimations(declared: ReadonlySet<string>): {
  expressions: IkiExpression[];
  motions: Record<string, IkiMotionClip[]>;
  loops: Record<string, IkiMotionClip[]>;
} {
  return {
    expressions: defaultExpressions(declared),
    motions: defaultMotions(declared),
    loops: defaultLoops(declared),
  };
}
