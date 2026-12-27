# Rig a picture with any AI agent

For an agent other than Claude Code or Codex (those have
[the plugin](../../plugin), which does more of this for you). Hand this page to
your agent, or follow it yourself: you ask the Gemini app for the picture's
layers, and the agent rigs them with Iki's tool server.

The agent needs to run [MCP](https://modelcontextprotocol.io/) servers and to edit
images, with a script or a tool of its own. The picture is one finished character,
front-facing, both eyes open.

Step 1 is the person's: the agent gives them each prompt with `<PART>` filled in.
Step 3 is the agent's own work.

## 1. Split the picture into layers

Attach the picture in the [Gemini app](https://gemini.google.com) and ask for one
part at a time:

```text
Extract only <PART> of this character as one layer for an animation rig.
Keep the exact canvas size, position and scale of the original picture.
Paint in what the other parts hide. Output a PNG with a real transparent background.
```

Save each one under its [layer name](../../examples/editor#layer-names) in a folder
`layers/`:

- **Required:** `face` (bare, without the eyes and mouth), `eye_L`, `eye_R`,
  `mouth`.
- **To bring it to life:** `hair_front`, `hair_back`, `body`.
- **For eyes that look around and shut cleanly,** split each one in three:
  `iris_L`, `lash_L` (the upper lashes) and `eye_L` as the eye white alone, and the
  same for `_R`.

`_L` is the character's own left.

## 2. Add the tool server

Start the agent in the folder that holds `layers/`: the server writes nowhere else.
It needs Node 22 or later, and Chrome, Edge or Chromium to render its checks.

```json
{ "mcpServers": { "iki": { "command": "npx", "args": ["-y", "@ikijs/mcp"] } } }
```

The agent can add this itself. Then restart it in that folder and give it the same
request again.

## 3. Clean up, swap the mouth, rig

The agent's job (following this yourself? Paste it):

```text
The PNGs in layers/ are one character's parts. Erase the Gemini star at the bottom right of each, stack them and compare with my-character.png, and tell me which parts to ask for again. When they match, swap mouth.png for a mouth that opens: the five mouth_* and lip_* PNGs in https://github.com/zeikar/iki/tree/main/corpus/stella/layers, all scaled by one factor and moved together so their corners land on the drawn mouth's. Then rig the layers, without mouth.png, into character.iki with Iki's auto_rig_from_layers, check it with render_poses and fix what looks wrong.
```

- **The star and the comparison:** Gemini redraws what it extracts and stamps a
  small star on every image.
- **The size:** every layer, the lip set included, has to end up a PNG of the same
  pixel size.
- **The mouth:** a closed one drawn alone only stretches as it talks, and with a
  `mouth_open` beside it both show at once half open. The five PNGs are Stella's,
  MIT like the rest, and open to show teeth and a tongue: `mouth_inner`,
  `mouth_teeth`, `mouth_tongue`, `lip_upper` and `lip_lower`. Download the raw
  files, from `https://raw.githubusercontent.com/zeikar/iki/main/corpus/stella/layers/`.

No agent at hand? The [editor](../../README.md#auto-rig-layers-you-already-have)
rigs the same PNGs in your browser, once the stars are erased.
