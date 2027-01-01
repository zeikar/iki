---
"@ikijs/mcp": patch
---

`auto_rig_from_layers` checks a rig with many custom parts faster: the fold reading of each part no longer measures every other part as well. With 23 custom parts the check takes about half the time; its report is the same.
