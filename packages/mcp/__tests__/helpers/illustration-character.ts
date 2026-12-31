import path from "node:path";
import sharp from "sharp";
import { dilate, type Mask } from "../../src/illustration";
import { FACE_FEATURE_PARTS } from "../../src/illustration-face-features";

/**
 * A synthetic bust drawn the way a finished character picture is: flat
 * colours with dark outlines on a flat backdrop. Back hair behind the head,
 * two tails hanging from a knot each, ears, a face with two drawn eyes (a
 * white, an iris disc with a pupil and a highlight, a winged upper lash, a
 * lower lid line and a crease above), two brows, a nose and a mouth mark, a
 * hair cap with a sawtooth fringe over the forehead and one strand hanging
 * from it through the right brow, a neck and a torso.
 *
 * Drawn at half size (550 px) so the loader scales it to the 1100 canvas
 * with soft edges, as a real picture arrives. Shapes are given in canvas px
 * so the landmarks below read straight off them.
 */

type RGB = [number, number, number];

export interface CharacterColours {
  backdrop: RGB;
  ink: RGB;
  hair: RGB;
  hairShadow: RGB;
  hairHighlight: RGB;
  skin: RGB;
  skinShadow: RGB;
  torso: RGB;
  ribbon: RGB;
  iris: RGB;
  pupil: RGB;
}

export const PINK_ON_PEACH: CharacterColours = {
  backdrop: [235, 240, 250],
  ink: [70, 40, 50],
  hair: [240, 150, 175],
  hairShadow: [205, 115, 145],
  hairHighlight: [255, 200, 215],
  skin: [255, 232, 215],
  skinShadow: [240, 205, 190],
  torso: [80, 90, 160],
  ribbon: [210, 40, 60],
  iris: [70, 130, 180],
  pupil: [35, 50, 80],
};

/** Hair and skin close in hue: the case one colour test cannot split. */
export const ORANGE_ON_WARM: CharacterColours = {
  backdrop: [240, 240, 235],
  ink: [90, 45, 30],
  hair: [230, 130, 60],
  hairShadow: [195, 100, 45],
  hairHighlight: [250, 175, 100],
  skin: [250, 205, 170],
  skinShadow: [230, 180, 145],
  torso: [70, 120, 90],
  ribbon: [60, 90, 200],
  iris: [60, 140, 110],
  pupil: [30, 60, 45],
};

/** Near-black hair over a dark torso and ink: colour cannot tell them
 *  apart, the landmark regions must. */
export const BLACK_ON_PEACH: CharacterColours = {
  backdrop: [245, 245, 245],
  ink: [25, 20, 30],
  hair: [40, 35, 45],
  hairShadow: [25, 22, 30],
  hairHighlight: [85, 85, 105],
  skin: [255, 232, 215],
  skinShadow: [240, 205, 190],
  torso: [45, 45, 60],
  ribbon: [200, 40, 50],
  iris: [150, 90, 60],
  pupil: [70, 35, 25],
};

const SOURCE = 550;
const SCALE = 1100 / SOURCE;
/** Outline width in source px (4 canvas px). */
const OUTLINE = 2;

type Inside = (x: number, y: number) => boolean;

const ellipse =
  (cx: number, cy: number, rx: number, ry: number): Inside =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

/** |u|^4 + |v|^4 <= 1: a disc squarer than the ellipse of its width and
 *  height. */
const superellipse =
  (cx: number, cy: number, rx: number, ry: number): Inside =>
  (x, y) =>
    ((x - cx) / rx) ** 4 + ((y - cy) / ry) ** 4 <= 1;

const rect =
  (x0: number, y0: number, x1: number, y1: number): Inside =>
  (x, y) =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1;

function polygon(pts: [number, number][]): Inside {
  return (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  };
}

/** The sclera's colour, in every colouring. */
export const WHITE: RGB = [255, 255, 255];

/** The eyes' shapes, about each eye's centre column `cx`. */
export const EYE = {
  R: { cx: 470, outer: -1 },
  L: { cx: 630, outer: 1 },
  /** The white. */
  white: { cy: 432, rx: 24, ry: 19 },
  /** The iris disc, its top under the lash. */
  iris: { cy: 432, rx: 13, ry: 17 },
  pupil: { cy: 436, rx: 5, ry: 8 },
  /** A highlight whose top is under the lash, `dx` from the centre. */
  highlight: { dx: 4, cy: 421, r: 4 },
  /** The upper lash: the outer ellipse less the inner, rows to `bottom`. */
  lashOuter: { cy: 433, rx: 27, ry: 24 },
  lashInner: { cy: 442, rx: 25, ry: 22 },
  lashBottom: 432,
  /** The lower lid's line: rows y0..y1, `half` either side of the centre,
   *  across the iris's bottom and on past the disc both ways. */
  lower: { y0: 446, y1: 449, half: 20 },
  /** A short lower lid within the disc's columns, merging with the disc's
   *  bottom outline and running on under it ("darkIris"). */
  lowerShort: { y0: 448, y1: 451, half: 8 },
  /** "darkIris": the disc as dark as the lash above this row, and an
   *  outline of that ink this thick round its bottom below `outlineFrom`. */
  darkTopTo: 426,
  outline: 2.5,
  outlineFrom: 438,
  /** "flickedLash": a flick rising from the lash's top either side of the
   *  iris, across the columns beside the iris ellipse: its foot on the lash
   *  `foot` px from the centre, its tip `tip` px from it at row `tipY`. */
  flick: { foot: [9, 12], tip: [17, 20], footY: [413, 414], tipY: [398, 399] },
  /** "streakedLash": the streak's rows under the lash's top, from and to. */
  streak: [4, 6],
  /** "greyWhite": a white of warm grey. */
  greyWhite: [228, 222, 222] as RGB,
  /** "bigIris": an iris disc covering most of the white. */
  bigIris: { rx: 23, ry: 19 },
  /** "lidBand": a pale band of lid this many px over the lash's top. */
  lidBand: 3,
  /** "closed": the closed lid's line, the outer ellipse less the inner,
   *  rows from `from`. */
  closedOuter: { cy: 424, rx: 27, ry: 14 },
  closedInner: { cy: 419, rx: 27, ry: 14 },
  closedFrom: 424,
  /** "squareIris": the disc's outline, this many px thick. */
  squareOutline: 2.5,
  /** "shadedWhite": the shade under the lash, this many px thick. */
  shade: 5,
  /** The crease: a thin arc detached above the lash. */
  creaseOuter: { cy: 425, rx: 26, ry: 28 },
  creaseInner: { cy: 429, rx: 26, ry: 28 },
  creaseBottom: 404,
} as const;

/** Inside the upper lash of the eye about `cx` (its wing included). */
export function inLash(cx: number, outer: number, x: number, y: number) {
  const o = EYE.lashOuter;
  const n = EYE.lashInner;
  const crescent =
    y <= EYE.lashBottom &&
    ellipse(cx, o.cy, o.rx, o.ry)(x, y) &&
    !ellipse(cx, n.cy, n.rx, n.ry)(x, y);
  const wing = polygon([
    [cx + outer * 22, 418],
    [cx + outer * 34, 410],
    [cx + outer * 26, 428],
  ]);
  return crescent || wing(x, y);
}

/** A strand hanging from the fringe through the right brow. */
export const STRAND = { x0: 450, x1: 462, y0: 300, y1: 388 };

