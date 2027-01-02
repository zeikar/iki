import {
  DEFAULT_FADE_SECONDS,
  DEFAULT_LOOP,
  type IkiMotionClip,
  type IkiMotionCurve,
  type IkiParameter,
  StandardParameter,
} from "@ikijs/format";
import { clamp, lerp, smoothstep } from "./math";

// --- Small pure helpers ------------------------------------------------------

/**
 * The slope at each key of a `"smooth"` curve, by Steffen's monotone cubic
 * (M. Steffen, "A simple method for monotonic interpolation in one
 * dimension", 1990): each inner key's slope is capped by the slopes of the two
 * lines either side, so no segment overshoots its keys, and it is zero where
 * those lines change direction or one is flat. Chosen over Fritsch–Carlson
 * because it is one closed form per key, with no second pass to rescale. The
 * first and last key get slope zero (not Steffen's own end rule) so the curve
 * meets the holds before and after it without a kink. Exported for the tests;
 * not part of the package entry.
 */
export function curveSlopes(keys: IkiMotionCurve["keys"]): number[] {
  const slopes = keys.map(() => 0);
  for (let i = 1; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i - 1];
    const [t1, v1] = keys[i];
    const [t2, v2] = keys[i + 1];
    const h0 = t1 - t0;
    const h1 = t2 - t1;
    const s0 = (v1 - v0) / h0;
    const s1 = (v2 - v1) / h1;
    // The slope at key i of the parabola through the three keys.
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    slopes[i] =
      (Math.sign(s0) + Math.sign(s1)) *
      Math.min(Math.abs(s0), Math.abs(s1), Math.abs(p) / 2);
  }
  return slopes;
}

/**
 * A curve's value at `t` seconds, holding the first key's value before it and
 * the last key's value after it. Between two keys it is a straight line, or,
 * given the keys' `slopes` ({@link curveSlopes}), the cubic Hermite through
 * them. Exported for the tests; not part of the package entry.
 */
