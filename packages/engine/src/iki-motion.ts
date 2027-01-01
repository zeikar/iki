import { type IkiModel, StandardParameter } from "@ikijs/format";
import { ClipPlayer } from "./clip-player";
import { ExpressionPlayer } from "./expression-player";
import { MAX_DT_MS } from "./frame-clock";
import { HairChainMotion } from "./hair-chain-motion";
import { eyeSpring, IdleMotion } from "./idle-motion";
import { clamp } from "./math";
import { ParameterStore } from "./parameter-store";
import { PhysicsMotion } from "./physics-motion";

/**
 * Below this in value and in velocity, in parameter units and units per
 * second, a released host gaze axis is back on base and stops writing.
 */
const GAZE_SETTLED = 1e-3;

/**
 * One eye axis of the host gaze. A spring as stiff as the idle eyes'. While
 * the host's target is seen the spring carries the eye's value and chases the
 * target, so the eye stays on it whatever a loop's eye curve under it does.
 * When the target is masked (the loop has no hold on this axis, so the idle's
 * own hold of the same target carries the eye, or the host cleared it) it carries the eye's offset from
 * base and chases 0: the eye comes back to base and, once there, follows it
 * exactly, and the axis goes back to letting the frame's value pass.
 *
 * It remembers the eye value it left in the frame, written or passed. Whenever
 * it changes mode, and on the update on which the loop stage switches loops,
 * it re-reads its spring from that value (as the value itself when chasing, as
 * the offset from the current base when releasing), so the eye never jumps
 * even where a cut moves the base under it. Only on the first update, with
 * nothing remembered, does it seed from base.
 */
class GazeAxis {
  /** From the first update with a seen target until the eye is back on base. */
  private active = false;
  /** The spring carries the value (target seen), else the offset from base. */
  private absolute = false;
  private readonly spring = eyeSpring();
  /** The eye value this axis left in the frame on the last update. */
  private left: number | undefined = undefined;

  constructor(
    private readonly id: string,
    private readonly rest: (id: string) => number,
  ) {}

  apply(
    dtMs: number,
    frame: Map<string, number>,
    target: number | undefined,
    resync: boolean,
  ): void {
    const { id } = this;
    const base = frame.get(id) ?? this.rest(id);
    if (target === undefined && !this.active) {
      this.left = base;
      return;
    }
    const chasing = target !== undefined;
    const from = this.left ?? base;
    if (!this.active) {
      this.active = true;
      this.absolute = true;
      this.spring.value = from;
    } else if (this.absolute !== chasing || resync) {
      this.spring.value = chasing ? from : from - base;
      this.absolute = chasing;
    }

    if (chasing) {
      this.spring.step(target, dtMs);
      this.left = this.spring.value;
      frame.set(id, this.left);
      return;
    }

    this.spring.step(0, dtMs);
    const { value, velocity } = this.spring;
    if (Math.abs(value) < GAZE_SETTLED && Math.abs(velocity) < GAZE_SETTLED) {
      // One last write at base, as a one-shot's end does: an eye nothing else
      // writes rests at its default, not a hair off it.
      this.active = false;
      this.spring.value = this.spring.velocity = 0;
      this.left = base;
      frame.set(id, base);
      return;
    }
    this.left = base + value;
    frame.set(id, this.left);
  }
}

/**
 * The host's gaze target and its two eye axes, applied after the loop stage on
 * every update. The target lives until the host clears it, whatever the loop;
 * which axes see it is an argument of each update, never a change to it, so
 * leaving a loop and coming back neither loses a held target nor chases a
 * cleared one.
 */
class HostGaze {
  target: { x: number; y: number } | undefined = undefined;
  private readonly x: GazeAxis;
  private readonly y: GazeAxis;

  constructor(rest: (id: string) => number) {
    this.x = new GazeAxis(StandardParameter.EyeballX, rest);
    this.y = new GazeAxis(StandardParameter.EyeballY, rest);
  }

  /**
   * `hasAxis(id)` says whether the loop has that eye id (it animates it, or a
   * switch is still easing it); only then is the target seen on that axis.
   * `resync` is true on the update on which the stage switches loops.
   */
  apply(
    dtMs: number,
    frame: Map<string, number>,
    hasAxis: (id: string) => boolean,
    resync: boolean,
  ): void {
    const target = this.target;
    const idX = StandardParameter.EyeballX;
    const idY = StandardParameter.EyeballY;
    this.x.apply(
      dtMs,
      frame,
      target && hasAxis(idX) ? target.x : undefined,
      resync,
    );
    this.y.apply(
      dtMs,
      frame,
      target && hasAxis(idY) ? target.y : undefined,
      resync,
    );
  }
}

