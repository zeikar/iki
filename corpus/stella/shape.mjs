const Y = "ParamAngleY";

export function ease(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Work in model pixels. Positive travel follows the direction of the turn
// for either side. Keep the drawing at rest and the other axis intact.
export function shape(part, parameter, travel) {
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
