import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { linesFor, MouthEnvelope } from "../src/voice";

const voiceDir = new URL("../public/voice/", import.meta.url);

/** One frame of a tone at `amplitude`. */
const tone = (amplitude: number) =>
  Float32Array.from({ length: 1024 }, (_, i) => amplitude * Math.sin(i / 5));

describe("the Talk row's lines", () => {
  it("ship every recording they name, and no other", () => {
    const named = ["stella", "hero", "mint", "local"]
      .flatMap(linesFor)
      .map((l) => l.file);
    for (const file of named)
      expect(existsSync(new URL(file, voiceDir)), file).toBe(true);
    expect(readdirSync(voiceDir).sort()).toEqual([...new Set(named)].sort());
  });

  it("give a model without a voice only lines that name nobody", () => {
    for (const line of linesFor("local"))
      expect(line.text).not.toMatch(/Stella|Twin|Mint/);
  });
});

describe("MouthEnvelope", () => {
  const run = (amplitude: number, frames: number, e = new MouthEnvelope()) => {
    let open = 0;
    for (let i = 0; i < frames; i++) open = e.step(tone(amplitude), 1000 / 60);
    return open;
  };

  it("opens on a loud voice and a quiet one alike, and stays shut on silence", () => {
    expect(run(0.5, 20)).toBeGreaterThan(0.9);
    expect(run(0.05, 20)).toBeGreaterThan(0.9);
    expect(run(0, 20)).toBe(0);
  });

  it("closes in the gap after a syllable", () => {
    const e = new MouthEnvelope();
    run(0.5, 20, e);
    expect(run(0, 15, e)).toBeLessThan(0.1);
  });
});
