// Wave's bangs hide her brows. Let the irises and a rounder mouth sell the
// surprise without changing the mouth opening used for speech.
export function tuneWave(model) {
  const parameter = "ParamSurprise";
  model.parameters.push({
    id: parameter,
    name: "Surprise",
    min: 0,
    max: 1,
    default: 0,
  });
  const surprised = model.expressions.find((e) => e.id === "surprised");
  surprised.parameters = [
    ...surprised.parameters.filter((t) => t.parameter !== "ParamMouthForm"),
    { parameter, value: 1, blend: "overwrite" },
    { parameter: "ParamMouthForm", value: -0.68, blend: "overwrite" },
  ];
  const bind = (channel, to) => ({ parameter, channel, from: 0, to });
  for (const part of model.parts) {
    if (part.id.startsWith("iris_")) {
      const shrink = 0.8 - 1;
      part.bindings.push(bind("scaleX", shrink), bind("scaleY", shrink));
    }
    if (part.deformer !== "mouthWarp") continue;
    // All five layers scale around the same upper lip line at y = 259.
    part.bindings = [
      ...(part.bindings ?? []),
      bind("scaleX", -0.39),
      bind("scaleY", 0.25),
      bind("translateY", (part.transform.y - 259) * 0.25),
    ];

    // Keep the rounder full opening. The rig follows Wave's drawn tips
    // through speech, where pulling them in again would pinch the mesh.
    const open = part.warps.find((w) => w.parameter === "ParamMouthOpenY");
    const full = open.keyforms.find((k) => k.value === 1).offsets;
    for (let i = 0; i < full.length; i += 2) {
      const x = part.width * (part.mesh.vertices[i] + full[i]);
      const edge = Math.max(0, Math.abs(x) - 17.5);
      const tip = Math.max(0, Math.abs(x) - 20);
      const dx = -Math.sign(x) * (0.19 * edge + 0.32 * tip);
      full[i] = Number((full[i] + dx / part.width).toFixed(5));
    }
    // The closed drawing is already smiling. Ease the extra vertical bend.
    const form = part.warps.find((w) => w.parameter === "ParamMouthForm");
    const { offsets } = form.keyforms.find((k) => k.value === 1);
    for (let i = 1; i < offsets.length; i += 2) {
      offsets[i] = Number((offsets[i] * 0.71).toFixed(5));
    }
  }
}
