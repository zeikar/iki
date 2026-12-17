import { createGridMesh } from "../../packages/editor/dist/index.mjs";

// Stella's lid creases were painted onto the skin. Reuse those pixels on
// the eye grids, behind the upper lashes, and fade them as the lids shut.
export function tuneStella(model) {
  const part = (id) => model.parts.find((p) => p.id === id);
  smoothFringe(part("hair_front"));
  const face = part("face");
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

// The star and the locks at Stella's temples bend sharply where the cap
// gives way to the bangs. Spread the turn along each column over roughly
// two mesh rows (60 px). The rows near the brows are closer together.
function smoothFringe({ height, mesh, warps }) {
  const { vertices } = mesh;
  const turn = warps.find((w) => w.parameter === "ParamAngleX");
  for (const key of turn.keyforms) {
    if (key.value === 0) continue;
    key.offsets = key.offsets.map((offset, i, offsets) => {
      if (i % 2) return offset;
      let sum = 0;
      let weight = 0;
      for (let j = 0; j < vertices.length; j += 2) {
        if (vertices[j] !== vertices[i]) continue;
        const dy = (vertices[j + 1] - vertices[i + 1]) * height;
        const w = Math.exp(-0.5 * (dy / 60) ** 2);
        sum += offsets[j] * w;
        weight += w;
      }
      return Number((sum / weight).toFixed(5));
    });
  }
}
