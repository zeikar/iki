// Wave's bangs hide her brows, so smaller irises help sell the surprise.
export function tuneWave(model) {
  const parameter = "ParamSurprise";
  model.parameters.push({
    id: parameter,
    name: "Surprise",
    min: 0,
    max: 1,
    default: 0,
  });
  model.expressions
    .find((e) => e.id === "surprised")
    .parameters.push({ parameter, value: 1, blend: "overwrite" });
  const bind = (channel, to) => ({ parameter, channel, from: 0, to });
  for (const part of model.parts) {
    if (part.id.startsWith("iris_")) {
      const shrink = 0.8 - 1;
      part.bindings.push(bind("scaleX", shrink), bind("scaleY", shrink));
    }
    if (part.deformer !== "mouthWarp") continue;
    // The closed drawing is already smiling. Ease the extra vertical bend.
    const form = part.warps.find((w) => w.parameter === "ParamMouthForm");
    const { offsets } = form.keyforms.find((k) => k.value === 1);
    for (let i = 1; i < offsets.length; i += 2) {
      offsets[i] = Number((offsets[i] * 0.71).toFixed(5));
    }
  }
}
