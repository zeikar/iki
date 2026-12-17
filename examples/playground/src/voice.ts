/** A recorded line the Talk row plays. */
export interface VoiceLine {
  label: string;
  /** What the recording says. */
  text: string;
  /** Held while the line plays, on a model that declares it. */
  expression: string;
  /** Under public/voice/. */
  file: string;
}

// AI-generated voices, the ones Charivo's playground plays: Stella's from
// Qwen3-TTS, Twin's and Mint's from Gemini TTS.
const STELLA: VoiceLine[] = [
  {
    label: "Hi, I'm Stella",
    text: "Hi, I'm Stella! I was just counting the stars. Want to join me?",
    expression: "smile",
    file: "stella-hello.m4a",
  },
  {
    label: "So funny!",
    text: "Wait, really? That's the funniest thing I've heard all week!",
    expression: "laugh",
    file: "stella-laugh.m4a",
  },
  {
    label: "You're staring",
    text: "Um... you've been staring at me for a while, you know.",
    expression: "nervous",
    file: "stella-shy.m4a",
  },
];
const TWIN: VoiceLine[] = [
  {
    label: "Hi, I'm Twin",
    text: "Hi! I'm Twin. Want to see what I can do?",
    expression: "smile",
    file: "twin-hello.m4a",
  },
  {
    label: "Way funnier",
    text: "Okay, that was way funnier than it should have been.",
    expression: "laugh",
    file: "twin-laugh.m4a",
  },
  {
    label: "My ice cream",
    text: "Oh no... I think I just dropped my ice cream.",
    expression: "sad",
    file: "twin-sad.m4a",
  },
];
const MINT: VoiceLine[] = [
  {
    label: "Hello, I'm Mint",
    text: "Hello there. I'm Mint. Nice to meet you.",
    expression: "smile",
    file: "mint-hello.m4a",
  },
  {
    label: "A little shy",
    text: "Honestly? I'm a little embarrassed that you're watching me.",
    expression: "shy",
    file: "mint-shy.m4a",
  },
  {
    label: "Who's poking me?",
    text: "Hey! Who keeps poking me?",
    expression: "angry",
    file: "mint-angry.m4a",
  },
];
const LINES: Record<string, VoiceLine[]> = {
  stella: STELLA,
  hero: TWIN,
  "twin-picture": TWIN,
  "twin-decomposed": TWIN,
  "twin-features": TWIN,
  mint: MINT,
  "mint-locks": MINT,
};
// A model with no voice of its own, the visitor's included, still gets to
// talk: the lines that name nobody.
const ANYONE = [STELLA[1], TWIN[2], MINT[2]];

/** The lines for a model picker entry. */
export function linesFor(model: string): VoiceLine[] {
  return LINES[model] ?? ANYONE;
}

// The mouth-open curve Charivo uses (its core's lipsync-analyzer), tuned there
// on TTS lines: level against the loudest recent level, which decays, so loud
// and quiet voices both use the range and a gap between syllables closes.
const GATE = 10 ** (-50 / 20);
const PEAK_FLOOR = 10 ** (-40 / 20);
const PEAK_DECAY_DB_PER_SECOND = 6;
const EXPONENT = 1.5;
const ATTACK_MS = 35;
const RELEASE_MS = 80;

/** Turns frames of samples into how far the mouth is open, 0 to 1. */
export class MouthEnvelope {
  private level = 0;
  private peak = PEAK_FLOOR;

  step(samples: Float32Array, deltaMs: number): number {
    let sum = 0;
    for (const s of samples) sum += s * s;
    const rms = Math.sqrt(sum / samples.length);
    this.peak = Math.max(
      rms,
      this.peak * 10 ** ((-PEAK_DECAY_DB_PER_SECOND * deltaMs) / 20000),
      PEAK_FLOOR,
    );
    const target = rms < GATE ? 0 : (rms / this.peak) ** EXPONENT;
    const time = target > this.level ? ATTACK_MS : RELEASE_MS;
    this.level += (target - this.level) * (1 - Math.exp(-deltaMs / time));
    return this.level;
  }
}

/** Plays one line at a time and says how far its sound opens the mouth. */
export class Voice {
  private context?: AudioContext;
  private analyser?: AnalyserNode;
  private samples = new Float32Array(1024);
  private audio?: HTMLAudioElement;
  private source?: MediaElementAudioSourceNode;
  private envelope = new MouthEnvelope();
  private lastMs?: number;

  /** Call from a click: a browser lets a page make sound only from one.
   *  Resolves once the line is heard; `onEnd` runs when it then stops by
   *  itself, at its end or because the system paused it. */
  async play(url: string, onEnd: () => void): Promise<void> {
    this.stop();
    const audio = new Audio(url);
    this.audio = audio;
    this.context ??= new AudioContext();
    if (!this.analyser) {
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = this.samples.length;
      this.analyser.connect(this.context.destination);
    }
    this.source = this.context.createMediaElementSource(audio);
    this.source.connect(this.analyser);
    this.envelope = new MouthEnvelope();
    this.lastMs = undefined;
    // Both asked for now, inside the click. The listeners wait for the play
    // alone: resume() can hang after an interruption on iOS.
    const resumed = this.context.resume();
    await audio.play();
    for (const type of ["ended", "pause", "error"])
      audio.addEventListener(type, () => {
        if (this.audio === audio) onEnd();
      });
    await resumed;
  }

  stop(): void {
    const audio = this.audio;
    this.audio = undefined;
    audio?.pause();
    this.source?.disconnect();
    this.source = undefined;
  }

  /** How far the mouth is open this frame, 0 to 1; undefined when no line is
   *  playing. */
  mouthOpen(nowMs: number): number | undefined {
    if (!this.audio || !this.analyser) return undefined;
    this.analyser.getFloatTimeDomainData(this.samples);
    // A hidden tab stops the frames, not the sound: a long gap is no animation
    // time, and counting it would snap the mouth open.
    const delta = Math.min(50, nowMs - (this.lastMs ?? nowMs - 16));
    this.lastMs = nowMs;
    return this.envelope.step(this.samples, delta);
  }
}
