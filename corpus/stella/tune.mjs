import { ease, shape } from "./shape.mjs";

const X = "ParamAngleX";
const Y = "ParamAngleY";
const centre = 550; // Stella's two drawings share a 1100 × 1100 canvas.

export function tuneStella(model, [pin]) {
  const part = (id) => model.parts.find((p) => p.id === id);
  tuneFace(part("face"));
  const front = part(pin.anchor);
  tuneHair(front, part("hair_back"));
  pinStar(part(pin.id), front, pin.tie);
  for (const lash of ["lash", "lash_closed", "lash_smile", "lash_lower"]) {
    for (const side of ["L", "R"]) foreshortenWing(part(`${lash}_${side}`));
  }
}

function tuneFace(face) {
  // The nose's glint was painted onto the face, 17 px above the nose.
  // The skin keeps up with the nose but for 17 px on a full turn and 7 px
  // on a full nod. Add those, tapering to zero before the outline.
  const bridge = (x, y) =>
    Math.min(1, Math.max(0, (121 - Math.hypot(x - 5, y - 141)) / 104));
  // At a steeper yaw the far cheek already has very little width left.
  // Give up the glint's extra lead before it compresses that row.
  const turn = face.warps.find((w) => w.parameter === X);
  const reach =
    Math.max(
      ...turn.keyforms.map(({ offsets }) => Math.max(...offsets.map(Math.abs))),
    ) * face.width;
  const lead = Math.min(17, Math.max(0, 132 - reach));
  shape(face, X, (x, y, d, v) => d + lead * (Math.abs(v) / 30) * bridge(x, y));
  shape(face, Y, (x, y, d) => d + 7 * bridge(x, y));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

const clamp = (v) => Math.min(1, Math.max(0, v));
const round = (n) => Math.round(n * 1e5) / 1e5;
const keys = (p, id) => p.warps.find((w) => w.parameter === id).keyforms;

// The hair study measures x from the centre and y down from the top.
function visit(p, apply) {
  const { vertices } = p.mesh;
  for (let k = 0; k < vertices.length; k += 2)
    apply(
      p.transform.x + p.width * vertices[k],
      centre - p.transform.y - p.height * vertices[k + 1],
      k,
    );
}

function tuneHair(front, back) {
  limitSway(front, "ParamHairSwayX", 13);
  limitSway(front, "ParamHairSwayZ", 4);
  // The centre fringe is shorter and lifts less than the side locks.
  for (const warp of front.warps) {
    if (!warp.parameter.startsWith("ParamHairFrontLift")) continue;
    for (const f of warp.keyforms) {
      if (!f.value) continue;
      visit(front, (x, _, k) => {
        f.offsets[k + 1] = round(
          f.offsets[k + 1] * mix(0.68, 1, ease(124, 183, Math.abs(x))),
        );
      });
    }
  }

  // Both drawings describe the same dome. Leave the rim room to bend into
  // the crown and let the fringe tips travel less than the central parting.
  for (const p of [front, back]) {
    const nod = new Float64Array(p.mesh.vertices.length / 2);
    for (const f of keys(p, Y)) {
      if (!f.value) continue;
      const up = f.value > 0;
      visit(p, (x, y, k) => {
        const s = Math.abs(x);
        const rim = 220 * (1 - Math.sqrt(1 - Math.min(1, s / 252) ** 2));
        const top = up
          ? mix(0.18, 1, clamp(y / 56)) *
            (1 - ease(65, 202, y)) *
            ease(157, 4, s)
          : clamp((y - rim) / 55) * (1 - ease(63, 212, y)) * ease(192, 71, s);
        const end =
          ease(146, 288, y) *
          mix(1, 0.68, ease(100, 166, s)) *
          ease(242, 185, s);
        const temple = ease(275, 424, y) * ease(259, 197, s) * ease(70, 134, s);
        const dy =
          top * (up ? -21 : 26) +
          (p === front ? end * (up ? 10 : -11) + temple * (up ? 10 : -12) : 0);
        f.offsets[k + 1] = round(f.offsets[k + 1] - dy / p.height);
        nod[k / 2] -= dy / p.height;
      });
    }
    // Interpolate the asymmetric up/down response between the full nods.
    const grid = p.warp2d;
    for (const [i, f] of grid.keyforms2d.entries()) {
      const a = Math.abs(
        grid.valuesY[Math.floor(i / grid.valuesX.length)] / 30,
      );
      if (!a) continue;
      for (let k = 0; k < f.offsets.length; k += 2)
        f.offsets[k + 1] = round(
          f.offsets[k + 1] + ((a * a - a) / 2) * nod[k / 2],
        );
    }
  }

  // Clear the near eye while the far temple wraps around the cheek.
  for (const f of keys(front, X)) {
    if (!f.value) continue;
    const t = f.value / 30;
    visit(front, (x, y, k) => {
      const s = Math.abs(x);
      const near = x * t < 0;
      const cheek = ease(79, 175, s) * ease(132, 306, y);
      const tip = ease(60, 138, s) * ease(298, 446, y);
      const dx = (near ? -17 : 8) * cheek + (near ? -14.64 : 7.32) * tip;
      f.offsets[k] = round(f.offsets[k] + (t * dx) / front.width);
    });
  }
}

// A rigid pin can only follow one material point. Ease the nearby strands onto
// its motion and keep the more distant hair free to foreshorten on a turn.
function pinStar(star, front, [tieX, y]) {
  const x = tieX - centre;
  const { width, height, transform, mesh } = front;
  const { vertices, indices } = mesh;
  const px = (i) => transform.x + vertices[2 * i] * width;
  const py = (i) => centre - transform.y - vertices[2 * i + 1] * height;
  // Barycentric weights at the painted tie, slightly off the pin's centre.
  let under;
  for (let t = 0; t < indices.length && !under; t += 3) {
    const [a, b, c] = indices.slice(t, t + 3);
    const [ux, uy] = [px(b) - px(a), py(b) - py(a)];
    const [vx, vy] = [px(c) - px(a), py(c) - py(a)];
    const area = ux * vy - uy * vx;
    if (!area) continue;
    const v = ((x - px(a)) * vy - (y - py(a)) * vx) / area;
    const w = (ux * (y - py(a)) - uy * (x - px(a))) / area;
    if (v >= 0 && w >= 0 && v + w <= 1) {
      under = [
        [a, 1 - v - w],
        [b, v],
        [c, w],
      ];
    }
  }
  if (!under) throw new Error("Stella's pin lies outside the front hair mesh");
  const move = (offsets) =>
    [0, 1].map((j) =>
      under.reduce((sum, [i, share]) => sum + share * offsets[2 * i + j], 0),
    );
  for (const warp of [...front.warps, front.warp2d]) {
    const weight = warp.parameter === X && warp !== front.warp2d ? 0.21 : 0.95;
    for (const { offsets } of warp.keyforms ?? warp.keyforms2d) {
      const [u, v] = move(offsets);
      visit(front, (px, py, k) => {
        const w = weight * ease(111, 41, Math.hypot(px - x, py - y));
        if (!w) return;
        offsets[k] = round(mix(offsets[k], u, w));
        offsets[k + 1] = round(mix(offsets[k + 1], v, w));
      });
    }
  }
  const pin = ({ offsets, ...other }) => {
    const [u, v] = move(offsets);
    const dx = round((u * width) / star.width);
    const dy = round((v * height) / star.height);
    return {
      ...other,
      offsets: star.mesh.vertices.map((_, i) => (i % 2 ? dy : dx)),
    };
  };
  star.warps = front.warps.map((w) => ({
    ...w,
    keyforms: w.keyforms.map(pin),
  }));
  star.warp2d = {
    ...front.warp2d,
    keyforms2d: front.warp2d.keyforms2d.map(pin),
  };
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

// Keep the wing of the far lash behind the lock as it swings back.
function foreshortenWing(lash) {
  lash.warps.push(still(lash, X));
  shape(lash, X, (x, _, d, v) =>
    x * v > 0 ? d - 14 * Math.max(0, (Math.abs(x) - 132) / 38) : d,
  );
}

function still({ mesh }, parameter) {
  return {
    parameter,
    keyforms: [-30, 0, 30].map((value) => ({
      value,
      offsets: mesh.vertices.map(() => 0),
    })),
  };
}
