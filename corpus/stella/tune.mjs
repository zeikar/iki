import { createGridMesh } from "../../packages/editor/dist/index.mjs";

const X = "ParamAngleX";
const Y = "ParamAngleY";

export function tuneStella(model) {
  const part = (id) => model.parts.find((p) => p.id === id);
  const face = part("face");
  const angles = model.deformers.find((d) => d.id === "eyeWarp_L").warp2d
    .valuesX;
  tuneFace(face, angles);
  tuneHair(part, angles);
  turnNeck(part("body"));

  // Stella's lid creases were painted onto the skin. Reuse those pixels on
  // the eye grids, behind the upper lashes, and fade them as the lids shut.
  const uv = face.texture.uv;
  for (const side of ["L", "R"]) {
    const eye = part("eye_" + side);
    const lash = part("lash_" + side);
    const x = side === "L" ? 95 : -94;
    const y = 225;
    const width = 106;
    const height = 28;
    const mesh = createGridMesh(6, 2);
    mesh.uvs = mesh.vertices.map((v, i) =>
      i % 2 === 0
        ? uv.x +
          uv.width * (0.5 + (x + v * width - face.transform.x) / face.width)
        : uv.y +
          uv.height * (0.5 - (y + v * height - face.transform.y) / face.height),
    );
    // The laugh redraw already supplies clean skin over the original line.
    delete part("eyes_laugh_cover_" + side).bindings;
    const open = "ParamEye" + side + "Open";
    model.parts.push({
      id: "crease_" + side,
      color: face.color,
      width,
      height,
      transform: { x, y },
      order: eye.order - 0.5,
      texture: face.texture,
      deformer: eye.deformer,
      mesh,
      bindings: [
        ...lash.bindings,
        { parameter: open, channel: "opacity", from: 0, to: 1 },
        { parameter: open, channel: "translateY", from: -38, to: 0 },
      ],
    });
  }
  model.parts
    .sort((a, b) => a.order - b.order)
    .forEach((p, i) => (p.order = i));
}