/** The brows' centrelines, tail first, and their half-width. */
export const BROWS = {
  R: [
    [440, 378],
    [462, 370],
    [486, 367],
    [504, 369],
  ] as [number, number][],
  L: [
    [660, 378],
    [638, 370],
    [614, 367],
    [596, 369],
  ] as [number, number][],
  half: 4,
  /** The left brow's tail, x past this, is drawn pale, half skin. */
  paleTailFrom: 645,
};

/** Within `half` of a polyline. */
function thickLine(pts: [number, number][], half: number): Inside {
  return (x, y) => {
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, ay] = pts[k];
      const [bx, by] = pts[k + 1];
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2),
      );
      if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= half) {
        return true;
      }
    }
    return false;
  };
}

/** Inside the brow drawn on `side`. */
export function inBrow(side: "L" | "R", x: number, y: number): boolean {
  return thickLine(BROWS[side], BROWS.half)(x, y);
}

const mix = (a: RGB, b: RGB, t: number): RGB =>
  a.map((v, k) => Math.round(v * (1 - t) + b[k] * t)) as RGB;

/** How an eye is drawn: `open` (white, iris with pupil and highlight,
 *  winged lash, a lower lid across the iris's bottom, a crease above);
 *  `squareIris` (open, the disc squarer than an ellipse, |u|^4 + |v|^4 <= 1,
 *  outlined in a dark shade of the iris's own colour, so its corners pass
 *  an ellipse of the same width and height); `shadedWhite` (open, a grey
 *  shade on the white under the lash, SHADE px thick);
 *  `lidBand` (open, a pale lid band over the lash instead of the crease);
 *  `darkIris` (open, the disc as dark as the lash at its top and outlined in
 *  that ink at its bottom, a short lower lid joining the outline);
 *  `flickedLash` (`darkIris` without the crease, and a flick rising from
 *  the lash either side of the iris); `streakedLash` (`darkIris`, and a
 *  streak of the iris's colour drawn along the lash, STREAK px under its
 *  top);
 *  `greyWhite` (open, a warm grey white); `bigIris` (open, an iris covering
 *  most of the white); `closed` (one curved line). */
export type EyeStyle =
  | "open"
  | "squareIris"
  | "shadedWhite"
  | "lidBand"
  | "darkIris"
  | "flickedLash"
  | "streakedLash"
  | "greyWhite"
  | "bigIris"
  | "closed";

/** One eye about `cx`, its outer corner toward `outer`, back to front. */
function eyeShapes(
  c: CharacterColours,
  cx: number,
  outer: number,
  style: EyeStyle,
): [Inside, RGB, boolean][] {
  if (style === "closed") {
    const o = EYE.closedOuter;
    const n = EYE.closedInner;
    return [
      [
        (x, y) =>
          y >= EYE.closedFrom &&
          ellipse(cx, o.cy, o.rx, o.ry)(x, y) &&
          !ellipse(cx, n.cy, n.rx, n.ry)(x, y),
        c.ink,
        false,
      ],
    ];
  }
  const w = EYE.white;
  const ir = EYE.iris;
  const p = EYE.pupil;
  const h = EYE.highlight;
  const o = EYE.creaseOuter;
  const n = EYE.creaseInner;
  const darkTop =
    style === "darkIris" || style === "flickedLash" || style === "streakedLash";
  const lo = darkTop ? EYE.lowerShort : EYE.lower;
  const size = style === "bigIris" ? EYE.bigIris : ir;
  const disc =
    style === "squareIris"
      ? superellipse(cx, ir.cy, size.rx, size.ry)
      : ellipse(cx, ir.cy, size.rx, size.ry);
  const sclera = style === "greyWhite" ? EYE.greyWhite : WHITE;
  const out: [Inside, RGB, boolean][] = [
    [ellipse(cx, w.cy, w.rx, w.ry), sclera, false],
    [disc, c.iris, false],
  ];
  if (style === "shadedWhite") {
    const n = EYE.lashInner;
    out.push([
      (x, y) =>
        ellipse(cx, w.cy, w.rx, w.ry)(x, y) &&
        ellipse(cx, n.cy, n.rx, n.ry)(x, y) &&
        !ellipse(cx, n.cy + EYE.shade, n.rx, n.ry)(x, y),
      mix(WHITE, c.ink, 0.45),
      false,
    ]);
  }
  if (style === "squareIris") {
    const t = EYE.squareOutline;
    const inner = superellipse(cx, ir.cy, ir.rx - t, ir.ry - t);
    out.push([
      (x, y) => disc(x, y) && !inner(x, y),
      mix(c.iris, [0, 0, 0], 0.6),
      false,
    ]);
  }
  if (darkTop) {
    const inner = ellipse(cx, ir.cy, ir.rx - EYE.outline, ir.ry - EYE.outline);
    out.push(
      [(x, y) => disc(x, y) && y < EYE.darkTopTo, c.ink, false],
      [
        (x, y) => disc(x, y) && !inner(x, y) && y > EYE.outlineFrom,
        c.ink,
        false,
      ],
    );
  }
  out.push(
    [ellipse(cx, p.cy, p.rx, p.ry), c.pupil, false],
    [ellipse(cx + h.dx, h.cy, h.r, h.r), WHITE, false],
    [(x, y) => inLash(cx, outer, x, y), c.ink, false],
  );
  out.push([rect(cx - lo.half, lo.y0, cx + lo.half, lo.y1), c.ink, false]);
  if (style === "streakedLash") {
    const [from, to] = EYE.streak;
    out.push([
      (x, y) =>
        inLash(cx, outer, x, y) &&
        inLash(cx, outer, x, y - from) &&
        !inLash(cx, outer, x, y - to),
      c.iris,
      false,
    ]);
  }
  if (style === "flickedLash") {
    const k = EYE.flick;
    for (const s of [-1, 1]) {
      out.push([
        polygon([
          [cx + s * k.foot[0], k.footY[0]],
          [cx + s * k.foot[1], k.footY[1]],
          [cx + s * k.tip[1], k.tipY[1]],
          [cx + s * k.tip[0], k.tipY[0]],
        ]),
        c.ink,
        false,
      ]);
    }
  }
  if (style === "lidBand") {
    const l = EYE.lashOuter;
    const band = ellipse(cx, l.cy, l.rx + 1, l.ry + EYE.lidBand);
    out.push([
      (x, y) =>
        y <= EYE.lashBottom &&
        band(x, y) &&
        !ellipse(cx, l.cy, l.rx, l.ry)(x, y),
      mix(c.skin, c.ink, 0.2),
      false,
    ]);
  } else if (style !== "flickedLash") {
    // The flicks' tips would join the crease to the lash.
    out.push([
      (x, y) =>
        y <= EYE.creaseBottom &&
        ellipse(cx, o.cy, o.rx, o.ry)(x, y) &&
        !ellipse(cx, n.cy, n.rx, n.ry)(x, y),
      c.ink,
      false,
    ]);
  }
  return out;
}

/** The features drawn over the face, back to front. */
function features(
  c: CharacterColours,
  eyes: { L?: EyeStyle; R?: EyeStyle },
): [Inside, RGB, boolean][] {
  const out: [Inside, RGB, boolean][] = [
    ...eyeShapes(c, EYE.R.cx, EYE.R.outer, eyes.R ?? "open"),
    ...eyeShapes(c, EYE.L.cx, EYE.L.outer, eyes.L ?? "open"),
  ];
  const inStrand = rect(STRAND.x0, STRAND.y0, STRAND.x1, STRAND.y1);
  const browR = thickLine(BROWS.R, BROWS.half);
  const browL = thickLine(BROWS.L, BROWS.half);
  out.push(
    [ellipse(550, 490, 5, 5), c.ink, false],
    [rect(520, 557, 580, 563), c.ink, false],
  );
  return out.concat([
    [(x, y) => browR(x, y) && !inStrand(x, y), c.ink, false],
    [(x, y) => browL(x, y) && x <= BROWS.paleTailFrom, c.ink, false],
    [
      (x, y) => browL(x, y) && x > BROWS.paleTailFrom,
      mix(c.ink, c.skin, 0.5),
      false,
    ],
  ]);
}

