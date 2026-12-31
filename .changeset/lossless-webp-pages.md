---
"@ikijs/mcp": minor
---

`auto_rig_from_layers` embeds a model's textures as lossless WebP (`data:image/webp`) instead of PNG. The stored image keeps every visible pixel and is a fifth or more smaller. Code that reads a texture's `source` and expects `data:image/png` has to accept WebP too; the engine and `@ikijs/format` already do. Safari on macOS 10.15 cannot decode WebP, so a model rigged with this version shows no textures there.
