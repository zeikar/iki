# Iki Character — one part drawn for a picture

The model is one picture, cut into layers. Some of what a character needs is not in
that picture: a mouth that opens, eyes for an expression, the shirt behind a ribbon.
**Draw that part alone, against the picture, and put it in.** Everything the picture
already shows stays the picture's own paint: never redraw the face, the open eyes or
the bangs to fix a place on them (cut again, or a script of your own, below).

## Which part, and where its steps are

The files are the **iki-import-illustration** skill's unless a row says otherwise.

| the character needs                                 | read                                                                    |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| a mouth in the picture's own style                  | `custom-mouth.md` (the bundled lip set costs nothing: offer that first) |
| a mouth that cannot fold (a dot, a `:3`, fangs)     | "A mouth that cannot fold" below                                        |
| eyes for `squeeze`, `laugh` or `surprised`          | `expression-eyes.md`                                                    |
| hair or clothes that another part hides             | `hidden-paint.md`                                                       |
| the cloth behind a ribbon or a brooch, so it swings | `full-figure.md`, section 4; its movement: `extra-channels.md` here     |
| a skirt that swings                                 | `skirt.md` here                                                         |
| something the picture lacks (a hairpin, a hat)      | "A new part" below                                                      |
| a hand that waves                                   | not on a picture yet: see `SKILL.md`, "Which route"                     |

## Drawing it

- **Ask first.** Every image is billed and takes minutes, and the picture goes to
  the image service. A yes to one drawing does not cover another, or a retry.
- **Attach the picture** (`--ref iki-char/picture.png`, or `reference.png` for a
  character drawn part by part; the **iki-create-image** skill)
  and name its style, hair and skin colours in the prompt as `<STYLE>`, the same words
  in every prompt: a part that ignores the reference is still held by them.
- **Ask for the part alone on a transparent background**, two variants, and pick the
  one that is nothing but the part. Say what must NOT be there, and check it: a "NO" is
  what the image model misses most.
- **Name directions in image terms** ("its tip points to the LEFT of the image").
  "The left eye" is the viewer's to one reader and the character's to another.
- **White on an opaque ground** keys out with the ground: a part that wears white has
  to come back transparent.
- **Fit it to the picture, not the picture to it.** Scale and shift the drawing until
  its lines meet the picture's, and take its colours from the paint beside it. Look at
  the join at full size, at rest and at both ends of the turn.

## A new part

A part the rig has no role for is a custom part: `customParts` in `rig-options.md`
puts it in, and `bakes` there moves it with what it hangs from. Its prompt:

> A single `<what it is>` for an anime character, `<STYLE>`, drawn alone and whole on a transparent background, in the orientation it has on the character (`<for example: hanging straight down, root at the top>`): the complete shape with NO face, NO hair around it and NO other accessory. Its root end, where it attaches, extends as a plain stretch of the same colour past the attachment point, with NO outline stroke across it and NO flat filler band.

Draw that root stretch at least a tenth of the face's width past where the part meets the anchor (its largest slide on a turn: about 40 px on a 400 px face), and keep it inside the anchor's outline by the same margin, so the part never shows a bare edge as it slides.

Put the drawing on a transparent canvas of the layers' size, where it sits on the
character, in a folder that is not the layers' own.

## A mouth that cannot fold

A lip set opens a `:3` as an ordinary mouth and shuts it as a plain line. Done once,
for Kuro (`corpus/kuro` in the Iki repo): rig the lip set as usual, and keep the
picture's drawn mouth over it as a custom part (the mouth's own pixels lifted from the
picture onto a transparent canvas of the layers' size, where they were), `anchor` and `after` `lip_upper`, with
an `occlusion` by `face` on `ParamMouthOpenY` (amount 0 at 0 and
0.03, 1 at 0.12). The character
then rests on its own mouth and talks with the lips. Bake it to follow
`lip_upper` on `ParamAngleX`, `ParamAngleY`, `ParamMouthForm` and
`ParamMouthOpenY` (a stop at 0.1: it is still partly shown there, and without that stop
the gate fails its `TIE`).

Where that is more than the user wants, keep the picture's mouth as the only one (the
import skill's Step 5): exact at rest, stretched when it talks.

## Pitfalls

- **What no prompt, `layout` key or tool option fixes is a script of your own.** The tools hold what is true of every character; what is peculiar to this one (a coloured rim, stray specks) is yours to write. Run it on the layers, or on a part PNG with the original kept beside it under another name outside the parts dir (a part costs a drawing to get back), never on the written `.iki`. Keep each PNG's name, pixel size and transparency, change only the place at fault, and compare renders before and after. A compose trims a part to its paint and scales that to its `w`, so a part with a rim taken off lands slightly bigger: check its place. A compose also writes the layers anew, so keep the script in the workdir and run a layer script again after each one. Inside iki-character-loop the artist writes none: its recomposes would drop the fix, so the orchestrator runs it once the rounds are over.
- **Don't commit generated character art or reference models — and don't derive art from one.** The workdir sits inside the project, so `.gitignore` is the only thing keeping it out of the repo: the `iki` repo ignores `iki-char/`; in any other project, add `iki-char/` before the first run. Keep every generated PNG and `.iki` under it — written anywhere else, they land in a commit. Never feed a licensed model's _art_ to the image model, as a reference or otherwise: the generated character then carries that character's design, which such terms forbid. `.gitignore` stops distribution, not derivation. The plugin ships the **skill and its prompts** — no art.
