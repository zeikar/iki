const X = "ParamAngleX";
const Y = "ParamAngleY";

export function tuneStella(model) {
  const part = (id) => model.parts.find((p) => p.id === id);
  tuneFace(part("face"));
  tuneHair(part);
  turnNeck(part("body"));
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

function tuneFace(face) {
  // The nose's glint was painted onto the face, 17 px above the nose.
  // The skin keeps up with the nose but for 17 px on a full turn and 23 px
  // on a full nod. Add those, tapering to zero before the outline.
  const bridge = (x, y) =>
    Math.min(1, Math.max(0, (121 - Math.hypot(x - 5, y - 141)) / 104));
  shape(face, X, (x, y, d) => d + 17 * bridge(x, y));
  shape(face, Y, (x, y, d, v) => {
    // On a high diagonal the near jaw bends inward. Let the two sides
    // rise a little less while the tip of the chin keeps its path.
    const jaw =
      v > 0 ? 4 * ease(44, 0, Math.hypot(Math.abs(x) - 55, y - 21)) : 0;
    return d + 23 * bridge(x, y) - jaw;
  });

  smoothChin(face);
  roundChin(face);
}

// The chin leads the turn, which bends the far jaw line where one mesh cell
// meets the next. Spread that lead over the whole tip.
function smoothChin(face) {
  const { keys, at, smooth } = turnField(face);
  keys.forEach(({ value, offsets }, k) => {
    if (!value) return;
    at.forEach(([x, y], i) => {
      const calm = ease(75, 35, y) * ease(125, 80, Math.abs(x));
      if (!calm) return;
      const [dx] = smooth(k, x, y);
      offsets[2 * i] = Number(
        mix(offsets[2 * i], dx / face.width, calm).toFixed(5),
      );
    });
  });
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

// Both layers draw the outline of her crown. Near it, turn the bangs as the
// back hair behind them turns, so the two lines stay one. The projection is
// steepest at the edge, where the mesh would draw it as a wave: take both
// turns from their averages there.
function shareRim(front, back) {
  const [bangs, behind] = [turnField(front), turnField(back)];
  bangs.keys.forEach(({ value, offsets }, k) => {
    if (!value) return;
    bangs.at.forEach(([x, y], i) => {
      const r = rimAt(x, y);
      const low = ease(190, 300, y);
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

// The projected turn squeezes the star with the bangs it is painted on.
// Hold most of its shape; a flat pin still foreshortens a little.
const star = { x: 167, y: 331 };
function holdStar(hair) {
  const { width, height, transform, mesh, warps } = hair;
  const place = (i) => [
    transform.x + mesh.vertices[i] * width,
    transform.y + mesh.vertices[i + 1] * height,
  ];
  const at = (i) => {
    const [x, y] = place(i);
    return Math.hypot(x - star.x, y - star.y);
  };
  for (const { value, offsets } of warps.find((w) => w.parameter === X)
    .keyforms) {
    if (!value) continue;
    let sum = 0;
    const mid = [0, 0];
    for (let i = 0; i < offsets.length; i += 2) {
      const w = Math.exp(-(at(i) ** 2) / (2 * 14 ** 2));
      sum += w;
      mid[0] += w * offsets[i];
      mid[1] += w * offsets[i + 1];
    }
    for (let i = 0; i < offsets.length; i += 2) {
      // Let go before the rim, which stays with the back hair.
      const hold =
        0.9 * ease(130, 36, at(i)) * ease(0.92, 0.6, rimAt(...place(i)));
      for (const j of [0, 1])
        offsets[i + j] = Number(
          mix(offsets[i + j], mid[j] / sum, hold).toFixed(5),
        );
    }
  }
}

function tuneHair(part) {
  const front = part("hair_front");
  const back = part("hair_back");
  const locks = [part("hair_side_L"), part("hair_side_R")];
  shareRim(front, back);
  holdStar(front);
  // The turn opens skin between the near ear and the lock in front of it.
  // Let the lock, and the bangs over its root, stay back by the gap.
  for (const hair of [front, ...locks]) {
    shape(hair, X, (x, y, d, v) => {
      if (x * v > 0) return d;
      const temple = ease(100, 150, Math.abs(x)) * ease(330, 235, y);
      return d - 17 * temple * ease(40, 150, y);
    });
  }

  // On the way down the rig rolls the parting on both layers.
  shape(back, Y, (x, y, d, v) => {
    const top = ease(446, 550, y);
    const curls =
      ease(423, 121, y) * ease(-331, 61, y) * ease(150, 270, Math.abs(x));
    return d - (v > 0 ? 5 * top : 0) + 8 * curls;
  });
  shape(front, Y, (x, y, d, v) => {
    const u = Math.abs(x);
    const ear = ease(114, 182, u) * ease(312, 184, y) * ease(83, 165, y);
    if (v < 0) return d - 9 * ear;
    const bangs = ease(188, 70, u) * ease(150, 244, y);
    const forehead = 11 * bangs + 4 * ease(230, 378, y);
    const rim = (x / crown.rx) ** 2 + ((y - crown.y) / crown.ry) ** 2;
    const arch = ease(1.1, 0.42, rim);
    const lower = d - 16 * ear + forehead;
    return mix(lower, 4 + 26 * arch, ease(298, 482, y));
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