export function sampleCurve(
  keys: IkiMotionCurve["keys"],
  t: number,
  slopes?: readonly number[],
): number {
  const first = keys[0];
  if (t <= first[0]) return first[1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  // first[0] < t < last[0], so the scan stops on a key after `t`; `<=` puts a
  // `t` exactly on a key at the start of its segment, where both forms are
  // exact.
  let i = 1;
  while (keys[i][0] <= t) i++;
  const [t0, v0] = keys[i - 1];
  const [t1, v1] = keys[i];
  const h = t1 - t0;
  const u = (t - t0) / h;
  if (!slopes) return lerp(v0, v1, u);
  // The Hermite basis regrouped: the eased move between the two values, plus
  // each key's slope term, which vanishes at both ends of the segment.
  return (
    lerp(v0, v1, smoothstep(u)) +
    h * u * (1 - u) * (slopes[i - 1] * (1 - u) - slopes[i] * u)
  );
}

/**
 * The clip's fade-in and fade-out weights at `t` seconds into it, each easing
 * along {@link smoothstep} and clamped to `[0, 1]`. A zero fade gives 1 — no
 * fade on that side. An absent one lasts `DEFAULT_FADE_SECONDS`, capped at
 * half the clip's duration: two absent fades never overlap, so a short clip
 * still reaches full weight, and, like a declared fade, each fits inside the
 * clip: the fade-out never starts before t = 0, so a replacing clip's first
 * frame (wOut = 1) is still the old pose. Exported for the tests; not part of
 * the package entry.
 */
export function fadeWeights(
  clip: IkiMotionClip,
  t: number,
): { wIn: number; wOut: number } {
  const fallback = Math.min(DEFAULT_FADE_SECONDS, clip.duration / 2);
  const fadeIn = clip.fadeIn ?? fallback;
  const fadeOut = clip.fadeOut ?? fallback;
  return {
    wIn: fadeIn > 0 ? smoothstep(t / fadeIn) : 1,
    wOut: fadeOut > 0 ? smoothstep((clip.duration - t) / fadeOut) : 1,
  };
}

// --- Clip player -------------------------------------------------------------

/**
 * IdleMotion's head and gaze: the parameters a loop takes over from the
 * procedural idle when it animates them.
 */
const HEAD_AND_GAZE: ReadonlySet<string> = new Set([
  StandardParameter.AngleX,
  StandardParameter.AngleY,
  StandardParameter.AngleZ,
  StandardParameter.EyeballX,
  StandardParameter.EyeballY,
]);

const NO_IDS: ReadonlySet<string> = new Set();

/** A fade's value: `from` toward `to` by `w`, exactly `to` once it landed. */
function blend(landed: boolean, w: number, from: number, to: number): number {
  return landed ? to : lerp(from, to, w);
}

/** A loop switch in progress, on its own clock (not the clip's). */
interface LoopFade {
  /** The pose the switch fades from; see {@link ClipPlayer.applyLoop}. */
  frozen: Map<string, number>;
  /** Seconds since the switch. */
  t: number;
  duration: number;
}

/** The one-shot slot: one playing clip, no queue. */
interface Slot {
  group: string;
  index: number;
  clip: IkiMotionClip;
  /** Seconds since the clip started. */
  t: number;
  /** The pose the clip fades in from: the replaced clip's last output. */
  from: Map<string, number>;
  /**
   * What the slot wrote on its last apply, clamped to each parameter's range;
   * `from` until the first apply, since that is still what is on screen.
   */
  last: Map<string, number>;
}

/**
 * Plays a model's motion clips into a per-update frame map. Internal to
 * {@link IkiMotion}, which owns the frame: the base rule below only holds
 * inside that frame, so this is not exported from the package entry.
 *
 * Two layers, written in this order on every {@link apply}:
 * - the active loop ({@link setLoop}; {@link DEFAULT_LOOP} to start with, the
 *   model's own clips when it declares them, else nothing): its clips
 *   back-to-back at full weight, wrapping from the last to the first. A switch
 *   to another loop fades from the pose the stage last put on screen;
 * - the one-shot slot over it, started by {@link play}. A clip blends between
 *   the frame's base value and its own curves with its fade-in and fade-out;
 *   a new `play` replaces the running clip and fades in from its last output.
 *
 * A curve on a physics output composes the same way over a base the frame does
 * not have yet: what the spring or chain gives it this update. It waits for
 * {@link overPhysics}.
 *
 * IkiMotion steps it once per update; this class has no timers, rAF, DOM, or
 * Date.now.
 */
export class ClipPlayer {
  /**
   * Every curve parameter across all loops, then all motion groups,
   * deduplicated, insertion-ordered.
   */
  readonly parameterIds: readonly string[];
  private readonly motions: Record<string, IkiMotionClip[]>;
  private readonly loops: Record<string, IkiMotionClip[]>;
  private readonly params: Map<string, IkiParameter>;
  private readonly physicsIds: ReadonlySet<string>;
  /**
   * Per physics output the stages write this update, its value as a function
   * of its base, the value physics gives it. Kept until the next
   * {@link applyLoop}, so a dropped frame, on which physics re-emits and the
   * stages do not run, gives the same value again.
   */
  private readonly pending = new Map<string, (physics: number) => number>();
  /** Key slopes of every `"smooth"` curve; a linear curve has no entry. */
  private readonly slopes: Map<IkiMotionCurve, readonly number[]>;

  /** The curve parameters of each declared loop, from its first clip. */
  private readonly loopIds: Map<string, ReadonlySet<string>>;
  /** The loop the host asked for; the stage catches up on its next apply. */
  private requested = DEFAULT_LOOP;
  /** The loop the stage last applied; undefined until the first apply. */
  private applied: string | undefined = undefined;
  /** The applied loop's curve parameters. */
  private appliedIds: ReadonlySet<string> = NO_IDS;
  private loopClips: readonly IkiMotionClip[] = [];
  private loopLength = 0;
  private loopIndex = 0;
  /** Seconds into the current loop clip. */
  private loopTime = 0;
  /**
   * What the stage last wrote for each id it still holds (no one-shot or
   * expression: those come after the stage). An id leaves it when its
   * hand-back lands.
   */
  private readonly held = new Map<string, number>();
  /**
   * The frame's value for each head and gaze id right after the stage on the
   * last apply: the procedural idle's or a landed hand-back's; an id the frame
   * did not hold has no entry and is read as rest.
   */
  private readonly headAfterStage = new Map<string, number>();
  private fade: LoopFade | undefined = undefined;

  private slot: Slot | undefined = undefined;

  constructor(
    motions: Record<string, IkiMotionClip[]> | undefined,
    loops: Record<string, IkiMotionClip[]> | undefined,
    parameters: IkiParameter[],
    physicsIds: Iterable<string> = [],
  ) {
    this.motions = motions ?? {};
    this.loops = loops ?? {};
    this.params = new Map(parameters.map((p) => [p.id, p]));
    this.physicsIds = new Set(physicsIds);
    // Own-property checks throughout: a group named after an Object.prototype
    // member ("toString") is not declared.
    this.loopIds = new Map(
      Object.entries(this.loops).map(([group, clips]) => [
        group,
        new Set(clips[0].curves.map((curve) => curve.parameter)),
      ]),
    );
    const curves = [
      ...Object.values(this.loops),
      ...Object.values(this.motions),
    ].flatMap((clips) => clips.flatMap((c) => c.curves));
    this.parameterIds = [...new Set(curves.map((curve) => curve.parameter))];
    // Worked out once here, so a frame only evaluates the cubic.
    this.slopes = new Map(
      curves
        .filter((curve) => curve.interpolation !== "linear")
        .map((curve) => [curve, curveSlopes(curve.keys)]),
    );
  }

  /**
   * Start clip `index` of `group` at once, replacing any running one-shot.
   * Returns false, and changes nothing, for a group the model does not declare
   * or an index that is not an integer in range; a loop's clips are not played
   * one-shot.
   */
  play(group: string, index: number): boolean {
    if (!Object.hasOwn(this.motions, group)) return false;
    const clips = this.motions[group];
    if (!Number.isInteger(index) || index < 0 || index >= clips.length) {
      return false;
    }
    // The new clip fades in from what the old one last put on screen. Until
    // the new one's first apply the screen still shows `from`, so that is its
    // last output too: a second play before the next apply inherits the same
    // pose instead of dropping the ids the first one never got to write.
    const from = this.slot?.last ?? new Map<string, number>();
    this.slot = { group, index, clip: clips[index], t: 0, from, last: from };
    return true;
  }

  /**
   * The one-shot in the slot, or null once it has ended. It ends in the
   * {@link applyOneShot} that carries it past its duration, so it is still
   * reported after a frame gap longer than the clip: the clip advances by the
   * dt it is given, which the caller clamps.
   */
  active(): { group: string; index: number } | null {
    return this.slot
      ? { group: this.slot.group, index: this.slot.index }
      : null;
  }

  /**
   * Request loop `group`. Returns false, and changes nothing, for a name the
   * model does not declare; {@link DEFAULT_LOOP} is always accepted, the
   * procedural idle when the model has no such loop. This only records the
   * request: the switch happens in the next {@link applyLoop}, by comparing it
   * with the loop that last applied, so a request replaced before then has no
   * effect at all.
   */
  setLoop(group: string): boolean {
    if (group !== DEFAULT_LOOP && !Object.hasOwn(this.loops, group)) {
      return false;
    }
    this.requested = group;
    return true;
  }

  /** The requested loop, from the {@link setLoop} call on. */
  activeLoop(): string {
    return this.requested;
  }

  /**
   * Whether the active loop animates `id` and `id` is a head or gaze
   * parameter, so the procedural idle's value for it is dropped. Answers for
   * the requested loop, ahead of the apply that resolves the switch.
   */
  loopOwns(id: string): boolean {
    return HEAD_AND_GAZE.has(id) && this.idsOf(this.requested).has(id);
  }

  /**
   * Whether a loop switch still being faded moves `id`: from the apply that
   * froze it until the apply on which the fade lands. An id the switch does
   * not touch is never reported.
   */
  loopEasing(id: string): boolean {
    return this.fade?.frozen.has(id) ?? false;
  }

  /**
   * What goes on screen for physics output `id`, which physics puts at
   * `value`: that value under the stages' curves on it, or as it is when they
   * have none. For the caller to run each physics write through, after both
   * stages have applied. The curves go over the value clamped as the store
   * shows it, so a fade from a spring past its range starts at once.
   */
  overPhysics(id: string, value: number): number {
    const over = this.pending.get(id);
    return over ? over(this.displayed(id, value)) : value;
  }

  /**
   * Advance `dtS` seconds and write into `frame`: the active loop layer, then
   * the one-shot slot over it.
   *
   * `frame` holds what earlier stages wrote this update. An id's base is its
   * frame value, else `rest(id)` — the parameter's resting value,
   * `clamp(default, min, max)`. The base is never the store's current value,
   * so a clip cannot accumulate across frames. A physics output is not written
   * into `frame`; see {@link overPhysics}.
   */
  apply(
    dtS: number,
    frame: Map<string, number>,
    rest: (id: string) => number,
  ): void {
    this.applyLoop(dtS, frame, rest);
    this.applyOneShot(dtS, frame, rest);
  }

  /**
   * {@link apply}'s first layer alone, for a caller that writes a stage of
   * its own between the loop and the one-shot.
   *
   * It writes the applied loop's whole curve set each time, and resolves a
   * pending {@link setLoop} first. A switch fades, on its own clock, from the
   * pose on screen to the entering loop (clip 0, t = 0):
   * - the frozen pose is this stage's own last writes (`held`), so a one-shot
   *   or expression running at the switch is not in it, plus, for each head or
   *   gaze id the entering loop animates and the stage does not hold, the
   *   frame's value for it after the last apply (`headAfterStage`), unless
   *   physics writes it: that one fades in from physics, as an id not frozen;
   * - a frozen id in the entering curve set moves to its sample; one outside
   *   it is handed back and moves to the frame's base, which for a head or
   *   gaze id is the procedural idle's live value. It gets one last write at
   *   base when the fade lands, and the stage lets go of it;
   * - an id of the curve set that was not frozen fades in from the base.
   * The fade lasts the entering loop's first clip `fadeIn` or, entering the
   * procedural idle, the leaving loop's first clip `fadeOut`; absent is
   * `DEFAULT_FADE_SECONDS`, not capped by the clip, and 0 cuts.
   *
   * Returns whether this apply resolved a switch (not the first apply, which
   * only enters the requested loop).
   */
  applyLoop(
    dtS: number,
    frame: Map<string, number>,
    rest: (id: string) => number,
  ): boolean {
    this.pending.clear();
    let switched = false;
    if (this.applied === undefined) {
      this.enter(this.requested);
    } else if (this.requested !== this.applied) {
      this.startSwitch(this.applied, this.requested, rest);
      switched = true;
    }
    this.advanceLoop(dtS);

    const fade = this.fade;
    if (fade) fade.t += dtS;
    const landed = !fade || fade.t >= fade.duration;
    const w = fade && !landed ? smoothstep(fade.t / fade.duration) : 1;

    if (fade) {
      for (const [id, from] of fade.frozen) {
        if (this.appliedIds.has(id)) continue;
        this.write(id, frame, rest, (base) => {
          const value = blend(landed, w, from, base);
          if (landed) this.held.delete(id);
          else this.held.set(id, value);
          return value;
        });
      }
    }
    if (this.loopClips.length > 0) {
      for (const curve of this.loopClips[this.loopIndex].curves) {
        const id = curve.parameter;
        const sample = this.sample(curve, this.loopTime);
        const from = fade?.frozen.get(id);
        this.write(id, frame, rest, (base) => {
          const value = blend(landed, w, from ?? base, sample);
          this.held.set(id, value);
          return value;
        });
      }
    }
    if (landed) this.fade = undefined;
    for (const id of HEAD_AND_GAZE) {
      const value = frame.get(id);
      if (value === undefined) this.headAfterStage.delete(id);
      else this.headAfterStage.set(id, value);
    }
    return switched;
  }

  /** {@link apply}'s second layer alone; see {@link applyLoop}. */
  applyOneShot(
    dtS: number,
    frame: Map<string, number>,
    rest: (id: string) => number,
  ): void {
    if (this.slot) this.applySlot(this.slot, dtS, frame, rest);
  }

  /**
   * Put `over(base)` on `id`, the base being what an earlier stage left there
   * this update, else rest. For a physics output that is physics' value with
   * any earlier stage over it, so it waits in {@link pending}.
   */
  private write(
    id: string,
    frame: Map<string, number>,
    rest: (id: string) => number,
    over: (base: number) => number,
  ): void {
    if (!this.physicsIds.has(id)) {
      frame.set(id, over(frame.get(id) ?? rest(id)));
      return;
    }
    const under = this.pending.get(id);
    this.pending.set(id, under ? (value) => over(under(value)) : over);
  }

  /** The curve parameters of loop `group`; none for the procedural idle. */
  private idsOf(group: string): ReadonlySet<string> {
    return this.loopIds.get(group) ?? NO_IDS;
  }

  private clipsOf(group: string): readonly IkiMotionClip[] {
    return Object.hasOwn(this.loops, group) ? this.loops[group] : [];
  }

  /** Start `group` at clip 0, t = 0. */
  private enter(group: string): void {
    this.applied = group;
    this.appliedIds = this.idsOf(group);
    this.loopClips = this.clipsOf(group);
    this.loopLength = this.loopClips.reduce((sum, c) => sum + c.duration, 0);
    this.loopIndex = 0;
    this.loopTime = 0;
  }

  private startSwitch(
    leaving: string,
    entering: string,
    rest: (id: string) => number,
  ): void {
    const frozen = new Map(this.held);
    for (const id of this.idsOf(entering)) {
      if (
        HEAD_AND_GAZE.has(id) &&
        !frozen.has(id) &&
        !this.physicsIds.has(id)
      ) {
        frozen.set(id, this.headAfterStage.get(id) ?? rest(id));
      }
    }
    const enteringClips = this.clipsOf(entering);
    const duration =
      enteringClips.length > 0
        ? (enteringClips[0].fadeIn ?? DEFAULT_FADE_SECONDS)
        : (this.clipsOf(leaving)[0].fadeOut ?? DEFAULT_FADE_SECONDS);
    this.fade = { frozen, t: 0, duration };
    this.enter(entering);
  }

  /**
   * The loop's clips play as one continuous loop, so their fades are ignored:
   * fading each clip at its seams would dip the pose toward rest on every
   * clip boundary.
   */
  private advanceLoop(dtS: number): void {
    const clips = this.loopClips;
    if (clips.length === 0) return;
    let clip = clips[this.loopIndex];
    this.loopTime += dtS;
    if (this.loopTime >= clip.duration) {
      // A frame can cross many clips shorter than a frame. Whole passes of the
      // group land back at this same clip, so dropping them first leaves at
      // most one pass to walk, whatever dt is. The cap on the walk guards
      // float rounding: summing the durations one by one need not match the
      // precomputed total exactly.
      this.loopTime %= this.loopLength;
      for (
        let step = 0;
        step < clips.length && this.loopTime >= clip.duration;
        step++
      ) {
        this.loopTime -= clip.duration;
        this.loopIndex = (this.loopIndex + 1) % clips.length;
        clip = clips[this.loopIndex];
      }
    }
  }

  private applySlot(
    slot: Slot,
    dtS: number,
    frame: Map<string, number>,
    rest: (id: string) => number,
  ): void {
    const { clip, from } = slot;
    slot.t += dtS;

    if (slot.t >= clip.duration) {
      // One last write at base for every id the slot drove, then the slot is
      // gone: a parameter nothing else writes settles at its default instead
      // of holding the clip's final value.
      const ids = new Set(clip.curves.map((curve) => curve.parameter));
      for (const id of from.keys()) ids.add(id);
      for (const id of ids) this.write(id, frame, rest, (base) => base);
      this.slot = undefined;
      return;
    }

    // Fade-in moves from the old pose to the new sample; fade-out pulls the
    // result to base. With an empty `from` this is lerp(base, s, wIn * wOut).
    const { wIn, wOut } = fadeWeights(clip, slot.t);
    const last = new Map<string, number>();
    const write = (id: string, sample: number | undefined): void => {
      this.write(id, frame, rest, (base) => {
        const old = from.get(id) ?? base;
        const value = lerp(base, lerp(old, sample ?? base, wIn), wOut);
        last.set(id, this.displayed(id, value));
        return value;
      });
    };
    for (const curve of clip.curves) {
      write(curve.parameter, this.sample(curve, slot.t));
    }
    for (const id of from.keys()) {
      if (!clip.curves.some((curve) => curve.parameter === id)) {
        write(id, undefined);
      }
    }
    slot.last = last;

    // From here on every value equals the no-`from` value, to rounding, and an
    // id only `from` held was just written at base, to rounding: drop them so
    // they are not written again.
    if (wIn >= 1) from.clear();
  }

  /**
   * The curve at `t`, smooth unless it is marked `"linear"`, clamped to the
   * parameter's range: the format lets a key lie past it.
   */
  private sample(curve: IkiMotionCurve, t: number): number {
    return this.displayed(
      curve.parameter,
      sampleCurve(curve.keys, t, this.slopes.get(curve)),
    );
  }

  /**
   * A value for an id, a curve's sample, the clip stage's output or physics',
   * clamped to the parameter's range as the store clamps every write. A
   * fade between raw values would sit still on screen while it was past the
   * range.
   */
  private displayed(id: string, value: number): number {
    const param = this.params.get(id);
    return param ? clamp(value, param.min, param.max) : value;
  }
}