/** The strand and the pale brow drawn over it, after the cap. */
function strand(c: CharacterColours): [Inside, RGB, boolean][] {
  const inStrand = rect(STRAND.x0, STRAND.y0, STRAND.x1, STRAND.y1);
  const browR = thickLine(BROWS.R, BROWS.half);
  return [
    [inStrand, c.hair, false],
    [(x, y) => browR(x, y) && inStrand(x, y), mix(c.ink, c.hair, 0.5), false],
  ];
}

/** The fringe's lower edge: teeth 55 canvas px apart hanging 290..335. */
const fringeEdge = (x: number) => {
  const t = ((((x - 330) / 55) % 1) + 1) % 1;
  return 290 + 45 * (1 - Math.abs(2 * t - 1));
};

const CAP = ellipse(550, 400, 225, 270);
const capInside: Inside = (x, y) => CAP(x, y) && y <= fringeEdge(x);
const highlightBand: Inside = (x, y) => {
  const r = ((x - 550) / 170) ** 2 + ((y - 400) / 220) ** 2;
  return capInside(x, y) && y < 260 && r >= 1 && r <= 1.15;
};

/** The knots' and the tails' shapes, viewer-left first; the right ones
 *  mirror them about x = 550. */
const TAIL_LEFT: [number, number][] = [
  [245, 280],
  [275, 300],
  [250, 500],
  [230, 700],
  [190, 780],
  [150, 700],
  [160, 500],
  [200, 330],
];
const mirror = (pts: [number, number][]): [number, number][] =>
  pts.map(([x, y]) => [1100 - x, y]);

/** A thin wisp of hair beside the neck, two picture pixels wide, with two
 *  of backdrop between it and the neck's line. */
export const WISP = { x0: 482, x1: 485, y0: 715, y1: 760 };
/** Two strands hanging from the back hair onto the torso, with a gap of
 *  backdrop between them that the torso closes off at the bottom. */
export const GAP = { cx: 710, cy: 740 };
/** An outlined disc of backdrop colour inside the back hair: a pale hair
 *  ornament, paint the hair rings. */
export const ORNAMENT = { cx: 318, cy: 262, r: 14 };
/** An outlined disc of backdrop colour on the torso: backdrop the figure
 *  encloses, which no flood from the border reaches. */
export const POCKET = { cx: 420, cy: 950, r: 30 };
/** Three small gaps (and a pale streak), each under POCKET_PX canvas px, of
 *  the backdrop's colour and outlined: a strip on the back hair's rim above the cap, clear of the
 *  tails and the ribbons and far from the face, one row of the outline from
 *  the clear backdrop; a disc deep in the back hair; a disc on the torso's
 *  rim beside the clear backdrop. */
export const SLIVERS = {
  strip: { x0: 522, x1: 551, y0: 90, y1: 95 },
  /** A pale streak beside the strip: as the strip, but 20 levels off the
   *  backdrop in red (past the key's floor, KEY_T0 = 14, inside KEY_FLOOD =
   *  32), paint that resembles the backdrop and no gap. */
  streak: { x0: 440, x1: 469, y0: 90, y1: 95, off: 20 },
  deep: { cx: 295, cy: 380, r: 8 },
  torso: { cx: 303, cy: 1040, r: 8 },
};
/** Two short strand tips hanging under the jaw over each side of the neck,
 *  outlined: hair too small to be anything but specks among the face's and
 *  the neck's paint, which the labels give to the body. */
export const NECK_TIPS: [number, number][][] = [
  [
    [496, 645],
    [514, 645],
    [505, 680],
  ],
  [
    [586, 645],
    [604, 645],
    [595, 680],
  ],
];
/** The chin's shadow cast on the neck: rows under the jaw this many px
 *  deep, a dark shade of the neck's skin. */
export const CHIN_SHADOW = 10;
/** A lock of the back hair swept across the temple from behind the head,
 *  over the left brow's tail (drawn over it), ending at `x0`; it covers the
 *  brow's tail from `x0` on. */
export const TEMPLE_LOCK = {
  x0: 652,
  polygon: [
    [652, 368],
    [652, 384],
    [770, 348],
    [770, 332],
  ] as [number, number][],
};
/** A side lock on the viewer's left (the character's right, `hair_side_R`),
 *  hanging from under the fringe in front of the ear and the cheek's edge,
 *  outlined, in the hair's main colour; `SIDE_LOCKS` draws it and its mirror
 *  about x = 550. Its top lies under the cap, which hides it down to the
 *  fringe. `overEye` is a lobe off its inner edge over the right eye's outer
 *  corner, the white's outer end under it; `nearEye` a lobe that ends in
 *  the right eye box's spare, short of the eye. `short` is a lock drawn instead
 *  that ends on the cheek, inside the face's outline: the face and the
 *  fringe close it in. `outer` is a strand drawn instead, hanging beside
 *  the ear's outer edge and on below the lobe, over the back hair. */
export const SIDE_LOCK = {
  R: [
    [345, 300],
    [395, 300],
    [394, 480],
    [388, 580],
    [368, 625],
    [346, 570],
  ] as [number, number][],
  overEye: [
    [390, 418],
    [456, 418],
    [456, 446],
    [390, 446],
  ] as [number, number][],
  nearEye: [
    [390, 418],
    [432, 418],
    [432, 446],
    [390, 446],
  ] as [number, number][],
  outer: [
    [298, 380],
    [308, 380],
    [308, 560],
    [298, 560],
  ] as [number, number][],
  short: [
    [375, 300],
    [400, 300],
    [399, 470],
    [388, 490],
    [376, 470],
  ] as [number, number][],
};

/** A thin dark stroke (a strand's line) crossing the right eye box's
 *  lower-left corner from inside it and running far on down the cheek,
 *  dashed as an antialiased thin stroke breaks into pieces: `dash` px of
 *  ink every `period` px, `half` px either side of its line. */
export const EYE_STROKE = {
  line: [
    [449, 457],
    [380, 482],
  ] as [number, number][],
  half: 1.5,
  dash: 8,
  period: 11,
  /** "joined": solid, from the lower lid's end: one piece with the eye. */
  joined: [
    [450, 447],
    [380, 482],
  ] as [number, number][],
};

/** A strand of the back hair hanging beside the neck down over the torso,
 *  outlined, drawn over the torso and under the face: hair lying over the
 *  body. */
export const OVER_BODY_STRAND = { x0: 465, x1: 490, y0: 620, y1: 900 };

