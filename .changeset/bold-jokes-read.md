---
"@ikijs/editor": minor
"@ikijs/mcp": minor
---

New auto-rigs use a projected head turn and nod by default. The head turns 34° to either side and nods 22° down and 19.36° up. The raised chin keeps the drawing's taper and moves with the eyes on diagonals. When the face layer ends at the jaw, the mesh follows its painted edge and both sides of the stroke turn together. This reduces kinks on the far cheek, including on heads with no ears on the face layer. A bare cheek keeps its last half pixel where two mesh columns meet. The bangs and forehead turn along the crown together, reducing stretch at the near temple. The illustration cut carries the neck's shaded sides outward behind the face. The upper neck leans with a turn. A nod uncovers its paint without stretching it. Rigid attachments keep their shape around the moving tie when both axes rotate them.

Separate blush marks follow the cheek without stretching across it on a diagonal. Tilted heads keep the painted crown and room for the far cheek at full turns.

This changes the motion generated from an omitted or partial plan. Set `rigPlan.turn.angle` to 0 for the previous parallax and nod, or only `rigPlan.nod.angle` to 0 to retain projection on the turn. Re-measure pinned custom parts after changing angles. Existing `.iki` files keep their baked motion. The model format is unchanged.

Projected nods add keyforms. MCP exports reduce their cost by omitting redundant feature controls and triangles that sample only transparent pixels. Patch targets and custom ties retain their controls. A probe in a removed transparent region can now return `null`. A rig with custom parts and no bakes keeps its full mesh, as bakes are measured on it.
