import { readFileSync } from "node:fs";
import { ease } from "./shape.mjs";

const X = "ParamAngleX";
const Y = "ParamAngleY";
const mix = (a, b, t) => a + (b - a) * t;
const round = (d) => Number(d.toFixed(5));
const stops = (p, id) => p.warps.find((w) => w.parameter === id).keyforms;

// Six drawings in fringe.png. The outer bangs share a tile, split at the
// column through the parting. All cuts use the original front mesh so they
// inherit the same turn, nod, roll and springs. x is measured from the
// canvas centre, y down from the crown, both in pixels.
const cuts = [
  // id, tile, left, right, top, bottom
  ["hair_front", 0, -253, 257, 0, 431],
  ["fringe_R", 3, -215, 2, 8, 350],
  ["fringe_L", 3, 2, 215, 8, 350],
  ["temple_R", 1, -215, 32, 8, 431],
  ["temple_L", 2, -32, 215, 8, 431],
  ["fringe", 4, -134, 135, 33, 312],
  ["wisp", 5, -34, 218, 33, 358],
];

function cutMesh(
  { vertices, indices },
  points,
  uv,
  [, tile, l, r, top, bottom],
) {
  const mesh = { vertices: [], uvs: [], indices: [] };
  const source = [];
  const used = new Map();
  function take(i) {
    if (!used.has(i)) {
      used.set(i, source.length);
      source.push(i);
      const u = vertices[2 * i],
        v = vertices[2 * i + 1];
      mesh.vertices.push(u, v);
      mesh.uvs.push(
        round(uv.x + (0.5 + u) * uv.width),
        round(uv.y + (0.5 - v) * uv.height),
      );
    }
    return used.get(i);
  }
  // Trim transparent triangles outside the sweep of each lock. They
  // otherwise reach across the face into a different part of the turn.
  for (let k = 0; k < indices.length; k += 3) {
    const face = indices.slice(k, k + 3);
    const p = face.map((i) => points[i]);
    if (p.some(([x, y]) => x < l || x > r || y < top || y > bottom)) continue;
    const x = (p[0][0] + p[1][0] + p[2][0]) / 3;
    const y = (p[0][1] + p[1][1] + p[2][1]) / 3;
    if (tile >= 1 && tile <= 3) {
      const inner = Math.min(0.51 * y - 55, tile === 3 ? 14 : 102);
      if (Math.abs(x) > 80 + y || Math.abs(x) < inner) continue;
    }
    if (tile === 5 && (x > 16 + 0.65 * y || x < 0.5 * y - 84)) continue;
    mesh.indices.push(...face.map(take));
  }
  return { mesh, source };
}

// Move a lock about its own centre line. The near one uncovers more of
// the hair behind it. Stretching the same pixels across that gap doubles
// the width of the strand. Bend the roots along the arc of the skull.
function turn(id, reach, value, x, y, dy) {
  const t = value / 30;
  const root = 0.85 * reach * t;
  let dx;
  if (id === "fringe" || id === "wisp") {
    dx = mix(root, 0.985 * reach * t, ease(25, 289, y));
    dx -=
      id === "fringe"
        ? 0.09 * t * t * x
        : (0.16 * t + 0.15 * ease(22, 200, y)) * t * x;
  } else {
    const side = id.endsWith("_R") ? -1 : 1;
    const near = side * t < 0;
    const temple = id.startsWith("temple");
    const axis = side * (temple ? 160 : 128) * ease(-30, 196, y);
    const lead = temple
      ? 0.03 * ease(310, 410, y)
      : (near ? 0.22 : 0.08) * ease(80, 239, y);
    const tip =
      reach * t * (0.48 + lead) +
      t * t * ((near ? 0.02 : -0.15) * (x - axis) - 0.09 * axis);
    dx = mix(root - 0.08 * t * t * x, tip, ease(25, 235, y));
  }
  const u = Math.max(-150, Math.min(150, x));
  const arc = (-dx * (u + dx / 2)) / 267;
  return [dx, mix(dy, arc * ease(230, 20, y), 0.7)];
}

const crest = (y) => mix(0.2, 1, ease(0, 62, y));

// The back notch stays at the top. Carry the stroke just in front
// of it under the moving parting, or a nod reveals a second hairline.
const parting = (x, y) =>
  ease(7, 42, y - (x * x) / 415) *
  ease(175, 45, y) *
  ease(128, 28, Math.abs(x));

function positions({ width, height, mesh, transform }) {
  const points = [];
  for (let i = 0; i < mesh.vertices.length; i += 2) {
    points.push([
      transform.x + width * mesh.vertices[i],
      550 - transform.y - height * mesh.vertices[i + 1],
    ]);
  }
  return points;
}

