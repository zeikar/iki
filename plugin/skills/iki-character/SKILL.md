---
name: iki-character
description: Make a new, rigged, animated Iki character (`.iki`) from a description, a bust or a full body from head to toe — draw it as ONE finished front-facing picture with the iki-create-image skill, show it to the user, then split that picture into layers and rig them with the iki-import-illustration skill, so the model looks like the picture and blinks, gazes, talks, turns, nods and tilts its head with hair that sways, and shows expressions, motions and loops a host picks by name. Use whenever the user asks to "make/generate/create an Iki character" from scratch (no existing art). Also says how one part the picture lacks (a mouth, eyes for an expression, cloth behind a ribbon, a hairpin) is drawn on its own and put in (`parts.md`). For one finished picture the user already has, use iki-import-illustration instead.
---

# Iki Character (one picture → layers → rig)

Turn "make me a character" into an animated `.iki`:

```
description → one finished picture → the user sees it → its layers → auto-rig → renders
              └ iki-create-image ┘                      └── iki-import-illustration ──┘
```

The character is drawn whole, as one picture, and then taken apart. Drawn this
way the face, hair and clothes agree with each other because they are one
drawing; parts drawn one by one never quite do, and it shows most in the eyes
and round the face. What the picture cannot show, a mouth that opens or eyes for an
expression, is then drawn alone and put in: `parts.md`.

## Which route

| the user wants                                                                                                     | route                                                                                       |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| a character, and says nothing that needs a row below                                                               | this file                                                                                   |
| a full body, arms that bend at the elbow                                                                           | this file, with "A full body" below                                                         |
| a full body with a hand that waves                                                                                 | this file, with "A full body" below, then `parts.md`                                        |
| a full body without a Gemini key, or one "A full body" below cannot take, once that has been said                  | the **iki-character-loop** skill; for one pass without its rounds, its `whole-set.md` alone |
| a mouth of its own style or one that cannot fold, a skirt or a ribbon that swings, a small thing the picture lacks | this file, then `parts.md`                                                                  |
| a character made part by part brought closer to its reference, round after round                                   | the **iki-character-loop** skill                                                            |
| a picture they already have rigged                                                                                 | the **iki-import-illustration** skill                                                       |
| art already split into layers, or a PSD                                                                            | the editor's "Import layer set", no skill                                                   |
| an existing `.iki` posed or tried out                                                                              | the playground, no skill                                                                    |

`parts.md` is beside this file, like `full-body.md`, `skirt.md`, `extra-animations.md`,
`extra-channels.md`, `rig-options.md` and `rig-plan-ladder.md` (resolve them from the loaded skill
directory). On this route read one of them only for its own subject
(`parts.md`: a part the picture lacks; `rig-options.md`: an option of the rig call;
`extra-animations.md`: an expression, a motion or a loop of the character's own;
`extra-channels.md`: a part that moves by itself, such as animal ears) or where
another skill's file sends you to it.

**A full body** is one tall picture split into layers, by the
**iki-import-illustration** skill's `full-figure.md`: read it before Step 0. The
figure stands, moves its hips and knees and bends its arms, and stays one drawing. A hand
that waves is one more part, drawn after it (two images): offer it, `parts.md`. The way needs a Gemini key, was made on one character, and may end in a
bust: say so when you ask (Step 0). Without a key, or for a character its "When"
cannot take (tied hair, a cape, something held), offer a bust from one picture
first, before anything is drawn. Take the **iki-character-loop** skill for a user who wants the whole figure all the same, and tell them that parts drawn
one by one never look as much like one drawing.

## Step 0 — Ask once

Run the **iki-create-image** skill's two checks first (`gen-images.sh --check`,
`decompose-layers.mjs --check`): they say which rows are open. The skills below
ask before they spend. Ask for all of it here, in one message, and do not ask
again for what was answered:

- **the picture**: two or three images through the image tool
  (**iki-create-image**), billed, a few minutes each;
- **the split**, with `GEMINI_API_KEY` set: two requests to Google's Gemini API
  with the user's own key, about US$0.40 each (measured 2026-12), one for the
  picture's layers and one for the eyes and brows. The picture goes to Google;
- **the split by the user's own hand**, with no key or to spare the charge: they
  paste four prompts with the picture into the Gemini web app, and for the eyes
  and brows six more as one message with a close-up of the face, and download
  what comes back; both pictures go to Google under their own account
  (**iki-import-illustration** Steps 1b and 1c);
- **without a split**: the picture is cut from landmarks, and
  one more image draws the hair behind the bangs, two at most. It can leave small
  flecks where the bangs cross the skin on a turn.

With a key, recommend the split by API: two requests in place of ten downloads
by hand. **Without one, or to a user who would rather not pay Google, recommend
the web app.** To one who wants no picture sent to Google, or neither the charge
nor the handwork, recommend the cut without a split; the image tool makes its
one drawing. **For a full body** the picture's layers come by the API alone, the
eyes and brows by either way; ask in the same message for what
`full-figure.md`'s "Needs" adds, and say what its opening tells you to.

A further request or image past these is asked for again. Work in `iki-char/`, or
a folder of your choice under the project, git-ignored.

## Step 1 — Draw the picture

Follow the **iki-create-image** skill, "The front reference", with the user's
character filled in (for a full body, changed as `full-figure.md`'s "A picture
still to be drawn" says): two or three variants, no `--ref`. The picture IS the
model, so check each at full size against that section's list, and a full body
against `full-figure.md`'s "When" as well. Repair a good one whose crown or side
is cut, as it says, rather than draw another character.

**Show the picks to the user and wait for their choice**, unless they told you to
go on by yourself: a change costs one image now and the whole split later. Copy
the chosen one to `iki-char/picture.png`.

## Step 2 — Split it and rig it

Follow the **iki-import-illustration** skill from its Prerequisites to its last
step, with `iki-char/picture.png` as the picture, and for a full body its
`full-figure.md` beside it. What differs for a picture you drew yourself:

- **Steps 1b and 1c are answered** (Step 0): go the way the user chose, where
  that step's own conditions hold (hair cut as a part of its own over the clothes
  takes no layers). A picture whose lower lid
  is not drawn takes no request for the eyes: draw the picture again with it.
- **A picture that skill's survey would turn away** (hair over an eye, a tilted
  head, a crop too tight) is drawn again here, not reported.
- **The turn**: a new character turns its head as a rotation
  (`rigPlan.turn.angle`, that skill's Step 8), which shows the back hair beside
  the bangs. The layers' prompt asks for that hair lit; without the layers, draw
  and merge `hidden-paint.md`'s SIDES drawing before the first rig. Where neither
  gives lit hair, rig without the field and say so.
- **A mouth, an expression or an eye drawing the user did not ask for** is not
  offered before the first model is shown.

## Step 3 — Show it

Report as **iki-import-illustration**'s last step says, with a render of the
model at rest and at both ends of the turn beside the picture, and where the
`.iki` is. Offer what comes next in a line: drawn expression eyes, a mouth in the
picture's own style, another part it lacks (`parts.md`), a further look at anything
they point at.

## Pitfalls

- **Never derive the picture from art the user has no right to use**, a licensed
  sample model's included.
- **Do not commit the character**: the workdir stays git-ignored, the picture,
  the layers and the `.iki` with it.
- **A redrawn picture starts Step 2 over**: landmarks, layers and requests belong
  to one picture. That is why the user sees it first.