/**
 * Bundles the model's motion into the one loop every host otherwise
 * hand-builds: the procedural {@link IdleMotion}, the model's motion clips and
 * expressions, then {@link PhysicsMotion} and {@link HairChainMotion} — stepped
 * in the order physics and chains depend on, with a record of what they write.
 *
 * Usage:
 *   const motion = new IkiMotion(
 *     model,
 *     (id) => player.getParameter(id),
 *     (id, value) => player.setParameter(id, value),
 *   );
 *   motion.playExpression("smile");
 *   motion.playMotion("Nod", 0);
 *   // inside your rAF loop:
 *   motion.update(performance.now());
 *   // then the signals the host owns, e.g. lip-sync:
 *   player.setParameter(StandardParameter.MouthOpen, mouth);
 *
 * The model is the catalog: a host lists what it can play from
 * `model.expressions` (ids), `model.motions` (group names and clip indices)
 * and `model.loops` (group names). There are no getters for them here.
 *
 * Clips and expressions compose over a base, never over the store's current
 * value: an id's base is the value an earlier stage put in this update's
 * frame (for the one-shot: the procedural idle and the active loop; for an
 * expression: those and the one-shot), else its resting value
 * `clamp(default, min, max)`; under a clip, a physics output's base is the
 * value physics gives it. So an `add` on a brow cannot accumulate across
 * frames, and an expression composes with the blink and a clip-driven head.
 * When an expression's stop completes or a one-shot ends, the ids it drove
 * are written once more at base and then dropped; so are the ids only a
 * replaced clip or expression held, once the one replacing it finishes its
 * fade-in. A parameter nothing else writes therefore rests at its default.
 *
 * One loop is always active ({@link setLoop}), `"Idle"` to start with: the
 * model's `loops.Idle` when it declares one, else the procedural idle alone.
 * The procedural idle steps on every update whatever the loop. The active
 * loop takes over only the head and gaze parameters it animates (AngleX/Y/Z,
 * EyeballX/Y): the idle's value for such an id is dropped, and with it, for
 * the head, its breath lift and its follow of the gaze. A head or gaze
 * parameter the loop does not animate stays the idle's, drift, saccades and
 * all; to still one, the loop keys it at a constant. Blink (EyeOpen L/R),
 * Breath and the ambient sway stay procedural under every loop: the format
 * rejects a loop curve on them. The brows' blink dip stays too, as part of
 * the blink; a loop curve on a brow is written over it. The idle of the arms
 * a model declares (ArmL/R, ElbowL/R) stays too, under every loop: a loop or
 * one-shot curve on an arm id is written over the idle's value, an expression
 * composes over it by its blend (add, multiply or overwrite), and each fades
 * from the idle's value and back to it. A switch fades from the pose on
 * screen, so nothing jumps, unless the fade is 0.
 *
 * The host schedules; this class has no timers, rAF, DOM, or Date.now.
 *
 * Stopping is the host's too: stop calling update(). The drivers leave the
 * pose where it was — a host that wants it back writes its own resting values
 * to `drivenParameterIds`.
 */
export class IkiMotion {
  /**
   * Everything {@link update} may write, deduplicated, in this order: every
   * idle id (head and gaze included: every one is written each update, by the
   * idle or by the loop, and the idle's share of them changes with the loop), the curve
   * parameters of every loop and motion group, expression parameters, rig
   * outputs, then chain-segment outputs. May name ids the model lacks (idle
   * writes the standard ids regardless, and the player silently drops writes to
   * unknown ids) — intersect with the model's parameters if you mirror into
   * your own store.
   */
  readonly drivenParameterIds: readonly string[];
  private readonly sink: (id: string, value: number) => void;
  private readonly idle: IdleMotion;
  private readonly clips: ClipPlayer;
  private readonly expressions: ExpressionPlayer;
  private readonly physics: PhysicsMotion;
  private readonly chains: HairChainMotion;
  /** The host gaze's own eye stage, whose axes the active loop may hold. */
  private readonly hostGaze: HostGaze;
  /** Bound once: whether the active loop has an eye id (see HostGaze.apply). */
  private readonly loopHasEye = (id: string): boolean =>
    this.clips.loopOwns(id) || this.clips.loopEasing(id);
  /** Resting value per id; 0 for an undeclared id. */
  private readonly rest: (id: string) => number;
  /** This update's idle, clip and expression writes, in first-write order. */
  private readonly frame = new Map<string, number>();
  /** Bound once: `Map.forEach` hands it each entry without a tuple per id. */
  private readonly flush = (value: number, id: string): void =>
    this.sink(id, value);
  private prevNowMs: number | undefined = undefined;

