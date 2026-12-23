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
(`mkdir -p iki-char/parts` first). The prompts are the two quoted bullets
`mouth_keyed.png` and `mouth_interior.png` in the **iki-character** skill's
`parts.md` Step 1: open that file, copy both verbatim, and set `<STYLE>` to the picture's
own drawing style, hair and skin colours. Pick the keyed mouth whose green is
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