export function splitFringe(model, part) {
  const front = part("hair_front");
  const { width, height, mesh } = front;
  const png = readFileSync(new URL("./fringe.png", import.meta.url));
  const index =
    model.textures.push({
      source: "data:image/png;base64," + png.toString("base64"),
    }) - 1;
  const points = positions(front);
  // The edge of the short bang just above her brows.
  const tip = points.findIndex(
    ([x, y]) => Math.abs(x) < 4 && Math.abs(y - 287) < 3,
  );
  if (tip === -1) throw new Error("Stella's fringe mesh misses the brow");
  const reach = stops(front, X).at(-1).offsets[2 * tip] * width;
  const pitch = new Map(
    stops(front, Y).map((f) => [f.value, f.offsets[2 * tip + 1] * height]),
  );
  function bend(piece, id, tile, points, source, side = false) {
    const { width, height } = piece;
    const swing = [
      [0.3, 0.3],
      [0.87, 0.78],
      [0.87, 0.78],
      [1.09, 1.14],
      [0.96, 1],
      [1.34, 1.4],
    ][tile];
    const nod = new Array(source.length).fill(0);
    function key(parameter, { offsets, ...frame }, cross = 0) {
      const moved = source.flatMap((i, j) => {
        const [x, y] = points[i];
        let dx = offsets[2 * i] * width,
          dy = offsets[2 * i + 1] * height;
        const v = frame.value;
        const weight = side ? ease(490, 365, y) : 1;
        if (parameter === X && v) {
          if (tile === 0) {
            const slide = 17 * (v / 30) * parting(x, y);
            dx = (dx * crest(y) + slide) * (1 - 0.74 * ease(91, 216, y));
            dy = dy * crest(y) - (slide * (x + (65 * v) / 30)) / 275;
          } else {
            [dx, dy] = turn(id, reach, v, x, y, dy);
          }
        } else if (parameter === Y && v) {
          const before = dy;
          const end = pitch.get(v);
          const root = v < 0 ? 0.72 * end : -4;
          if (tile === 0) {
            dy = mix(dy, root, 0.75 * parting(x, y));
            if (v < 0)
              dy *= 1 - 0.5 * ease(93, 194, y) * ease(52, 168, Math.abs(x));
          } else {
            dy = mix(
              dy,
              root,
              v < 0 ? ease(275, 45, y) : 0.6 * ease(94, 16, y),
            );
            if (tile >= 4) {
              const share =
                v < 0
                  ? mix(0.72, 1, ease(39, 292, y))
                  : Math.min(1, (y - 16) / 277);
              dy = mix(dy, end * share, 0.5 * ease(32, 121, y));
            }
          }
          nod[j] += dy - before;
        } else if (parameter === "xy") {
          dx *= tile === 0 ? 0.39 : 1 - 0.63 * ease(201, 76, y);
          if (tile === 0) dy *= 0.39;
          dy += cross * nod[j];
        } else if (parameter.startsWith(side ? "ParamHairSway" : "ParamHair")) {
          const free = tile === 0 ? 1 : ease(42, 197, y);
          dx *= mix(1, swing[0], free);
          dy *= mix(1, swing[1], free);
        }
        return [
          round(mix(offsets[2 * i], dx / width, weight)),
          round(mix(offsets[2 * i + 1], dy / height, weight)),
        ];
      });
      return { ...frame, offsets: moved };
    }
    piece.warps = piece.warps.map((w) => ({
      ...w,
      keyforms: w.keyforms.map((f) => key(w.parameter, f)),
    }));
    // The cross keys include the nod's quadratic easing. Carry the
    // change to the two ends through those in-betweens as well.
    const { warp2d } = piece;
    const { valuesX, valuesY, keyforms2d } = warp2d;
    piece.warp2d = {
      ...warp2d,
      keyforms2d: keyforms2d.map((f, i) => {
        const t = Math.abs(valuesY[Math.floor(i / valuesX.length)]) / 30;
        return key("xy", f, (t * t - t) / 2);
      }),
    };
  }

  const pieces = cuts.map((cut, layer) => {
    const [id, tile] = cut;
    const uv = {
      x: (1 + (tile % 3) * 512) / 1536,
      y: (1 + Math.floor(tile / 3) * 434) / 868,
      width: width / 1536,
      height: height / 868,
    };
    const slice = cutMesh(mesh, points, uv, cut);
    const piece = {
      ...front,
      id,
      order: front.order + layer,
      texture: { index, uv },
      mesh: slice.mesh,
    };
    bend(piece, id, tile, points, slice.source);
    return piece;
  });
  model.parts.splice(model.parts.indexOf(front), 1, ...pieces);
  part("star").order = front.order + pieces.length;

  // The notch at the back and the front plate share the same outline.
  const back = part("hair_back");
  const coords = positions(back);
  for (const { value, offsets } of stops(back, X)) {
    if (!value) continue;
    for (let i = 0; i < coords.length; i++) {
      const h = crest(coords[i][1]);
      offsets[2 * i] = round(h * offsets[2 * i]);
      offsets[2 * i + 1] = round(h * offsets[2 * i + 1]);
    }
  }
  // Keep overlapping ink together until the long strands leave the temples.
  for (const side of ["R", "L"]) {
    const lock = part("hair_side_" + side);
    const pts = positions(lock);
    bend(
      lock,
      "temple_" + side,
      1,
      pts,
      pts.map((_, i) => i),
      true,
    );
  }
}
