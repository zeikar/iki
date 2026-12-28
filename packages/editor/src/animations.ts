/**
 * The expressions, motions and loops an auto-rigged model declares, each with
 * a description a host (an LLM, say) picks it by.
 *
 * The values are our own, picked by eye on five corpus characters and a full
 * body (2026-12), the Wave on street, Listening and Thinking on the six corpus
 * characters (2026-12). A term's blend follows its parameter: EyeOpen
 * multiplies, so the procedural blink keeps running under it (at 0 the eyes
 * stay shut); MouthOpenY overwrites, and a host's lip-sync, written after the
 * expression, wins; everything else adds onto a parameter that rests at 0,
 * clamped to its range. The motions open on a small move the default fade would
 * still be damping, so each sets its own fade in; the expressions play with the
 * format's `DEFAULT_FADE_SECONDS`, and a loop's absent fade is the full
 * `DEFAULT_FADE_SECONDS`.
 * No curve sets an interpolation, so every one is smooth.
 */

import {
  StandardParameter as P,
  type IkiExpression,
  type IkiExpressionParameter,
  type IkiMotionClip,
  type IkiMotionCurve,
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

/** Both eyes held at `open` of what the blink leaves them. */
function eyesOpen(open: number): IkiExpressionParameter[] {
  return [
    { parameter: P.EyeOpenLeft, value: open, blend: "multiply" },
    { parameter: P.EyeOpenRight, value: open, blend: "multiply" },
  ];
}

/** The arch both eyes shut into, where the model has upper lashes to draw it
 *  with: at 1 even a blink is a smiling one. */
function eyesSmile(value: number): IkiExpressionParameter[] {
  return [
    { parameter: P.EyeSmileLeft, value, blend: "add" },
    { parameter: P.EyeSmileRight, value, blend: "add" },
  ];
}

/** Both upper lids slanted: − brings the inner ends down (a glare), + the
 *  outer ones (sad). It shows where bangs hide the brows. */
function lids(form: number): IkiExpressionParameter[] {
  return [
    { parameter: P.EyeFormLeft, value: form, blend: "add" },
    { parameter: P.EyeFormRight, value: form, blend: "add" },
  ];
}

/** The terms of `[parameter, value]` pairs, those at 0 left out. */
const adds = (
  ...pairs: [parameter: string, value: number][]
): IkiExpressionParameter[] =>
  pairs
    .filter(([, value]) => value !== 0)
    .map(([parameter, value]) => ({ parameter, value, blend: "add" }));

/** The mouth's shape: `form` a smile (+) or a frown (−), and what a lip set
 *  adds to it, `width` pursed (−) or pulled apart (+), `x` to the viewer's
 *  right (+), `corner` the character's left corner up (+) or the right (−). A
 *  model without those three keeps `form`, or `plainForm` where it is set. */
const mouth = (
  form: number,
  { width = 0, x = 0, corner = 0 } = {},
): IkiExpressionParameter[] =>
  adds(
    [P.MouthForm, form],
    [P.MouthWidth, width],
    [P.MouthX, x],
    [P.MouthCorner, corner],
  );

/** Where the eyes look: + toward the viewer's right and up. */
const gaze = (x: number, y: number): IkiExpressionParameter[] =>
  adds([P.EyeballX, x], [P.EyeballY, y]);

/** The head's posture, on top of what the idle, a loop or a motion does with
 *  it: + turns toward the viewer's right, looks up, and tilts the top toward
 *  the viewer's right. */
const head = (x: number, y: number, z: number): IkiExpressionParameter[] =>
  adds([P.AngleX, x], [P.AngleY, y], [P.AngleZ, z]);

/** The form an expression's id must have to carry an eye set: a plain
 *  identifier (the rule `checkExtraParameters` uses for ids), so
 *  `eyeSetParameter`, the `eyes_<expression>` part ids and a directory named
 *  after it are always valid. */
export const isEyeSetExpressionId = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(id);

/** The parameter that shows an expression's drawn eye set, 0..1. */
export const eyeSetParameter = (expression: string): string =>
  `ParamEyeSet${expression.charAt(0).toUpperCase()}${expression.slice(1)}`;

/** The set's overwrite-to-1 term, the same on every expression with a set
 *  (`withEyeSets`). */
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

interface DefaultExpression extends IkiExpression {
  /** The parameters its look rests on: a model that declares none of them
   *  could not show what the description promises, so it goes without. */
  needs?: string[];
  /** MouthForm on a mouth without MouthWidth, MouthX and MouthCorner, where a
   *  look those carry is all in the smile. */
  plainForm?: number;
}

// A model declares the brows, the gaze, the lids' slant and Cheek only with the
// layers they move, so `defaultExpressions` filters these terms, and leaves out
// an entry whose look rests on a missing part: shy on the blush or the glance.
// The others keep their lids, mouth and head, which every rig declares, so a
// kept one is never emptied (`parseIkiModel` would reject one that was).
const EXPRESSIONS: DefaultExpression[] = [
  {
    id: "smile",
    description:
      "Smiling and pleased: warm, friendly, content. For greetings, thanks, agreement and gentle happiness.",
    parameters: [
      ...eyesOpen(0.85),
      ...eyesSmile(1),
      ...lids(0.3),
      ...mouth(0.75),
      ...browsY(0.25),
      cheek(0.5),
    ],
  },
  {
    id: "laugh",
    description:
      "Laughing, eyes shut and mouth open: delighted, amused. For jokes, playfulness and big joy.",
    parameters: [
      ...eyesOpen(0),
      ...eyesSmile(1),
      ...mouth(1),
      { parameter: P.MouthOpen, value: 0.95, blend: "overwrite" },
      ...browsY(0.4),
      cheek(0.65),
      ...head(0, 4, 0),
    ],
  },
  {
    id: "wink",
    description:
      "Winking, one eye shut over a smile: playful, teasing, a shared secret. For a joke between friends, a hint or a cheeky line.",
    // The other eye keeps its blink.
    parameters: [
      { parameter: P.EyeOpenLeft, value: 0, blend: "multiply" },
      { parameter: P.EyeSmileLeft, value: 1, blend: "add" },
      ...mouth(0.65, { corner: 0.2 }),
      { parameter: P.BrowLeftY, value: -0.35, blend: "add" },
      { parameter: P.BrowRightY, value: 0.4, blend: "add" },
      cheek(0.5),
      ...head(0, 0, 7),
    ],
  },
  {
    id: "angry",
    description:
      "Angry or annoyed, glaring from under the brows. For irritation, frustration, indignation or scolding.",
    // The chin down and the eyes up again: the glare.
    parameters: [
      ...eyesOpen(0.88),
      ...lids(-1),
      ...gaze(0, 0.35),
      ...mouth(-0.7, { width: -0.2 }),
      ...browsY(-0.6),
      ...browsTilt(1),
      ...head(0, -9, 0),
    ],
  },
  {
    id: "sad",
    description:
      "Sad or disappointed, downcast. For sorrow, regret, apology or sympathy.",
    parameters: [
      ...eyesOpen(0.78),
      ...lids(1),
      ...gaze(0, -0.55),
      ...mouth(-0.8, { width: -0.3 }),
      ...browsY(0.35),
      ...browsTilt(-1),
      ...head(0, -10, 6),
    ],
  },
  {
    id: "surprised",
    description:
      "Surprised, mouth dropped open: startled, amazed. For shock, sudden news or disbelief.",
    parameters: [
      ...browsY(1),
      // A round "o"; without the width, a frown still makes it rounder than a
      // laugh's.
      ...mouth(-0.3, { width: -0.9 }),
      { parameter: P.MouthOpen, value: 0.85, blend: "overwrite" },
      ...head(0, 6, 0),
    ],
  },
  {
    id: "shy",
    description:
      "Shy or embarrassed: bashful, flustered. For being praised, teased or caught off guard.",
    needs: [P.Cheek, P.EyeballX],
    // The face goes one way and the eyes the other, down.
    parameters: [
      ...eyesOpen(0.8),
      ...eyesSmile(1),
      ...lids(0.4),
      ...gaze(-0.55, -0.5),
      ...mouth(0.45, { width: -0.4, x: -0.3 }),
      cheek(1),
      ...browsY(0.1),
      ...browsTilt(-0.4),
      ...head(7, -7, 6),
    ],
  },
  {
    id: "nervous",
    description:
      "Nervous or worried: uneasy, tense, unsure. For a risky choice, waiting on an outcome or a close call ahead.",
    // No MouthOpen: held at a sliver, the two-drawing mouth would show both
    // drawings at once.
    parameters: [
      ...eyesOpen(0.95),
      ...lids(0.7),
      ...gaze(0.7, -0.15),
      ...mouth(-0.6, { width: -0.35 }),
      ...browsY(0.4),
      ...browsTilt(-0.8),
      ...head(-8, 0, 0),
    ],
  },
  {
    id: "relieved",
    description:
      "Relieved or relaxed, the tension let go: eyes gently shut over a small smile. For a narrow escape, a risk that paid off, good news after worry or a calm moment.",
    // Shut on the resting curve, not the laugh's arch.
    parameters: [
      ...eyesOpen(0),
      ...mouth(0.55),
      ...browsY(0.15),
      ...browsTilt(-0.6),
      cheek(0.3),
      ...head(0, -5, 0),
    ],
  },
  {
    id: "smug",
    plainForm: 1,
    description:
      "Smug, half-lidded with a knowing smile and the chin up: proud, teasing, told you so. For boasting, a win or friendly provocation.",
    parameters: [
      ...eyesOpen(0.65),
      ...lids(-0.35),
      ...gaze(0, -0.35),
      ...mouth(0.4, { x: 0.1, corner: 0.5 }),
      { parameter: P.BrowLeftY, value: 0.7, blend: "add" },
      { parameter: P.BrowRightY, value: -0.3, blend: "add" },
      ...browsTilt(0.4),
      ...head(0, 7, -6),
    ],
  },
  {
    id: "unimpressed",
    description:
      "Unimpressed, a flat half-lidded stare: deadpan, bored, doubtful, sleepy. For a bad joke, a dull topic, mild disgust or being tired.",
    parameters: [
      ...eyesOpen(0.5),
      ...gaze(0.25, 0),
      ...mouth(-0.5, { width: -0.15, x: 0.4 }),
      ...browsY(-0.4),
      ...browsTilt(0.2),
      ...head(-6, 0, 0),
    ],
  },
  {
    id: "squeeze",
    description:
      "Eyes squeezed tightly shut, the (>_<) face: flustered, overwhelmed, bracing, 'ugh!'. For embarrassment, frustration and a cute wince.",
    // The old eye shuts as the drawn one fades in.
    parameters: [...eyesOpen(0), ...mouth(-0.55, { width: -0.55 })],
  },
];

/** The default expressions a model with the `declared` parameters can show,
 *  each keeping only its terms on them, in table order. `squeeze` is kept
 *  exactly when `eyeSetExpressions` (the expressions the rig's eye sets name)
 *  names it: its look is the drawn eyes. */
export function defaultExpressions(
  declared: ReadonlySet<string>,
  eyeSetExpressions: readonly string[],
): IkiExpression[] {
  return EXPRESSIONS.filter((e) =>
    e.id === "squeeze"
      ? eyeSetExpressions.includes("squeeze")
      : e.needs === undefined || e.needs.some((id) => declared.has(id)),
  ).map(({ needs: _needs, plainForm, ...e }) => ({
    ...e,
    parameters: e.parameters
      .filter((t) => declared.has(t.parameter))
      .map((t) =>
        plainForm !== undefined &&
        t.parameter === P.MouthForm &&
        !declared.has(P.MouthWidth)
          ? { ...t, value: plainForm }
          : t,
      ),
  }));
}

/** `expressions` with the drawn eye sets applied: each expression named in
 *  `eyeSetExpressions` takes the set's term last and leaves quickly. The player
 *  fades by the incoming expression's `fadeIn`, so with a set on the rig every
 *  expression takes the short one: leaving drawn eyes for another expression
 *  would otherwise hold them for the default 0.4 s. */
export function withEyeSets(
  expressions: readonly IkiExpression[],
  eyeSetExpressions: readonly string[],
): IkiExpression[] {
  if (eyeSetExpressions.length === 0) return [...expressions];
  return expressions.map((e) =>
    eyeSetExpressions.includes(e.id)
      ? {
          ...e,
          fadeIn: EYE_SET_FADE_IN,
          fadeOut: EYE_SET_FADE_OUT,
          parameters: [...e.parameters, eyeSetTerm(e.id)],
        }
      : { ...e, fadeIn: EYE_SET_FADE_IN },
  );
}

type Keys = IkiMotionCurve["keys"];
type Pair = readonly [left: string, right: string];

const curve = (parameter: string, ...keys: Keys): IkiMotionCurve => ({
  parameter,
  keys,
});
/** The same keys on a left and a right parameter. */
const both = (pair: Pair, ...keys: Keys): IkiMotionCurve[] =>
  pair.map((parameter) => curve(parameter, ...keys));

/** `browsTilt` over time: + drops the inner ends. */
const browsTilted = (...keys: Keys): IkiMotionCurve[] => [
  curve(P.BrowLeftAngle, ...keys),
  curve(P.BrowRightAngle, ...keys.map(([t, v]): Keys[number] => [t, 0 - v])),
];

const BROWS: Pair = [P.BrowLeftY, P.BrowRightY];
const EYES_OPEN: Pair = [P.EyeOpenLeft, P.EyeOpenRight];
const EYES_SMILE: Pair = [P.EyeSmileLeft, P.EyeSmileRight];
const LIDS: Pair = [P.EyeFormLeft, P.EyeFormRight];
const ARMS: Pair = [P.ArmLeft, P.ArmRight];
const ELBOWS: Pair = [P.ElbowLeft, P.ElbowRight];

/**
 * The motions every model plays, one clip per group: a host plays (`Nod`, 0).
 * AngleX, AngleY and AngleZ are always declared; the body's, the arms' and the
 * lids' slant are not, and `defaultMotions` filters them out. AngleY −30 looks
 * down and +30 up, so a nod dips negative; AngleZ + tilts the top of the head
 * toward the viewer's right; BodyAngleY − bows and sinks a good deal, + hardly
 * rises, so what is to be seen of the body dips.
 *
 * A clip opens with a small move the other way, the body comes about a tenth
 * of a second after the head, and it settles past rest or slowly. A one-shot
 * replaces what the idle and a loop write, so Nod and Shake leave AngleZ alone:
 * a nod while listening keeps the tilt. An arm's keys stay within ±12, a drawn
 * arm's range. A lid's curve starts and ends open, at 1, and holds the blink
 * off while it plays. A motion with a feeling in it moves the face too, or the
 * body would sulk under a blank one; an expression adds onto that. Nod, Shake,
 * Tilt and Bow leave the mouth and the brows to the expression.
 */
const MOTIONS: Record<string, IkiMotionClip[]> = {
  Nod: [
    {
      description: "Nods yes: agreement, acknowledgement, understanding.",
      duration: 1.1,
      fadeIn: 0.12,
      curves: [
        curve(
          P.AngleY,
          [0, 0],
          [0.12, 4],
          [0.37, -20],
          [0.64, 4],
          [0.86, -2],
          [1.1, 0],
        ),
        curve(P.BodyAngleY, [0, 0], [0.44, -4], [0.74, 1], [1.1, 0]),
      ],
    },
  ],
  Shake: [
    {
      description: "Shakes the head no: disagreement, refusal, disbelief.",
      duration: 1.35,
      fadeIn: 0.1,
      curves: [
        curve(
          P.AngleX,
          [0, 0],
          [0.08, 3],
          [0.28, -19],
          [0.53, 17],
          [0.78, -12],
          [1.02, 5],
          [1.35, 0],
        ),
        curve(
          P.BodyAngleX,
          [0, 0],
          [0.37, -4],
          [0.62, 3.5],
          [0.87, -2.5],
          [1.35, 0],
        ),
      ],
    },
  ],
  Tilt: [
    {
      description:
        "Tilts the head to one side and back: curiosity, puzzlement, a question.",
      duration: 1.7,
      fadeIn: 0.12,
      curves: [
        curve(
          P.AngleZ,
          [0, 0],
          [0.12, -3],
          [0.44, 20],
          [0.65, 17.5],
          [1.2, 17.5],
          [1.7, 0],
        ),
        curve(P.AngleX, [0, 0], [0.46, 6], [1.2, 6], [1.7, 0]),
        curve(P.BodyAngleZ, [0, 0], [0.14, 0], [0.56, 3], [1.3, 3], [1.7, 0]),
      ],
    },
  ],
  Flinch: [
    {
      description:
        "Flinches back in a short start, blinking: a sudden scare, a jolt, something going wrong at once.",
      duration: 0.95,
      fadeIn: 0.05,
      fadeOut: 0.2,
      curves: [
        curve(P.AngleY, [0, 0], [0.12, 13], [0.3, 7], [0.5, 8], [0.95, 0]),
        curve(
          P.BodyAngleY,
          [0, 0],
          [0.06, -5],
          [0.17, 9],
          [0.34, 1],
          [0.55, 3],
          [0.95, 0],
        ),
        ...both(EYES_OPEN, [0, 1], [0.05, 0], [0.16, 0], [0.28, 1], [0.95, 1]),
        ...both(LIDS, [0, 0], [0.16, 0.5], [0.6, 0.5], [0.95, 0]),
        ...both(BROWS, [0, 0], [0.12, 0.8], [0.55, 0.6], [0.95, 0]),
        ...browsTilted([0, 0], [0.14, -0.6], [0.55, -0.6], [0.95, 0]),
        curve(P.MouthForm, [0, 0], [0.12, -0.7], [0.6, -0.6], [0.95, 0]),
        curve(P.MouthWidth, [0, 0], [0.12, -0.7], [0.6, -0.6], [0.95, 0]),
        ...both(ARMS, [0, 0], [0.16, 12], [0.36, 4], [0.6, 5], [0.95, 0]),
      ],
    },
  ],
  Bounce: [
    {
      description:
        "Bounces twice with excitement: cheering, celebrating, a win or big joy.",
      duration: 1.25,
      fadeIn: 0.08,
      curves: [
        curve(
          P.BodyAngleY,
          [0, 0],
          [0.12, -9],
          [0.28, 7],
          [0.44, -9],
          [0.6, 7],
          [0.77, -5],
          [0.95, 2],
          [1.25, 0],
        ),
        curve(
          P.AngleY,
          [0, 0],
          [0.16, -7],
          [0.32, 10],
          [0.48, -7],
          [0.64, 10],
          [0.82, -4],
          [1.25, 0],
        ),
        curve(P.AngleZ, [0, 0], [0.32, 5], [0.64, -5], [1.25, 0]),
        ...both(EYES_SMILE, [0, 0], [0.1, 1], [1.05, 1], [1.25, 0]),
        ...both(BROWS, [0, 0], [0.16, 0.5], [0.9, 0.5], [1.25, 0]),
        curve(P.MouthForm, [0, 0], [0.15, 0.8], [0.95, 0.8], [1.25, 0]),
        curve(P.Cheek, [0, 0], [0.2, 0.5], [0.95, 0.5], [1.25, 0]),
        ...both(
          ARMS,
          [0, 0],
          [0.14, -3],
          [0.32, 12],
          [0.46, 2],
          [0.64, 12],
          [0.82, 1],
          [1.25, 0],
        ),
        ...both(ELBOWS, [0, 0], [0.34, 22], [0.66, 22], [1.25, 0]),
      ],
    },
  ],
  Droop: [
    {
      description:
        "Breathes in, then droops the head and slumps, and slowly recovers: defeat, disappointment, a deflated sigh.",
      duration: 2.8,
      fadeIn: 0.25,
      curves: [
        curve(P.AngleY, [0, 0], [0.35, 4], [0.95, -23], [1.9, -21], [2.8, 0]),
        curve(P.AngleZ, [0, 0], [0.35, 0], [1, 6], [1.9, 6], [2.8, 0]),
        curve(P.BodyAngleY, [0, 0], [0.42, 2], [1.1, -8], [2, -7], [2.8, 0]),
        ...both(
          EYES_OPEN,
          [0, 1],
          [0.45, 1],
          [0.95, 0.5],
          [1.9, 0.55],
          [2.4, 1],
          [2.8, 1],
        ),
        ...both(
          LIDS,
          [0, 0],
          [0.45, 0],
          [0.95, 0.8],
          [1.9, 0.8],
          [2.6, 0],
          [2.8, 0],
        ),
        ...both(BROWS, [0, 0], [0.45, 0.1], [1, 0.3], [1.9, 0.3], [2.8, 0]),
        ...browsTilted([0, 0], [0.45, 0], [1, -0.9], [1.9, -0.9], [2.8, 0]),
        curve(
          P.MouthForm,
          [0, 0],
          [0.45, 0],
          [1, -0.9],
          [1.9, -0.9],
          [2.6, 0],
          [2.8, 0],
        ),
        ...both(ARMS, [0, 0], [0.45, 3], [1.1, -4], [2, -4], [2.8, 0]),
      ],
    },
  ],
  Wink: [
    {
      description:
        "Winks once and smiles: playful, a shared secret, just kidding.",
      duration: 1.2,
      fadeIn: 0.08,
      fadeOut: 0.25,
      curves: [
        curve(P.EyeOpenLeft, [0, 1], [0.12, 0], [0.72, 0], [0.9, 1], [1.2, 1]),
        // Held open, or a blink of the idle's could make it two eyes.
        curve(P.EyeOpenRight, [0, 1], [1.2, 1]),
        curve(P.EyeSmileLeft, [0, 0], [0.08, 1], [0.92, 1], [1.2, 0]),
        curve(P.AngleZ, [0, 0], [0.1, -2], [0.34, 11], [0.76, 9], [1.2, 0]),
        curve(P.MouthForm, [0, 0], [0.16, 0.65], [0.8, 0.65], [1.2, 0]),
        curve(P.MouthCorner, [0, 0], [0.16, 0.2], [0.8, 0.2], [1.2, 0]),
        curve(P.BrowLeftY, [0, 0], [0.12, -0.35], [0.72, -0.35], [1.2, 0]),
        curve(P.BrowRightY, [0, 0], [0.16, 0.4], [0.72, 0.4], [1.2, 0]),
        curve(P.Cheek, [0, 0], [0.2, 0.5], [0.8, 0.5], [1.2, 0]),
        curve(
          P.BodyAngleZ,
          [0, 0],
          [0.12, 0],
          [0.44, 3],
          [0.82, 2.5],
          [1.2, 0],
        ),
      ],
    },
  ],
  Giggle: [
    {
      description:
        "Giggles with the eyes shut and the shoulders shaking: amused, tickled, holding in a laugh.",
      duration: 1.5,
      fadeIn: 0.1,
      curves: [
        curve(
          P.AngleY,
          [0, 0],
          [0.1, 3],
          [0.28, -8],
          [0.42, -4],
          [0.56, -9],
          [0.7, -4],
          [0.84, -9],
          [1, -4],
          [1.5, 0],
        ),
        curve(
          P.BodyAngleY,
          [0, 0],
          [0.2, -6],
          [0.34, -1.5],
          [0.48, -7],
          [0.62, -2],
          [0.76, -7],
          [0.9, -2],
          [1.05, -4],
          [1.5, 0],
        ),
        curve(P.AngleZ, [0, 0], [0.45, 7], [1, 6], [1.5, 0]),
        ...both(EYES_OPEN, [0, 1], [0.18, 0], [1.05, 0], [1.25, 1], [1.5, 1]),
        ...both(EYES_SMILE, [0, 0], [0.1, 1], [1.25, 1], [1.5, 0]),
        curve(P.MouthForm, [0, 0], [0.18, 0.8], [1.1, 0.8], [1.5, 0]),
        curve(P.Cheek, [0, 0], [0.25, 0.5], [1.1, 0.5], [1.5, 0]),
      ],
    },
  ],
  Bow: [
    {
      description:
        "Bows with the eyes closed: a formal greeting, thanks, an apology, goodbye.",
      duration: 2.4,
      fadeIn: 0.15,
      curves: [
        curve(P.AngleY, [0, 0], [0.15, 3], [0.7, -28], [1.35, -28], [2.4, 0]),
        curve(P.BodyAngleY, [0, 0], [0.2, 1], [0.8, -10], [1.4, -10], [2.4, 0]),
        ...both(
          EYES_OPEN,
          [0, 1],
          [0.3, 1],
          [0.6, 0],
          [1.5, 0],
          [1.85, 1],
          [2.4, 1],
        ),
      ],
    },
  ],
  TurnAway: [
    {
      description:
        "Turns the face away with a huff, eyes shut and pouting, then peeks back: sulking, offended, embarrassed, not wanting to look.",
      duration: 2.4,
      fadeIn: 0.12,
      curves: [
        // The eyes open again on the peek: they look back before the head does.
        ...both(
          EYES_OPEN,
          [0, 1],
          [0.1, 1],
          [0.24, 0],
          [1.2, 0],
          [1.4, 0.85],
          [1.8, 0.85],
          [2.1, 1],
          [2.4, 1],
        ),
        curve(
          P.EyeballX,
          [0, 0],
          [0.12, -0.5],
          [0.5, -0.6],
          [1.15, -0.6],
          [1.4, 0.6],
          [1.75, 0.5],
          [2.4, 0],
        ),
        ...both(LIDS, [0, 0], [1.2, 0], [1.4, -0.5], [1.8, -0.5], [2.4, 0]),
        ...both(
          BROWS,
          [0, 0],
          [0.3, -0.5],
          [1.2, -0.5],
          [1.45, 0.1],
          [1.8, 0.1],
          [2.4, 0],
        ),
        ...browsTilted(
          [0, 0],
          [0.3, 0.9],
          [1.2, 0.9],
          [1.5, 0.3],
          [1.8, 0.3],
          [2.4, 0],
        ),
        curve(P.MouthForm, [0, 0], [0.32, -0.8], [1.75, -0.8], [2.4, 0]),
        curve(P.MouthWidth, [0, 0], [0.32, -0.6], [1.75, -0.6], [2.4, 0]),
        curve(P.Cheek, [0, 0], [0.5, 0.6], [1.8, 0.6], [2.4, 0]),
        curve(
          P.AngleX,
          [0, 0],
          [0.12, 3],
          [0.5, -24],
          [0.72, -21],
          [1.65, -21],
          [2.4, 0],
        ),
        curve(P.AngleY, [0, 0], [0.5, 6], [1.65, 5], [2.4, 0]),
        curve(
          P.BodyAngleX,
          [0, 0],
          [0.15, 1],
          [0.62, -6],
          [1.75, -5],
          [2.4, 0],
        ),
      ],
    },
  ],
};

/**
 * The Wave: the right hand raised, waved to and fro, lowered. Declared only
 * with the pose forearm's three parameters, because the validator rejects a
 * curve on an undeclared parameter and a bust has none of them
 * (`defaultMotions`). The switch is the raise itself (`forearm-pose.ts`), so
 * it eases like any other curve: up in 0.4 s, down in half a second. The hand
 * leads, tipping well out and less far in, where the face is, and the waves
 * die down; the upper arm gives against it, and the head and the body lean
 * away once and settle. Every curve is keyed 0 at both ends, so the clip
 * starts and ends at rest. The values are our own, picked by eye on ember.
 */
const WAVE: Record<string, IkiMotionClip[]> = {
  Wave: [
    {
      description:
        "Waves hello with the right hand: greeting, goodbye, getting attention.",
      duration: 2.9,
      fadeIn: 0.1,
      fadeOut: 0.15,
      curves: [
        curve(
          P.ArmPoseRight,
          [0, 0],
          [0.1, 0],
          [0.5, 1],
          [2.2, 1],
          [2.7, 0],
          [2.9, 0],
        ),
        curve(
          P.ArmRight,
          [0, 0],
          [0.12, -2],
          [0.52, 14],
          [0.78, 10],
          [1.04, 13],
          [1.3, 10],
          [1.56, 12.5],
          [1.82, 10],
          [2.15, 11],
          [2.68, -1],
          [2.9, 0],
        ),
        curve(
          P.ArmPoseAngleRight,
          [0, 0],
          [0.3, -5],
          [0.62, 13],
          [0.88, -8],
          [1.14, 13],
          [1.4, -7],
          [1.66, 11],
          [1.92, -4],
          [2.2, 3],
          [2.6, 0],
          [2.9, 0],
        ),
        // The head tilts away from the raised hand, the body after it.
        curve(P.AngleY, [0, 0], [0.14, -3], [0.55, 4], [2.1, 2], [2.9, 0]),
        curve(P.AngleZ, [0, 0], [0.12, -1.5], [0.58, 8], [2.15, 7], [2.9, 0]),
        curve(
          P.BodyAngleZ,
          [0, 0],
          [0.18, -0.5],
          [0.7, 3],
          [2.25, 2.6],
          [2.9, 0],
        ),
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
 * far smaller than the `Nod` motion's 20, which still plays over the loop,
 * and sit unevenly inside one long clip (a single nod, then a double one) so
 * the loop does not tick like a metronome; the body already follows the
 * head's tilt. Thinking keys all five head and gaze parameters, so the head
 * does not follow gaze picks the loop hides. Swaying leaves the turn and the
 * eyes to the idle. Every curve starts and ends on one value at a turning
 * point, so a `smooth` curve, which rests at its first and last key, loops
 * without a hitch. Keys stay inside the parameter's range, because a loop key outside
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
  // Two sways, 0.6 s a beat. The body crosses the middle before the head and
  // both turn back on the beat, so the seam falls on a turning point.
  Swaying: [
    {
      description:
        "Swaying side to side to a beat: singing along, humming, enjoying music. For a song, a cheerful break or waiting in a good mood.",
      duration: 4.8,
      curves: [
        curve(
          P.AngleZ,
          [0, -9],
          [0.7, 0],
          [1.2, 9],
          [1.9, 0],
          [2.4, -9],
          [3.1, 0],
          [3.6, 9],
          [4.3, 0],
          [4.8, -9],
        ),
        curve(
          P.BodyAngleZ,
          [0, -6],
          [0.45, 0],
          [1.2, 6],
          [1.65, 0],
          [2.4, -6],
          [2.85, 0],
          [3.6, 6],
          [4.05, 0],
          [4.8, -6],
        ),
        curve(
          P.AngleY,
          [0, -3],
          [0.6, 3],
          [1.2, -3],
          [1.8, 3],
          [2.4, -3],
          [3, 3],
          [3.6, -3],
          [4.2, 3],
          [4.8, -3],
        ),
        curve(
          P.BodyAngleY,
          [0, -3],
          [0.55, 1.5],
          [1.2, -3],
          [1.75, 1.5],
          [2.4, -3],
          [2.95, 1.5],
          [3.6, -3],
          [4.15, 1.5],
          [4.8, -3],
        ),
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