/** What `writeCharacter` draws past the bust itself. */
export interface CharacterOptions {
  /** On no backdrop at all. */
  transparent?: boolean;
  pocket?: boolean;
  gap?: boolean;
  ornament?: boolean;
  /** SLIVERS; "bright" also brightens a spot of the pale streak to the
   *  backdrop's own colour (a highlight with one pixel under KEY_T0). */
  slivers?: boolean | "bright";
  eyes?: { L?: EyeStyle; R?: EyeStyle };
  /** NECK_TIPS. */
  neckTips?: boolean;
  /** A thin strip of light inside the right edge of the neck. */
  neckHighlight?: boolean;
  /** CHIN_SHADOW. */
  chinShadow?: boolean;
  /** OVER_BODY_STRAND. */
  overBodyStrand?: boolean;
  /** TEMPLE_LOCK. */
  templeLock?: boolean;
  /** SIDE_LOCK on each side; "overEye" or "nearEye" with that lobe off the
   *  right one; "short" or "outer" that one on each side instead. */
  sideLocks?: boolean | "overEye" | "nearEye" | "short" | "outer";
  /** EYE_STROKE: "dashed", or "joined" to the lower lid. */
  eyeStroke?: "dashed" | "joined";
  /** The torso's outline inked in this colour instead of the ink along
   *  BODY_INK_DASH of every BODY_INK_PERIOD degrees round it: one near the
   *  hair's reads as hair, in long pieces apart from each other and from
   *  the hair, as an antialiased outline whose colour sits between the two
   *  breaks up. */
  bodyInk?: RGB;
  /** ARMS: the character's right arm hanging beside the torso, its top over
   *  the shoulder, and its left arm bent across the chest, ending in a skin
   *  coloured hand. */
  arms?: boolean;
  /** With `arms` and `transparent`: the hanging arm's silhouette over the
   *  backdrop wrapped in a matte's soft edge, ARMS_HALO source px past its
   *  outline, at alpha ARMS_HALO_ALPHA. */
  armsHalo?: boolean;
}

/** The soft edge `armsHalo` draws: its width in source px (2 canvas px
 *  each) and its alpha, under the 255 of paint. */
export const ARMS_HALO = 2;
export const ARMS_HALO_ALPHA = 90;

/** The two arms `arms` draws, canvas px: each side's shoulder (a point on the
 *  round of its arm's top, as `landmarks.arms` takes it), a point on the
 *  hanging arm beside the torso, one under the chest arm's forearm, and the
 *  hand. */
export const ARMS = {
  shoulder: { L: [740, 868], R: [335, 870] } as Record<
    "L" | "R",
    [number, number]
  >,
  hanging: [320, 880] as [number, number],
  chest: [667, 967] as [number, number],
  hand: [575, 945] as [number, number],
};

/** The arms' sleeve: lighter than the torso. */
const sleeveOf = (c: CharacterColours): RGB => mix(c.torso, WHITE, 0.4);

/** The hanging arm's sleeve. */
const HANGING_ARM = rect(300, 850, 372, 1060);

/** The arms' shapes: a sleeve, a hand in skin. */
function armShapes(c: CharacterColours): [Inside, RGB, boolean][] {
  const sleeve = sleeveOf(c);
  return [
    [HANGING_ARM, sleeve, true],
    [
      thickLine(
        [
          [745, 860],
          [725, 985],
          [610, 950],
        ],
        32,
      ),
      sleeve,
      true,
    ],
    [ellipse(575, 945, 36, 32), c.skin, true],
  ];
}

/** Within `half` of a polyline, on its dashes: `dash` px of every
 *  `period` along it. */
function dashedLine(
  pts: [number, number][],
  half: number,
  dash: number,
  period: number,
): Inside {
  return (x, y) => {
    let along = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, ay] = pts[k];
      const [bx, by] = pts[k + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len ** 2),
      );
      const d = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
      if (d <= half && (along + t * len) % period < dash) return true;
      along += len;
    }
    return false;
  };
}

/** The torso, whose outline `bodyInk` recolours. */
const TORSO = ellipse(550, 1000, 260, 230);
/** `bodyInk`'s dashes round the torso, degrees: each about 130 canvas px
 *  long, past the speck rule's size. */
export const BODY_INK_PERIOD = 36;
export const BODY_INK_DASH = 30;
/** Whether (x, y) on the torso's outline lies on a `bodyInk` dash. */
export function onBodyInkDash(x: number, y: number): boolean {
  const deg = (Math.atan2(y - 1000, x - 550) * 180) / Math.PI + 360;
  return deg % BODY_INK_PERIOD < BODY_INK_DASH;
}

/** The jaw's lowest row at column x: the face ellipse's bottom. */
const jawAt = (x: number) =>
  430 + 230 * Math.sqrt(Math.max(0, 1 - ((x - 550) / 200) ** 2));

