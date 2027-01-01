---
"@ikijs/mcp": patch
---

`cut_layers_from_illustration` takes about a third less time (three pictures on an M4: 6.4 s to 3.9 s, 6.3 s to 4.4 s, and 10.3 s to 7.1 s with layers drawn by an image model) and writes the same files. The masks it makes most are made in plain loops, without a call per pixel.