function ease(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Work in model pixels. Positive travel follows the direction of the turn
// for either side. Keep the drawing at rest and the other axis intact.
function shape(part, parameter, travel) {
  const { width, height, transform, mesh, warps } = part;
  const j = parameter === Y ? 1 : 0;
  const size = j ? height : width;
  const warp = warps.find((w) => w.parameter === parameter);
  for (const { value, offsets } of warp.keyforms) {
    if (!value) continue;
    const scale = Math.sign(value) * size;
    for (let i = 0; i < offsets.length; i += 2) {
      const x = transform.x + mesh.vertices[i] * width;
      const y = transform.y + mesh.vertices[i + 1] * height;
      const d = travel(x, y, offsets[i + j] * scale, value);
      offsets[i + j] = Number((d / scale).toFixed(5));
    }
  }
}

function tuneFace(face, angles) {
  // The nose's glint was painted onto the face, 17 px above the nose.
  // Carry the paint with the nose, tapering to zero before the outline.
  const bridge = (x, y) =>
    Math.min(1, Math.max(0, (121 - Math.hypot(x - 5, y - 141)) / 104));
  shape(face, X, (x, y, d) => d + 46 * bridge(x, y));
  shape(face, Y, (x, y, d, v) => {
    // On a high diagonal the near jaw bends inward. Let the two sides
    // rise a little less while the tip of the chin keeps its path.
    const jaw =
      v > 0 ? 4 * ease(44, 0, Math.hypot(Math.abs(x) - 55, y - 21)) : 0;
    return d + 23 * bridge(x, y) - jaw;
  });

  // Only the far ear moves less than 10 px at full turn on Stella's
  // cut (the cheek moves 23 px). Let the lobe disappear behind the
  // cheek gradually, sampling the same angles as the eyes.
  const turn = face.warps.find((w) => w.parameter === X);
  const [left, rest, right] = turn.keyforms;
  turn.keyforms = angles.map((value) => {
    if (!value) return rest;
    const t = value / 30;
    const key = value < 0 ? left : right;
    return {
      value,
      offsets: key.offsets.map((d, i) => {
        const farEar = i % 2 === 0 && Math.abs(d) * face.width < 10;
        const tuck = farEar ? (36 * t) / face.width : 0;
        return Number((Math.abs(t) * (d - tuck)).toFixed(6));
      }),
    };
  });
  roundChin(face);
}

function roundChin({ mesh, width, height, transform, texture }) {
  const { uv } = texture;
  for (let i = 0; i < mesh.vertices.length; i += 2) {
    const x = transform.x + mesh.vertices[i] * width;
    const y = transform.y + mesh.vertices[i + 1] * height;
    // Only the bottom row of the jaw, below the ears.
    if (y > 85 || y > 0.7 * Math.abs(x)) continue;

    // The mesh cut through the stroke. Reach the bottom of the drawing
    // at the tip, giving it just enough room to keep the old face length.
    mesh.vertices[i + 1] -= (y < 2 ? 2 : 5) / height;
    mesh.uvs[i + 1] = Math.min(
      uv.y + uv.height,
      mesh.uvs[i + 1] + (5 * uv.height) / height,
    );
    // Spread the round part of the line, centred 3 px right of the axis.
    const spread = 0.45 * ease(50, 10, Math.abs(x));
    mesh.uvs[i] += ((3 - x) * spread * uv.width) / width;
  }
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

// The two layers share the same outline above Stella's ears. Fit an
// ellipse to that ink in model pixels, with its top at y = 550.
const crown = { y: 294, rx: 248, ry: 256 };

// The rim barely travels. The parting rolls around it and the bangs
// lead the turn. Both layers sample this surface at the same angles.
function hairTurn(id, x, y, t) {
  const u = Math.abs(x);
  const side = Math.sign(x);
  const h = Math.max(0, y - crown.y);
  const top = ease(250, 550, y);
  const angle = (Math.PI / 18) * t * top;
  const radius = crown.rx + 45 * ease(482, 225, y);
  const depth = 1 - (Math.min(u, 266) / radius) ** 2 - (h / crown.ry) ** 2;
  const lead = 73 - 13 * ease(400, 230, y);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let dx =
    x * (cos - 1) + h * sin + t * lead * depth - 0.04 * t * t * x * (1 - top);
  let dy = h * (cos - 1) - x * sin;

  if (id === "hair_back") {
    // The wave behind the near ear comes into view. The outer curls
    // turn away from the nose, progressively less past the shoulders.
    const loose = ease(385, 173, y);
    const shoulder = ease(130, -245, y);
    const outer = ease(160, 330, u - 130 * shoulder);
    const drape = ease(20, -415, y);
    const inner = 25 * (1 - shoulder) - 0.035 * t * x;
    const rear = -45 + 23 * drape + 0.048 * t * x * (1 - drape);
    const lift = (20 - 14 * drape) * ease(120, 270, u);
    // Keep the second copy of the crown outline under the first.
    const inset = 0.025 * t * t * ease(320, 442, y);
    return [
      mix(dx, t * mix(inner, rear, outer), loose) - inset * x,
      mix(dy, t * side * lift, loose) - inset * h,
    ];
  }

  const far = (1 + t * side) / 2;
  if (id === "hair_front") {
    // Locally undo the shear where the star is painted into the bangs.
    const pin = Math.exp(-((x - 167) ** 2 + (y - 331) ** 2) / (2 * 42 ** 2));
    dx += 0.29 * (x - 167) * pin * t;
    dy = mix(dy, -5 * t, pin);
  } else {
    const hanging = ease(190, -242, y);
    dx = mix(dx, t * (33 - 22 * far), hanging);
    dy += 20 * side * t * hanging;
  }

  // Keep the dark roots over the temples. The far lock curves inward
  // below the eye. Both corrections reach across the fringe/lock join.
  const temple = ease(109, 205, u) * ease(317, 230, y) * ease(133, 209, y);
  const cheek = ease(190, 98, y) * ease(-182, 71, y);
  dx -= t * (18 * (1 - far) * temple + 12 * far * cheek);
  return [dx, dy];
}

function turnHair(hair, angles) {
  const { id, transform, width, height, mesh, warps } = hair;
  const turn = warps.find((w) => w.parameter === X);
  turn.keyforms = angles.map((value) => {
    const offsets = [];
    for (let i = 0; i < mesh.vertices.length; i += 2) {
      const x = transform.x + mesh.vertices[i] * width;
      const y = transform.y + mesh.vertices[i + 1] * height;
      const [dx, dy] = hairTurn(id, x, y, value / 30);
      offsets.push(
        Number((dx / width).toFixed(5)),
        Number((dy / height).toFixed(5)),
      );
    }
    return { value, offsets };
  });
}

function tuneHair(part, angles) {
  const front = part("hair_front");
  const back = part("hair_back");
  const locks = [part("hair_side_L"), part("hair_side_R")];
  for (const hair of [front, back, ...locks]) turnHair(hair, angles);

  // Keep the top edge steady while a nod reveals more of the parting.
  shape(back, Y, (x, y, d, v) => {
    const top = ease(446, 550, y);
    const curls =
      ease(423, 121, y) * ease(-331, 61, y) * ease(150, 270, Math.abs(x));
    return (
      d + (v > 0 ? -5 * top : 20 * ease(260, 428, y) - 9 * top) + 8 * curls
    );
  });
  shape(front, Y, (x, y, d, v) => {
    const u = Math.abs(x);
    const up = v > 0;
    const ear = ease(114, 182, u) * ease(312, 184, y) * ease(83, 165, y);
    const bangs = ease(188, 70, u) * ease(150, 244, y);
    const forehead = (up ? 11 : 8) * bangs + 4 * ease(230, 378, y);
    const rim = (x / crown.rx) ** 2 + ((y - crown.y) / crown.ry) ** 2;
    const arch = ease(1.1, 0.42, rim);
    const lower = d - (up ? 16 : 9) * ear + forehead;
    return mix(lower, up ? 4 + 26 * arch : 11 + 32 * arch, ease(298, 482, y));
  });

  for (const lock of locks) {
    shape(lock, Y, (_, y, d, v) => {
      const hang = ease(191, -93, y);
      const dy = v > 0 ? 10 + 14 * hang : 29 - 7 * hang;
      return mix(d, dy, ease(308, 181, y));
    });
  }
  // The quick Shake reaches 12.3 on X, the Tilt under 2 on Z. Let the
  // roots give less beyond those motions so two full swings together
  // don't carry the fringe over the iris. Keep full travel at the tips.
  for (const hair of [front, ...locks]) {
    limitSway(hair, "ParamHairSwayX", 13);
    limitSway(hair, "ParamHairSwayZ", 4);
  }
}

function limitSway(hair, parameter, free) {
  const warp = hair.warps.find((w) => w.parameter === parameter);
  const [left, rest, right] = warp.keyforms;
  const inner = ({ value, offsets }) => ({
    value: Math.sign(value) * free,
    offsets: offsets.map((d) => (d * free) / Math.abs(value)),
  });
  warp.keyforms = [left, inner(left), rest, inner(right), right];
  shape(hair, parameter, (_, y, d, v) => {
    const root = 0.55 * Math.min(1, (free + 1) / Math.abs(v));
    return d * (root + (1 - root) * ease(180, -280, y));
  });
}

// The painted V under her chin should turn without pulling the collar.
function turnNeck(body) {
  body.warps = [X, Y].map((parameter) => ({
    parameter,
    keyforms: [-30, 0, 30].map((value) => ({
      value,
      offsets: body.mesh.vertices.map(() => 0),
    })),
  }));
  const neck = (y) => ease(-90, -33, y) * ease(96, 20, y);
  shape(body, X, (x, y) => 16 * neck(y) * ease(46, 0, Math.abs(x)));
  shape(
    body,
    Y,
    (x, y, d, v) => (v > 0 ? 18 : 10) * neck(y) * ease(90, 45, Math.abs(x)),
  );
}