  constructor(
    model: IkiModel,
    read: (id: string) => number,
    sink: (id: string, value: number) => void,
  ) {
    const rigs = model.physics ?? [];
    const chains = model.physicsChains ?? [];
    // A store nobody writes holds every parameter at rest, resolved the way
    // the player's store resolves it (a non-finite default rests at 0,
    // clamped), and reads 0 for an undeclared id.
    const restPose = new ParameterStore(model.parameters);
    this.sink = sink;
    this.rest = (id) => restPose.get(id);
    this.hostGaze = new HostGaze(this.rest);
    // A clip's keys on a physics output go over what physics writes there. The
    // spring steps on underneath, so it is in motion when the clip lets go.
    const physicsSink = (id: string, value: number): void =>
      sink(id, this.clips.overPhysics(id, value));
    this.physics = new PhysicsMotion(rigs, model.parameters, read, physicsSink);
    this.chains = new HairChainMotion(
      chains,
      model.parameters,
      model.deformers ?? [],
      read,
      physicsSink,
    );
    this.clips = new ClipPlayer(model.motions, model.loops, model.parameters, [
      ...this.physics.drivenParameterIds,
      ...this.chains.drivenParameterIds,
    ]);
    this.expressions = new ExpressionPlayer(
      model.expressions,
      model.parameters,
    );
    this.idle = new IdleMotion(
      (id, value) => {
        // Per id and per update: the active loop, as requested, owns the head
        // and gaze ids it animates.
        if (!this.clips.loopOwns(id)) this.frame.set(id, value);
      },
      { parameters: model.parameters },
    );
    this.drivenParameterIds = [
      ...new Set([
        ...this.idle.drivenParameterIds,
        ...this.clips.parameterIds,
        ...this.expressions.parameterIds,
        ...this.physics.drivenParameterIds,
        ...this.chains.drivenParameterIds,
      ]),
    ];
  }

  /**
   * Make expression `id` active, fading it in over its `fadeIn` from the
   * current pose: it replaces the active one and blends from that one's
   * current output, as {@link playMotion} does, so nothing dips toward base on
   * the way. Returns false, and changes nothing, for an id the model does not
   * declare. Playing the active id again changes nothing and returns true; an
   * expression never stacks on itself.
   */
  playExpression(id: string): boolean {
    return this.expressions.play(id);
  }

  /** Fade the active expression, if any, back to base over its `fadeOut`. */
  stopExpression(): void {
    this.expressions.stop();
  }

  /**
   * Start clip `index` of motion group `group` at once. A running one-shot
   * stops, and the new clip fades in from the old one's last pose. Returns
   * false, and changes nothing, for a group the model does not declare or an
   * index that is not an integer in range. Any motion group plays one-shot;
   * a loop's clips are not played one-shot, and there is no queue.
   */
  playMotion(group: string, index: number): boolean {
    return this.clips.play(group, index);
  }

  /**
   * The one-shot {@link playMotion} started, while it runs: null before any
   * and from the {@link update} that carries it past its duration on. It runs
   * on the clips' clock, which advances at most `MAX_DT_MS` per update, so
   * after a long frame gap it is still reported until it has really played
   * out. A rejected playMotion leaves it as it was. The engine only reports;
   * which clip may interrupt which is the host's call.
   */
  activeMotion(): { group: string; index: number } | null {
    return this.clips.active();
  }

  /**
   * Make loop `group` the active one. `"Idle"` always exists: the model's
   * `loops.Idle`, else the procedural idle alone. Returns false, and changes
   * nothing, for a name the model does not declare in `loops`. The switch is
   * resolved by the next {@link update}, by comparing the request with the
   * loop last applied, so only the last request before an update counts and a
   * request for the loop already on screen changes nothing. It fades from
   * the pose on screen: over the entering loop's first clip `fadeIn` or, back
   * to the procedural idle, the leaving loop's first clip `fadeOut`, absent
   * meaning `DEFAULT_FADE_SECONDS` and `0` a cut. The entering loop starts at
   * its first clip. The head and gaze parameters the entering loop animates
   * go from the pose on screen to its curves; those only the leaving loop
   * animated go back to the idle's. The first update applies the requested
   * loop at full weight.
   */
  setLoop(group: string): boolean {
    return this.clips.setLoop(group);
  }

