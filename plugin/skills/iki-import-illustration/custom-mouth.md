# A custom lip set for one picture

Use this only when the user wants a mouth drawn to match the picture.
Before generating, explain that the bundled mouth is free and works offline,
and that drawing a custom one sends their picture to the image service and
may cost money (four images, two candidates per file). Ask for permission.
If they decline or do not answer, use the bundled pair. Permission for other
drawings does not cover these or a retry.

After approval, run the **iki-create-image** skill's `gen-images.sh`
(`skills/iki-create-image/gen-images.sh` in the plugin) from the project root,
where the `iki-char/` paths below resolve, with the user's picture
as `--ref`, two variants of each file, into `iki-char/parts/`
(`mkdir -p iki-char/parts` first). Copy the two prompts under "The prompts" below
verbatim, and set `<STYLE>` to the picture's own drawing style, hair and skin
colours. Pick the keyed mouth whose green is
flat and even, whose outline closes all round and whose upper line is of
medium weight and ends at the corners; pick the interior with the least lip:

```bash
gen-images.sh --ref iki-char/picture.png iki-char/parts \
  "<mouth_keyed prompt>::mouth_keyed-a.png" "<mouth_keyed prompt>::mouth_keyed-b.png" \
  "<mouth_interior prompt>::mouth_interior-a.png" "<mouth_interior prompt>::mouth_interior-b.png"
```

Use the two picked paths in place of the bundled paths in Step 5. Keep
the same landmarks and any decomposition. If the cut refuses a key, check
the other candidate before requesting another generation. With a closed
mouth, pass the full `CLOSEDMOUTH` object to Step 8 to carry the original
corner ink. If the tips double in the close-up, rig again with just `line`.

## The prompts

"The composer" here is the code that keys and splits the pair, in the cut as in
`compose_layers_from_parts`.

- **mouth_keyed.png** — "A single anime mouth open mid-speech, `<STYLE>`, the reference character's mouth drawn alone: a MEDIUM-weight dark upper lip line — not bold, not the thickest line in the drawing — curving over the opening and ending exactly at the two mouth corners with NOTHING past them — NO flick, hook, tick or fork at, past or below the corners — below the opening, the lower lip is a soft shade only — a solid, opaque patch of skin colour a little deeper than the face's, its lower edge soft, with NO outline of its own: no line under or around the lower lip, no lip-liner; the opening's outline is the only line below the green — and ONE clean, closed outline running all the way round the opening with no break. Paint the ENTIRE inside of the opening, everything between the upper line and the lower lip, ONE flat pure green #00FF00 — a chroma-key fill: NO teeth, NO tongue, NO shading, NO gradient, nothing drawn inside the green. Transparent background, centered, nothing else." _(Generate 2 variants and pick a flat even green with the outline closed all round and the upper line medium, ending at the corners. The composer keys the green out and cuts the three lip layers from it, so an outline with a break, green outside the opening, or more than one green region is refused naming this file. The rig thins the drawn line to `UPPER_THIN` (0.7 — `packages/editor/src/auto-rig/mouth.ts`) of its height at every opening and tapers its closed ends, so draw it medium and never thinner than the reference's mouth line: a thin one still comes back as `lip_upper: the upper line is N px` — regenerate it bolder. Anything drawn past a corner is a regeneration too: shut, the rig pulls a drawn flick toward the corner and thins it, but a small tick stays on the closed mouth. Closed, the skin tucks under the upper line, so a lower lip drawn with its own outline stays visible as a second line under the first (bob's first generation read as a separate pouty lip): an outlined lower lip is a regeneration too. The patch must be painted opaque: the composer reads the skin's top edge at alpha ≥ 128 and refuses a set with no skin under the opening, and a faint wash is not skin.)_
- **mouth_interior.png** — "The inside of an open anime mouth, `<STYLE>`, drawn alone and filling the image: a mid red-brown mouth cavity shaped like the opening — not near-black, and clearly darker than the tongue — a WIDE white band of upper teeth along its top edge, about a third of its height, and a pink tongue at its bottom. NO lips, NO lip line, NO skin, NO outline around it — only the cavity, the teeth and the tongue. Transparent background, centered, nothing else." _(Generate 2 variants. Both interiors of the spike drew a peach lower lip despite the negation, so the composer trims skin-coloured paint at the drawing's rim and refuses one that is nothing else. It is stretched to the keyed opening and masked by it, so its shape hardly matters; its colours and its teeth do. The composer splits it by lightness: what is under luma 100 is the cavity, and what is not is cut into `mouth_teeth` (above each column's middle, riding the upper line) and `mouth_tongue` (below it, riding the opening's bottom), so a cavity as light as the tongue comes back as light paint: its upper half as `mouth_teeth` (riding the line) and its lower half as `mouth_tongue`. Pick the one with the least lip.)_

## Pitfalls

- **The mouth key is strict.** A thin upper line composes, with a measure warning to regenerate `mouth_keyed.png` bolder. These are refused, each naming `mouth_keyed.png`: an outline that is broken or not closed at the composed size, no green, green outside the opening, more than one opening, no skin under the opening. A lower lip with its own outline is not refused but shows as a second line on the closed mouth: regenerate `mouth_keyed.png` with the lower lip as a shade. `mouth_interior.png` is refused only when it is nothing but lips, or opaque on a non-white ground, or on a white one too noisy or shaded to key (a fake-transparency checkerboard). An off-green or shaded fill, teeth drawn into the green, or green on the lip are the usual causes. Generate 2 variants of each and pick the flat one.
- **The interior is split by lightness.** What is under luma 100 is the cavity, the rest becomes `mouth_teeth` / `mouth_tongue`: a cavity drawn as light as the tongue comes back as light paint, its upper half as `mouth_teeth` (riding the line) and its lower half as `mouth_tongue`, and an interior with nothing lighter writes neither (both in `skipped`). Ask for a mid red-brown cavity clearly darker than the pink tongue, and a wide white teeth band.
