// In this decomposition the two wisps at the nape came off with the
// fringe. Put that rectangle of the same atlas behind the neck and let
// the jaw carry it: the bangs lift much farther than the chin.
export function tuneTwin(model) {
  const { parts } = model;
  const { mesh, transform, width, height, texture, color, deformer } =
    parts.find((p) => p.id === "hair_front");
  const nape = (i) =>
    Math.abs(mesh.vertices[2 * i] * width + transform.x) < 135 &&
    mesh.vertices[2 * i + 1] * height + transform.y < -40;
  const ink = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const tri = mesh.indices.slice(i, i + 3);
    if (!tri.every(nape)) ink.push(...tri);
  }
  mesh.indices = ink;
  const { index, uv } = texture;
  const u = uv.width / width,
    v = uv.height / height;
  const body = parts.findIndex((p) => p.id === "body");
  parts.splice(body, 0, {
    id: "nape",
    color,
    deformer,
    width: 240,
    height: 60,
    order: parts[body].order - 0.5,
    transform: { x: 0, y: -89 },
    texture: {
      index,
      uv: {
        x: uv.x + 146 * u,
        y: uv.y + 581 * v,
        width: 240 * u,
        height: 60 * v,
      },
    },
    bindings: [
      { parameter: "ParamAngleX", channel: "translateX", from: -42, to: 42 },
      { parameter: "ParamAngleY", channel: "translateY", from: -38, to: 61 },
    ],
  });
}
