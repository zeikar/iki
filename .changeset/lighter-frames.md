---
"@ikijs/engine": patch
---

A frame takes less CPU time, the more so the more parts are warped (`renderFrame` in Chromium on an M4: 1.56 ms to 0.54 ms for a character with 23 separately rigged strands, 0.79 ms to 0.50 ms for a bust). A warped vertex looks for its grid cell from the last vertex's instead of from the grid's edge, keyforms whose offsets are all zero are skipped, and a mask or an occluder drawn for several parts is posed and uploaded once a frame. Every draw is the same. An edit made in place to a model already loaded is no longer sure to show: load the edited model.
