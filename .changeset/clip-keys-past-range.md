---
"@ikijs/engine": patch
---

A motion or a loop keyed past its parameter's range fades over the whole fade. The fade used to run from or to the raw key, so a loop holding 100 on a parameter that ends at 20 sat at 20 for most of its fade-out and then dropped, and reached 20 early on the way in. The curve is now clamped to the range before it is faded. An expression on the same parameter composes over the clamped value too: an `add` of -5 over that loop shows 15, where it showed 20.
