---
"@ikijs/engine": patch
---

A character comes back after the browser loses its WebGL context (the GPU ran out of memory, a phone put the page in the background). The player used to stay blank until the host made a new one; now it asks for the context back, uploads the model again and draws it with the parameters as they are. A `load()` that ends while the context is lost resolves, and its model is drawn once the context is back. The host has nothing to do; one that already makes a new player after a loss should `destroy()` the old one, which now comes back too.