/** Shapes back to front: each drawn as its outline ring, then its fill. */
function shapes(
  c: CharacterColours,
  o: CharacterOptions,
): [Inside, RGB, boolean][] {
  const { pocket = false, gap = false, ornament = false, eyes = {} } = o;
  const lock =
    o.sideLocks === "short"
      ? SIDE_LOCK.short
      : o.sideLocks === "outer"
        ? SIDE_LOCK.outer
        : SIDE_LOCK.R;
  const strands: [Inside, RGB, boolean][] = gap
    ? [
        [rect(676, 640, 692, 840), c.hair, true],
        [rect(728, 640, 744, 840), c.hair, true],
      ]
    : [];
  return [
    [ellipse(550, 400, 290, 310), c.hairShadow, true],
    ...strands,
    [polygon(TAIL_LEFT), c.hair, true],
    [polygon(mirror(TAIL_LEFT)), c.hair, true],
    [ellipse(262, 280, 30, 30), c.ribbon, true],
    [ellipse(838, 280, 30, 30), c.ribbon, true],
    [rect(495, 560, 605, 800), c.skinShadow, true],
    ...(o.neckHighlight
      ? [[rect(594, 560, 603, 800), c.skin, false] as [Inside, RGB, boolean]]
      : []),
    ...(o.chinShadow
      ? [
          [
            (x: number, y: number) =>
              x > 499 && x < 601 && y < jawAt(x) + CHIN_SHADOW,
            mix(c.skinShadow, c.ink, 0.5),
            false,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    ...(o.neckTips
      ? NECK_TIPS.map(
          (t) => [polygon(t), c.hair, true] as [Inside, RGB, boolean],
        )
      : []),
    [TORSO, c.torso, true],
    ...(o.arms ? armShapes(c) : []),
    ...(o.overBodyStrand
      ? [
          [
            rect(
              OVER_BODY_STRAND.x0,
              OVER_BODY_STRAND.y0,
              OVER_BODY_STRAND.x1,
              OVER_BODY_STRAND.y1,
            ),
            c.hair,
            true,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    [ellipse(345, 450, 32, 48), c.skin, true],
    [ellipse(755, 450, 32, 48), c.skin, true],
    [ellipse(550, 430, 200, 230), c.skin, true],
    ...features(c, eyes),
    ...(o.templeLock
      ? [[polygon(TEMPLE_LOCK.polygon), c.hair, true] as [Inside, RGB, boolean]]
      : []),
    ...(o.sideLocks
      ? [
          [polygon(lock), c.hair, true] as [Inside, RGB, boolean],
          [polygon(mirror(lock)), c.hair, true] as [Inside, RGB, boolean],
        ]
      : []),
    ...(o.sideLocks === "overEye" || o.sideLocks === "nearEye"
      ? [
          [
            (x: number, y: number) =>
              polygon(SIDE_LOCK.R)(x, y) ||
              polygon(SIDE_LOCK[o.sideLocks as "overEye" | "nearEye"])(x, y),
            c.hair,
            true,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    ...(o.eyeStroke
      ? [
          [
            o.eyeStroke === "dashed"
              ? dashedLine(
                  EYE_STROKE.line,
                  EYE_STROKE.half,
                  EYE_STROKE.dash,
                  EYE_STROKE.period,
                )
              : thickLine(EYE_STROKE.joined, EYE_STROKE.half),
            c.ink,
            false,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    [capInside, c.hair, true],
    [highlightBand, c.hairHighlight, false],
    ...strand(c),
    [rect(WISP.x0, WISP.y0, WISP.x1 + 0.9, WISP.y1), c.hair, false],
    ...(ornament
      ? [
          [
            ellipse(ORNAMENT.cx, ORNAMENT.cy, ORNAMENT.r, ORNAMENT.r),
            c.backdrop,
            true,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    ...(pocket
      ? [
          [
            ellipse(POCKET.cx, POCKET.cy, POCKET.r, POCKET.r),
            c.backdrop,
            true,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    ...(o.slivers
      ? [
          [
            rect(
              SLIVERS.strip.x0,
              SLIVERS.strip.y0,
              SLIVERS.strip.x1,
              SLIVERS.strip.y1,
            ),
            c.backdrop,
            true,
          ] as [Inside, RGB, boolean],
          [
            rect(
              SLIVERS.streak.x0,
              SLIVERS.streak.y0,
              SLIVERS.streak.x1,
              SLIVERS.streak.y1,
            ),
            [c.backdrop[0] - SLIVERS.streak.off, c.backdrop[1], c.backdrop[2]],
            true,
          ] as [Inside, RGB, boolean],
          ...(o.slivers === "bright"
            ? [
                [rect(454, 91, 456, 94), c.backdrop, false] as [
                  Inside,
                  RGB,
                  boolean,
                ],
              ]
            : []),
          ...[SLIVERS.deep, SLIVERS.torso].map(
            (d) =>
              [ellipse(d.cx, d.cy, d.r, d.r), c.backdrop, true] as [
                Inside,
                RGB,
                boolean,
              ],
          ),
        ]
      : []),
  ];
}

/** Write the character, coloured by `colours`, as a PNG at `file`, with
 *  what `options` asks for drawn. */
export async function writeCharacter(
  file: string,
  colours: CharacterColours,
  options: CharacterOptions = {},
): Promise<void> {
  const { transparent = false } = options;
  const size = { width: SOURCE, height: SOURCE };
  const n = SOURCE * SOURCE;
  const buf = Buffer.alloc(n * 3);
  const painted = new Uint8Array(n);
  for (let i = 0; i < n; i++) buf.set(colours.backdrop, i * 3);
  // A source pixel's centre in canvas px.
  const at = (i: number): [number, number] => [
    ((i % SOURCE) + 0.5) * SCALE,
    (Math.floor(i / SOURCE) + 0.5) * SCALE,
  ];
  for (const [inside, colour, outlined] of shapes(colours, options)) {
    const m: Mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = inside(...at(i)) ? 1 : 0;
    const ring = outlined ? dilate(size, m, OUTLINE) : m;
    const recolour = options.bodyInk && inside === TORSO;
    for (let i = 0; i < n; i++) {
      if (ring[i]) {
        buf.set(
          recolour && onBodyInkDash(...at(i)) ? options.bodyInk! : colours.ink,
          i * 3,
        );
      }
      if (m[i]) buf.set(colour, i * 3);
      if (ring[i]) painted[i] = 1;
    }
  }
  if (!transparent) {
    await sharp(buf, { raw: { width: SOURCE, height: SOURCE, channels: 3 } })
      .png()
      .toFile(file);
    return;
  }
  const rgba = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    if (!painted[i]) continue;
    rgba.set(buf.subarray(i * 3, i * 3 + 3), i * 4);
    rgba[i * 4 + 3] = 255;
  }
  if (options.arms && options.armsHalo) {
    const hanging: Mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) hanging[i] = HANGING_ARM(...at(i)) ? 1 : 0;
    const halo = dilate(size, hanging, OUTLINE + ARMS_HALO);
    for (let i = 0; i < n; i++) {
      if (!halo[i] || painted[i]) continue;
      rgba.set([...colours.ink, ARMS_HALO_ALPHA], i * 4);
    }
  }
  await sharp(rgba, { raw: { width: SOURCE, height: SOURCE, channels: 4 } })
    .png()
    .toFile(file);
}

/** The cap's outline, 4 px out for its line, down to the fringe's lowest
 *  row, and round the strand: what an agent traces as `frontHair`. */
function capOutline(): [number, number][] {
  const pts: [number, number][] = [];
  const top = Math.asin(55 / 274);
  for (let k = 0; k <= 16; k++) {
    const a = top + ((Math.PI - 2 * top) * k) / 16;
    pts.push([
      Math.round(550 - 229 * Math.cos(a)),
      Math.round(400 - 274 * Math.sin(a)),
    ]);
  }
  // Down round the strand hanging through the right brow.
  pts.push(
    [STRAND.x1 + 6, 345],
    [STRAND.x1 + 6, STRAND.y1 + 4],
    [STRAND.x0 - 6, STRAND.y1 + 4],
    [STRAND.x0 - 6, 345],
  );
  return pts;
}

/** Landmarks for the character, read off its shapes; a fresh copy. */
export function characterLandmarks(
  options: CharacterOptions = {},
): Record<string, any> {
  return {
    samples: {
      hair: {
        base: [
          [550, 230],
          [480, 215],
        ],
        shadow: [[340, 600]],
        highlight: [[550, 172]],
      },
      skin: {
        base: [
          [550, 400],
          [450, 560],
        ],
        shadow: [[550, 720]],
      },
    },
    eyes: {
      L: {
        box: [592, 392, 668, 466],
        iris: { cx: 630, cy: 432, rx: 13, ry: 17 },
      },
      R: {
        box: [432, 392, 508, 466],
        iris: { cx: 470, cy: 432, rx: 13, ry: 17 },
      },
    },
    brows: {
      L: { line: BROWS.L.map((p) => [...p]) },
      R: { line: BROWS.R.map((p) => [...p]) },
    },
    nose: { box: [540, 480, 560, 500] },
    mouth: {
      box: [508, 548, 592, 572],
      cornerL: [520, 560],
      cornerR: [580, 560],
    },
    frontHair: capOutline(),
    skull: [
      [355, 420],
      [360, 300],
      [400, 220],
      [470, 185],
      [550, 178],
      [630, 185],
      [700, 220],
      [740, 300],
      [745, 420],
    ],
    shellLower: [
      [300, 420],
      [330, 560],
      [420, 640],
      [550, 660],
      [680, 640],
      [770, 560],
      [800, 420],
    ],
    skinSeeds: [
      [550, 380],
      [420, 520],
      [680, 520],
      [330, 460],
      [770, 460],
    ],
    bodySeeds: [
      [550, 700],
      [550, 900],
    ],
    neckTopY: 540,
    customParts: [
      {
        id: "tail_R",
        tie: [262, 280],
        side: "left",
        line: [
          [290, 200],
          [284, 330],
          [270, 500],
        ],
        below: 262,
        ribbonBox: [228, 246, 296, 314],
      },
      {
        id: "tail_L",
        tie: [838, 280],
        polygon: [
          [806, 200],
          [1099, 200],
          [1099, 850],
          [800, 850],
          [830, 500],
          [812, 330],
        ],
      },
    ],
    ...(options.arms && {
      arms: {
        L: { shoulder: [...ARMS.shoulder.L] },
        R: { shoulder: [...ARMS.shoulder.R] },
      },
    }),
  };
}

/** `sideHair` round each SIDE_LOCK, 5 px out past its outline, from up
 *  inside the front hair; a fresh copy. */
export function sideLockLandmarks(): {
  sideHair: { L: [number, number][]; R: [number, number][] };
} {
  const R: [number, number][] = [
    [340, 330],
    [400, 330],
    [399, 480],
    [393, 582],
    [369, 632],
    [340, 572],
  ];
  return { sideHair: { L: mirror(R), R } };
}

/** A polygon over the torso, for a picture whose torso reads as hair. */
export const TORSO_BODY_ONLY: [number, number][] = [
  [270, 760],
  [830, 760],
  [830, 1099],
  [270, 1099],
];

// ---- the character as an image model's layer decomposition ----

/** What `writeDecomposition` draws besides the plain character's layers. */
export interface DecompositionOptions {
  /** The side locks, drawn in the front hair's layer. */
  sideLocks?: boolean;
  /** No entry names the tails: they are drawn in the back hair's layer. */
  tailsInBack?: boolean;
  /** Faults a model's layers have: a hole in the back hair behind the
   *  head. */
  hole?: boolean;
  /** The back hair reduced to a thin strip of its rim. */
  sliver?: boolean;
  /** The back hair running on below the jaw. */
  longBack?: boolean;
  /** The eyes, brows, nose and mouth left on the face. */
  eyesOnFace?: boolean;
  /** A strip of the torso drawn in no layer. */
  strip?: boolean;
  /** Every layer laid this many of its own px (2 canvas px each) right and
   *  down from the picture's. */
  shift?: [number, number];
  /** The two tails joined by a band of hair. */
  tailsJoined?: boolean;
  /** The front hair painted a few px wider than the picture's, in a block
   *  of skin just outside the right eye's lash wing, inside what a generated
   *  lash's paint grown by the cutter's edge reaches. */
  wideFront?: boolean;
  /** The front hair stops short of the side locks' roots, the face layer
   *  painted there. */
  shortFront?: boolean;
  /** The picture's ARMS drawn whole in a layer of their own, each with a soft
   *  edge a pixel wide; the body layer stays the torso, drawn complete under
   *  the chest arm. Without it no layer holds an arm. */
  arms?: boolean;
  /** The two ears drawn whole in a layer of their own, their roots running in
   *  under the face; the face layer is drawn without them. "kept": the face
   *  layer has them all the same. */
  ears?: boolean | "kept";
  /** With `arms`: the two arms joined by a bridge of sleeve. */
  armsJoined?: boolean;
  /** With `arms`: a hole in the body layer under the chest arm; "forearm"
   *  one the length of the forearm. */
  bodyHole?: boolean | "forearm";
  /** With `arms`: the body layer half opaque (BODY_SOFT_ALPHA) in a patch
   *  under the chest arm. */
  bodySoft?: boolean;
}

/** The body layer's half-opaque patch under the chest arm, canvas px. */
export const BODY_SOFT = { cx: 630, cy: 960, r: 14 };
export const BODY_SOFT_ALPHA = 180;

/** The body layer's hole under the chest arm, canvas px. */
export const BODY_HOLE = { cx: ARMS.chest[0], cy: ARMS.chest[1], r: 14 };

/** The back hair's hole and the torso's uncovered strip, canvas px. */
export const DECOMPOSITION_HOLE = { cx: 550, cy: 420, rx: 120, ry: 150 };
export const DECOMPOSITION_STRIP = { x0: 520, y0: 820, x1: 600, y1: 860 };
/** The band that joins the tails, and the hair `longBack` adds. */
const TAILS_BAND = { x0: 190, y0: 770, x1: 910, y1: 790 };
const LONG_BACK = ellipse(550, 640, 190, 120);
/** Where `shortFront` leaves the lock roots to the face layer: each lock's
 *  root: the rows above its top and 5 px beyond its sides. */
const SHORT_FRONT: Inside[] = [
  rect(340, 330, 400, 350),
  rect(700, 330, 760, 350),
];

/** The block `wideFront` adds to the front hair's layer, canvas px. */
export const WIDE_FRONT_BOX = { x0: 426, y0: 404, x1: 436, y1: 414 };
const WIDE_FRONT = rect(
  WIDE_FRONT_BOX.x0,
  WIDE_FRONT_BOX.y0,
  WIDE_FRONT_BOX.x1,
  WIDE_FRONT_BOX.y1,
);

/** The shapes painted alone, hard-edged, on a clear canvas drawn at the
 *  picture's own size, as `writeCharacter` draws it: the loader scales the
 *  layer to the canvas as it scales the picture, so the stack lies on it
 *  without a shift. */
function paintLayer(shapes: [Inside, RGB, boolean][], ink: RGB): Buffer {
  const size = { width: SOURCE, height: SOURCE };
  const n = SOURCE * SOURCE;
  const out = Buffer.alloc(n * 4);
  for (const [inside, colour, outlined] of shapes) {
    const m: Mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = inside(...sourcePoint(i)) ? 1 : 0;
    const ring = outlined ? dilate(size, m, OUTLINE) : m;
    for (let i = 0; i < n; i++) {
      if (ring[i]) out.set([...ink, 255], i * 4);
      if (m[i]) out.set([...colour, 255], i * 4);
    }
  }
  return out;
}

/** Alpha of the soft ring `softEdge` puts round a layer's paint: under the
 *  128 at which paint is a layer's own. */
const SOFT_ALPHA = 90;

/** `img` with a ring one px wide round its painted pixels, in `ink`. */
function softEdge(img: Buffer, ink: RGB): Buffer {
  const n = SOURCE * SOURCE;
  const painted: Mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) painted[i] = img[i * 4 + 3] > 0 ? 1 : 0;
  const ring = dilate({ width: SOURCE, height: SOURCE }, painted, 1);
  for (let i = 0; i < n; i++) {
    if (ring[i] && !painted[i]) img.set([...ink, SOFT_ALPHA], i * 4);
  }
  return img;
}

/** A source pixel's centre in canvas px. */
const sourcePoint = (i: number): [number, number] => [
  ((i % SOURCE) + 0.5) * SCALE,
  (Math.floor(i / SOURCE) + 0.5) * SCALE,
];

function clearWhere(img: Buffer, inside: Inside): Buffer {
  for (let i = 0; i < SOURCE * SOURCE; i++) {
    if (inside(...sourcePoint(i))) img.fill(0, i * 4, i * 4 + 4);
  }
  return img;
}

/** `img` laid `dx`, `dy` of the layer's own px right and down. */
function shifted(img: Buffer, [dx, dy]: [number, number]): Buffer {
  const out = Buffer.alloc(img.length);
  for (let y = 0; y < SOURCE; y++) {
    for (let x = 0; x < SOURCE; x++) {
      const from = ((y - dy) * SOURCE + (x - dx)) * 4;
      if (x - dx < 0 || y - dy < 0 || x - dx >= SOURCE || y - dy >= SOURCE) {
        continue;
      }
      img.copy(out, (y * SOURCE + x) * 4, from, from + 4);
    }
  }
  return out;
}

/**
 * Write the character's decomposition into `dir` as an image model might
 * answer a request for its layers: the back hair, the two tails in one
 * layer, the body, the bare face and the front hair, each shape drawn alone
 * and whole on a clear canvas at the picture's own size, from the shapes `writeCharacter`
 * draws. The plain character and `sideLocks` only; `options` adds a fault.
 * Returns the `decomposition` input that names the files.
 */
export async function writeDecomposition(
  dir: string,
  colours: CharacterColours,
  options: DecompositionOptions = {},
): Promise<{
  layers: (
    | { path: string; role: string }
    | { path: string; parts: string[] }
  )[];
}> {
  const c = colours;
  const lock = SIDE_LOCK.R;
  const tails: [Inside, RGB, boolean][] = [
    [polygon(TAIL_LEFT), c.hair, true],
    [polygon(mirror(TAIL_LEFT)), c.hair, true],
    ...(options.tailsJoined
      ? [
          [
            rect(TAILS_BAND.x0, TAILS_BAND.y0, TAILS_BAND.x1, TAILS_BAND.y1),
            c.hair,
            true,
          ] as [Inside, RGB, boolean],
        ]
      : []),
    [ellipse(262, 280, 30, 30), c.ribbon, true],
    [ellipse(838, 280, 30, 30), c.ribbon, true],
  ];
  const head: [Inside, RGB, boolean][] = [
    [ellipse(550, 400, 290, 310), c.hairShadow, true],
    ...(options.longBack
      ? [[LONG_BACK, c.hairShadow, true] as [Inside, RGB, boolean]]
      : []),
  ];
  const hairBack = paintLayer(
    options.tailsInBack ? [...head, ...tails] : head,
    c.ink,
  );
  if (options.hole) {
    const h = DECOMPOSITION_HOLE;
    clearWhere(hairBack, ellipse(h.cx, h.cy, h.rx, h.ry));
  }
  if (options.sliver) {
    // Its left rim only, a strip a few px wide.
    clearWhere(hairBack, (x) => x > 266);
  }
  const tailsLayer = paintLayer(tails, c.ink);
  const body = paintLayer(
    [
      [rect(495, 560, 605, 800), c.skinShadow, true],
      [TORSO, c.torso, true],
    ],
    c.ink,
  );
  if (options.strip) {
    const s = DECOMPOSITION_STRIP;
    clearWhere(body, rect(s.x0, s.y0, s.x1, s.y1));
  }
  const ears: [Inside, RGB, boolean][] = [
    [ellipse(345, 450, 32, 48), c.skin, true],
    [ellipse(755, 450, 32, 48), c.skin, true],
  ];
  const face = paintLayer(
    [
      ...(options.ears === true ? [] : ears),
      [ellipse(550, 430, 200, 230), c.skin, true],
      ...(options.eyesOnFace ? features(c, {}) : []),
      ...(options.shortFront
        ? SHORT_FRONT.map((r) => [r, c.skin, false] as [Inside, RGB, boolean])
        : []),
    ],
    c.ink,
  );
  const front = paintLayer(
    [
      ...(options.sideLocks
        ? [
            [polygon(lock), c.hair, true] as [Inside, RGB, boolean],
            [polygon(mirror(lock)), c.hair, true] as [Inside, RGB, boolean],
          ]
        : []),
      [capInside, c.hair, true],
      [highlightBand, c.hairHighlight, false],
      ...strand(c),
      ...(options.wideFront
        ? [[WIDE_FRONT, c.hair, false] as [Inside, RGB, boolean]]
        : []),
    ],
    c.ink,
  );
  if (options.shortFront) {
    for (const r of SHORT_FRONT) clearWhere(front, r);
  }

  if (options.arms && options.bodyHole) {
    const h = BODY_HOLE;
    clearWhere(
      body,
      options.bodyHole === "forearm"
        ? thickLine(
            [
              [725, 985],
              [610, 950],
            ],
            28,
          )
        : ellipse(h.cx, h.cy, h.r, h.r),
    );
  }
  if (options.arms && options.bodySoft) {
    const p = BODY_SOFT;
    const inside = ellipse(p.cx, p.cy, p.r, p.r);
    for (let i = 0; i < SOURCE * SOURCE; i++) {
      if (inside(...sourcePoint(i))) body[i * 4 + 3] = BODY_SOFT_ALPHA;
    }
  }
  const armsLayer = options.arms
    ? softEdge(
        paintLayer(
          [
            ...armShapes(c),
            ...(options.armsJoined
              ? [
                  [rect(372, 950, 540, 990), sleeveOf(c), true] as [
                    Inside,
                    RGB,
                    boolean,
                  ],
                ]
              : []),
          ],
          c.ink,
        ),
        c.ink,
      )
    : undefined;

  const files: [string, Buffer][] = [
    ["hair_back", hairBack],
    ...(options.tailsInBack ? [] : [["tails", tailsLayer] as [string, Buffer]]),
    ["body", body],
    ...(options.arms ? [["arms", armsLayer!] as [string, Buffer]] : []),
    ...(options.ears
      ? [["ears", paintLayer(ears, c.ink)] as [string, Buffer]]
      : []),
    ["face", face],
    ["hair_front", front],
  ];
  const named: Record<string, string> = {};
  for (const [name, img] of files) {
    const file = path.join(dir, `${name}.png`);
    named[name] = file;
    await sharp(options.shift ? shifted(img, options.shift) : img, {
      raw: { width: SOURCE, height: SOURCE, channels: 4 },
    })
      .png()
      .toFile(file);
  }
  return {
    layers: [
      { path: named.hair_back, role: "hair_back" },
      ...(options.tailsInBack
        ? []
        : [{ path: named.tails, parts: ["tail_R", "tail_L"] }]),
      { path: named.body, role: "body" },
      ...(options.arms ? [{ path: named.arms, role: "arms" }] : []),
      ...(options.ears ? [{ path: named.ears, role: "ears" }] : []),
      { path: named.face, role: "face" },
      { path: named.hair_front, role: "hair_front" },
    ],
  };
}

// ---- the character as an image model's face-feature layers ----

/** The crop `writeFaceFeatures` stands for, canvas px: it holds both eye
 *  boxes and both brows' lines. */
export const FACE_CROP = { x: 400, y: 340, w: 300, h: 300 };
/** The layers' size: twice the crop's, as a model returns them. */
const FACE_LAYER = 2 * FACE_CROP.w;
/** The crease layer's own colour, far from the ink and the skin. */
export const CREASE_COLOUR: RGB = [40, 60, 130];
/** The small translucent patch on the right cheek `patch` adds. */
export const CHEEK_PATCH = { cx: 445, cy: 520, r: 4, alpha: 100 };

export interface FaceFeaturesOptions {
  /** The creases layer left clear. */
  noCreases?: boolean;
  /** The creases drawn this many canvas px low. */
  creasesDy?: number;
  /** The whole stack laid this many canvas px right and down. */
  offset?: [number, number];
  /** The lower-lash layer left clear. */
  noLower?: boolean;
  /** The lower lid lines drawn this many canvas px low. */
  lowerDy?: number;
  /** The lower lid lines drawn into the upper-lash layer as well; "alone"
   *  with the lower-lash layer left clear, "both" with it kept. */
  lidInUpper?: "alone" | "both";
  /** The iris left drawn in the whites. */
  irisInWhite?: boolean;
  /** The two lash layers' drawings swapped. */
  swapLashes?: boolean;
  /** That side's iris not drawn. */
  noIris?: "L" | "R";
  /** A stroke across the middle of the face, in that layer. */
  stroke?: (typeof FACE_FEATURE_PARTS)[number];
  /** A small translucent patch on the right cheek, in that layer. */
  patch?: "whites" | "creases";
  /** Those sides' whites drawn only under the iris, none of the white
   *  beside it. */
  whiteBesideIris?: "R" | "L" | "both";
  /** That side's white drawn at alpha 10: under the floor of what clips an
   *  iris, yet over the paint floor, so it is paint. */
  faintWhite?: "R" | "L";
  /** Both upper lashes drawn at alpha 10, as faint as `faintWhite`. */
  faintUpper?: boolean;
  /** Isolated faint specks over the whole of that layer: a noisy answer. */
  specks?: (typeof FACE_FEATURE_PARTS)[number];
}

type FaceItem = [Inside, RGB, number?];

/** `items` drawn alone, hard-edged, on a clear square of `FACE_LAYER` px
 *  that stands for the crop, each moved `dx`, `dy` canvas px. */
function faceLayerPixels(items: FaceItem[], [dx, dy] = [0, 0]): Buffer {
  const out = Buffer.alloc(FACE_LAYER * FACE_LAYER * 4);
  const step = FACE_CROP.w / FACE_LAYER;
  for (let ly = 0; ly < FACE_LAYER; ly++) {
    for (let lx = 0; lx < FACE_LAYER; lx++) {
      const x = FACE_CROP.x + (lx + 0.5) * step - dx;
      const y = FACE_CROP.y + (ly + 0.5) * step - dy;
      for (const [inside, colour, alpha = 255] of items) {
        if (inside(x, y))
          out.set([...colour, alpha], (ly * FACE_LAYER + lx) * 4);
      }
    }
  }
  return out;
}

const EYES = [EYE.R, EYE.L] as const;

/**
 * Write the character's face features as an image model might answer a
 * second request on a crop of the face: the brows, whites, irises, lower lid
 * lines, upper lashes and creases, each drawn alone and whole (a brow
 * unbroken under STRAND, a white whole under its iris, an iris whole under
 * its lash) on a clear square at twice the crop's size, from the shapes
 * `writeCharacter` draws, and the request's layer 0, opaque. Returns the
 * `faceFeatures` input that names the files (without `lashCorner`), a
 * `lashCorner` box per side round the wing's lower outer corner, and layer 0.
 */
export async function writeFaceFeatures(
  dir: string,
  colours: CharacterColours,
  options: FaceFeaturesOptions = {},
): Promise<{
  /** The input without `lashCorner` and `accept`. */
  input: {
    crop: { x: number; y: number; w: number; h: number };
    layers: { path: string; part: (typeof FACE_FEATURE_PARTS)[number] }[];
  };
  lashCorner: {
    L: [number, number, number, number];
    R: [number, number, number, number];
  };
  /** The request's opaque layer 0, which is not a part. */
  layer0: string;
}> {
  const c = colours;
  const w = EYE.white;
  const ir = EYE.iris;
  const p = EYE.pupil;
  const h = EYE.highlight;
  const lo = EYE.lower;
  const o = EYE.creaseOuter;
  const n = EYE.creaseInner;
  const eyeItems = (make: (e: (typeof EYES)[number]) => FaceItem[]) =>
    EYES.flatMap(make);
  const irisOf = (e: (typeof EYES)[number]): FaceItem[] => [
    [ellipse(e.cx, ir.cy, ir.rx, ir.ry), c.iris],
    [ellipse(e.cx, p.cy, p.rx, p.ry), c.pupil],
    [ellipse(e.cx + h.dx, h.cy, h.r, h.r), WHITE],
  ];
  const lidOf = (e: (typeof EYES)[number], dy = 0): FaceItem[] => [
    [rect(e.cx - lo.half, lo.y0 + dy, e.cx + lo.half, lo.y1 + dy), c.ink],
  ];
  const lashOf = (e: (typeof EYES)[number]): FaceItem[] => [
    [
      (x, y) => inLash(e.cx, e.outer, x, y),
      c.ink,
      options.faintUpper ? 10 : 255,
    ],
  ];
  const cheek = (side: "whites" | "creases"): FaceItem[] =>
    options.patch === side
      ? [
          [
            ellipse(
              CHEEK_PATCH.cx,
              CHEEK_PATCH.cy,
              CHEEK_PATCH.r,
              CHEEK_PATCH.r,
            ),
            side === "whites" ? WHITE : CREASE_COLOUR,
            CHEEK_PATCH.alpha,
          ],
        ]
      : [];

  const lower = options.noLower
    ? []
    : eyeItems((e) => lidOf(e, options.lowerDy));
  const upper = eyeItems((e) => [
    ...lashOf(e),
    ...(options.lidInUpper ? lidOf(e) : []),
  ]);
  const drawn: Record<(typeof FACE_FEATURE_PARTS)[number], FaceItem[]> = {
    creases: options.noCreases
      ? cheek("creases")
      : [
          ...eyeItems((e) => [
            [
              (x, y) =>
                y - (options.creasesDy ?? 0) <= EYE.creaseBottom &&
                ellipse(
                  e.cx,
                  o.cy + (options.creasesDy ?? 0),
                  o.rx,
                  o.ry,
                )(x, y) &&
                !ellipse(
                  e.cx,
                  n.cy + (options.creasesDy ?? 0),
                  n.rx,
                  n.ry,
                )(x, y),
              CREASE_COLOUR,
            ] as FaceItem,
          ]),
          ...cheek("creases"),
        ],
    whites: [
      ...eyeItems((e) => [
        [
          options.whiteBesideIris === "both" ||
          options.whiteBesideIris === (e === EYE.R ? "R" : "L")
            ? ellipse(e.cx, ir.cy, ir.rx, ir.ry)
            : ellipse(e.cx, w.cy, w.rx, w.ry),
          WHITE,
          options.faintWhite === (e === EYE.R ? "R" : "L") ? 10 : 255,
        ] as FaceItem,
        ...(options.irisInWhite ? irisOf(e) : []),
      ]),
      ...cheek("whites"),
    ],
    irises: eyeItems((e) =>
      options.noIris && e === EYE[options.noIris] ? [] : irisOf(e),
    ),
    lashes_lower: options.lidInUpper === "alone" ? [] : lower,
    lashes_upper: upper,
    brows: [
      [thickLine(BROWS.R, BROWS.half), c.ink],
      [thickLine(BROWS.L, BROWS.half), c.ink],
    ],
  };
  if (options.lidInUpper === "alone") drawn.lashes_lower = [];
  if (options.swapLashes) {
    [drawn.lashes_lower, drawn.lashes_upper] = [
      drawn.lashes_upper,
      drawn.lashes_lower,
    ];
  }
  if (options.stroke) {
    drawn[options.stroke].push([rect(520, 470, 580, 474), c.ink]);
  }

  const layers: { path: string; part: (typeof FACE_FEATURE_PARTS)[number] }[] =
    [];
  for (const part of FACE_FEATURE_PARTS) {
    const file = path.join(dir, `${part}.png`);
    const pixels = faceLayerPixels(drawn[part], options.offset);
    if (options.specks === part) {
      // 2 px blocks every 4 px: one canvas px each, two apart, none joined.
      for (let y = 0; y < FACE_LAYER; y += 4) {
        for (let x = 0; x < FACE_LAYER; x += 4) {
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ]) {
            const i = ((y + dy) * FACE_LAYER + x + dx) * 4;
            if (!pixels[i + 3]) pixels.set([90, 90, 90, 40], i);
          }
        }
      }
    }
    await sharp(pixels, {
      raw: { width: FACE_LAYER, height: FACE_LAYER, channels: 4 },
    })
      .png()
      .toFile(file);
    layers.push({ path: file, part });
  }
  const layer0 = path.join(dir, "layer_0.png");
  await sharp({
    create: {
      width: FACE_LAYER,
      height: FACE_LAYER,
      channels: 3,
      background: { r: c.skin[0], g: c.skin[1], b: c.skin[2] },
    },
  })
    .png()
    .toFile(layer0);
  const corner = ({ cx, outer }: { cx: number; outer: number }) => {
    const [a, b] = [cx + outer * 22, cx + outer * 36].sort((u, v) => u - v);
    return [a, 418, b, 432] as [number, number, number, number];
  };
  return {
    input: { crop: { ...FACE_CROP }, layers },
    lashCorner: { L: corner(EYE.L), R: corner(EYE.R) },
    layer0,
  };
}
