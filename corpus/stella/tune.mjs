import { ease, shape } from "./shape.mjs";
import { splitFringe } from "./fringe.mjs";

const X = "ParamAngleX";
const Y = "ParamAngleY";

export function tuneStella(model) {
  const part = (id) => model.parts.find((p) => p.id === id);
  tuneFace(part("face"));
  tuneHair(part);
  splitFringe(model, part);
  pinStar(part("star"), part("temple_L"));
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

// The ink both hair layers share above her ears, in model pixels.
const crown = { y: 294, rx: 248, ry: 256 };
// 0 on her axis, 1 on that ink.
function rimAt(x, y) {
  const h = Math.max(0, y - crown.y);
  return (x / crown.rx) ** 2 + (h / crown.ry) ** 2;
}

// A part's turn in model pixels, and an average of it over about a cell of
// the mesh, for places where the cells show in a projected line.
function turnField({ transform, mesh, width, height, warps }) {
  const keys = warps.find((w) => w.parameter === X).keyforms;
  const reach = 34;
  const at = [];
  for (let i = 0; i < mesh.vertices.length; i += 2) {
    at.push([
      transform.x + mesh.vertices[i] * width,
      transform.y + mesh.vertices[i + 1] * height,
    ]);
  }
  const moves = keys.map(({ offsets }) =>
    at.map((_, i) => [offsets[2 * i] * width, offsets[2 * i + 1] * height]),
  );
  // A local straight-line fit, so the average holds up at the mesh's edge.
  const smooth = (k, x, y) => {
    const m = [0, 0, 0, 0, 0, 0];
    const r = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    at.forEach(([px, py], i) => {
      const u = (px - x) / reach;
      const v = (py - y) / reach;
      const w = Math.exp(-(u * u + v * v) / 2);
      if (w < 1e-4) return;
      [1, u, v, u * u, u * v, v * v].forEach((q, n) => (m[n] += w * q));
      for (const j of [0, 1])
        [1, u, v].forEach((q, n) => (r[j][n] += w * q * moves[k][i][j]));
    });
    const [a, b, c, d, e, f] = m;
    const det = a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c);
    return r.map(
      ([p, q, s]) =>
        (p * (d * f - e * e) - b * (q * f - e * s) + c * (q * e - d * s)) / det,
    );
  };
  return { keys, at, smooth };
}

// The sides of the crown share a stroke with the back hair. Average out
// the wave the steep projection draws there. Leave the top arc alone:
// both layers already have matching rows along it.
function shareRim(front, back) {
  const [bangs, behind] = [turnField(front), turnField(back)];
  bangs.keys.forEach(({ value, offsets }, k) => {
    if (!value) return;
    bangs.at.forEach(([x, y], i) => {
      const r = rimAt(x, y);
      const low = ease(190, 300, y) * ease(460, 325, y);
      const calm = ease(0.2, 0.5, r) * low;
      if (!calm) return;
      const own = bangs.smooth(k, x, y);
      const rear = behind.smooth(k, x, y);
      const share = ease(0.4, 1, r) * low;
      [front.width, front.height].forEach((size, j) => {
        const eased = mix(own[j], rear[j], share) / size;
        offsets[2 * i + j] = Number(
          mix(offsets[2 * i + j], eased, calm).toFixed(5),
        );
      });
    });
  });
}

function tuneHair(part) {
  const front = part("hair_front");
  const back = part("hair_back");
  const locks = [part("hair_side_L"), part("hair_side_R")];
  shareRim(front, back);
  // The turn opens skin between the near ear and the lock in front of it.
  // Let the lock, and the bangs over its root, stay back by the gap.
  for (const hair of [front, ...locks]) {
    shape(hair, X, (x, y, d, v) => {
      if (x * v > 0) return d;
      const temple = ease(100, 150, Math.abs(x)) * ease(330, 235, y);
      return d - 17 * (Math.abs(v) / 30) * temple * ease(40, 150, y);
    });
  }

  // The quick Shake reaches 12.3 on X, the Tilt under 2 on Z. Let the
  // roots give less beyond those motions so two full swings together
  // don't carry the fringe over the iris. Keep full travel at the locks' tips.
  for (const hair of [front, ...locks]) {
    limitSway(hair, "ParamHairSwayX", 13);
    limitSway(hair, "ParamHairSwayZ", 4);
  }
}

// The pin keeps its shape and goes where the tuned bangs under its middle go.
// Its bakes follow the bangs as rigged, before this file bends them.
function pinStar(star, { width, height, transform, mesh, warps, warp2d }) {
  const { x, y } = star.transform;
  const { vertices, indices } = mesh;
  const px = (i) => transform.x + vertices[2 * i] * width;
  const py = (i) => transform.y + vertices[2 * i + 1] * height;
  // The cell under its middle, and how near that is to each corner.
  let under;
  for (let t = 0; t < indices.length && !under; t += 3) {
    const [a, b, c] = indices.slice(t, t + 3);
    const [ux, uy] = [px(b) - px(a), py(b) - py(a)];
    const [vx, vy] = [px(c) - px(a), py(c) - py(a)];
    const area = ux * vy - uy * vx;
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
  const pin = ({ offsets, ...key }) => {
    const move = (j) =>
      under.reduce((sum, [i, share]) => sum + share * offsets[2 * i + j], 0);
    const d = [
      (move(0) * width) / star.width,
      (move(1) * height) / star.height,
    ];
    return {
      ...key,
      offsets: star.mesh.vertices.map((_, i) => Number(d[i % 2].toFixed(5))),
    };
  };
  star.warps = warps.map(({ parameter, keyforms }) => ({
    parameter,
    keyforms: keyforms.map(pin),
  }));
  if (warp2d)
    star.warp2d = { ...warp2d, keyforms2d: warp2d.keyforms2d.map(pin) };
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

// Her lashes flick out into long wings. On a turn the far one runs under a
// thin lock, and its tip came out beyond when the lock swung back. Draw the
// wing in as it goes round the face.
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