  /** The requested loop, from the {@link setLoop} call on; `"Idle"` to start. */
  activeLoop(): string {
    return this.clips.activeLoop();
  }

  /**
   * Hold the gaze on (`x`, `y`), in EyeballX/Y units, until
   * {@link clearGazeTarget}, whatever the loop. Each value is clamped to
   * [-1, 1]; a pair with a non-finite value is ignored and changes nothing.
   *
   * The idle always holds it: the head follows on the turn and nod axes the
   * active loop does not animate, and the eyes go there on each eye axis the
   * loop does not animate, as {@link IdleMotion.setGazeTarget} describes.
   * An eye axis the loop does animate (or a switch is still easing) belongs
   * to the loop's curve, so there the target is chased by a spring as stiff
   * as the idle eyes' and wins over the curve while it is set; a one-shot or
   * an expression still composes over it, as over any base.
   */
  setGazeTarget(x: number, y: number): void {
    this.idle.setGazeTarget(x, y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      this.hostGaze.target = { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
    }
  }

  /**
   * Drop the host gaze target; the idle's own gaze resumes. On an eye axis
   * the loop animates, the eye springs back to the loop's curve and is left
   * there; an axis the loop does not animate is carried by the idle's own gaze.
   * Nothing of the target stays in the
   * store. A target cleared is not chased by a loop entered later.
   */
  clearGazeTarget(): void {
    this.idle.clearGazeTarget();
    this.hostGaze.target = undefined;
  }

  /**
   * Advance everything to the same wall-clock timestamp (milliseconds), in
   * this order:
   *
   * 1. Idle writes blink, the declared brows' blink dip, breath, the ambient
   *    sway, head and gaze and the declared arms into this update's frame,
   *    every update; the sink drops the head and gaze ids the active loop
   *    animates.
   * 2. The clip stage writes the active loop's whole curve set (resolving a
   *    pending {@link setLoop} first), then the host gaze's eyes
   *    ({@link setGazeTarget}) on each eye axis the loop has or the host gaze is
   *    still releasing, then the
   *    one-shot over both.
   * 3. The expression stage writes the active expression, fading in from the
   *    pose it replaced, or a stop fading back to base.
   * 4. The frame goes to `sink`, each id exactly once, in the order its first
   *    writer gave it: an expression on EyeOpenL is flushed in idle's slot.
   * 5. Physics, then chains. They read their inputs through `read`, so the
   *    springs lag the head this update put on screen (idle sway or loops),
   *    and a chain resolves its anchor from that same pose (which may include
   *    a physics output). A clip's or loop's curve on a physics output goes
   *    over the value physics gives it, with the clip's or the loop switch's
   *    fades; the spring steps on underneath, so it is in motion when it takes
   *    over again. An expression that writes one is overwritten here.
   *
   * The host writes the signals it owns (lip-sync MouthOpen, brows it drives
   * itself, arms it poses itself) AFTER update(); the last write wins. That is
   * how lip-sync beats an expression that opens the mouth, how a host's brow
   * beats idle's blink dip, and how a host's arm beats idle's sway, every
   * frame: an arm written before update(), or once, is overwritten. A host
   * pointer goes through {@link setGazeTarget} instead, so the head follows it
   * on the axes the active loop leaves to the idle.
   *
   * The clips and expressions advance by `clamp(now − prev, 0, MAX_DT_MS)`,
   * 0 on the first update. A non-finite `nowMs` is a dropped frame: idle and
   * both players write nothing and do not advance (physics and chains re-emit
   * their outputs unchanged), and the next finite frame measures from the
   * last finite one, as IdleMotion does.
   */
  update(nowMs: number): void {
    this.frame.clear();
    this.idle.update(nowMs);
    if (Number.isFinite(nowMs)) {
      const dtS =
        this.prevNowMs === undefined
          ? 0
          : clamp(nowMs - this.prevNowMs, 0, MAX_DT_MS) / 1000;
      this.prevNowMs = nowMs;
      const switched = this.clips.applyLoop(dtS, this.frame, this.rest);
      this.hostGaze.apply(dtS * 1000, this.frame, this.loopHasEye, switched);
      this.clips.applyOneShot(dtS, this.frame, this.rest);
      this.expressions.apply(dtS, this.frame, this.rest);
    }
    this.frame.forEach(this.flush);
    this.physics.update(nowMs);
    this.chains.update(nowMs);
  }
}
