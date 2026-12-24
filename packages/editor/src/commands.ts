import type {
  IkiBinding,
  IkiDeformer,
  IkiDeformerBinding,
  IkiDeformerTransform,
  IkiGridKeyform,
  IkiMatrixDeformer,
  IkiMesh,
  IkiModel,
  IkiPart,
  IkiPhysics,
} from "@ikijs/format";
import {
  IKI_FORMAT_VERSION,
  IkiFormatError,
  parseIkiModel,
} from "@ikijs/format";

import type { EditorDocument } from "./document";
import { upsertGridKeyform } from "./grid-keyform";
import { remapMeshUvsToRect } from "./mesh-uv";
import {
  validateDeformerDelete,
  validateDeformerReparent,
  validatePartAttach,
} from "./reparent";

/**
 * Scan the id-flat namespace (parts first, then deformers) and return which
 * array already holds `id`, or `undefined` if the id is free. Parts and
 * deformers share a single flat id namespace, so both arrays must be checked
 * to produce a source-qualified collision message.
 */
function findIdCollision(
  model: IkiModel,
  id: string,
): "part" | "deformer" | undefined {
  for (const p of model.parts) {
    if (p.id === id) return "part";
  }
  for (const d of model.deformers ?? []) {
    if (d.id === id) return "deformer";
  }
  return undefined;
}

/**
 * One invertible edit. The document is passed IN at apply/invert time — a
 * command is constructed from `(partId, value)` alone, before any document
 * exists — so the same command object can be applied, inverted, and re-applied
 * by the undo/redo stack.
 *
 * Prior-value capture happens exactly ONCE, on the first {@link apply}. `redo`
 * (a second `apply`) reuses that captured value rather than re-reading the
 * current field, so undo always restores the original target.
 */
export interface EditCommand {
  apply(doc: EditorDocument): void;
  invert(doc: EditorDocument): void;
  readonly label: string;
}

/** Channels of {@link IkiTransform} this editor can edit (object-field names,
 *  NOT the binding `IkiTransformChannel` vocabulary). */
export type EditTransformChannel =
  | "x"
  | "y"
  | "rotation"
  | "scaleX"
  | "scaleY"
  | "opacity";

/**
 * Generic single-field command: reads/writes one field of the resolved part via
 * a getter/setter closure, capturing the prior value on the first `apply` and
 * restoring it on `invert`. `T` is the captured value's type; for cloned values
 * (the color tuple) the getter/setter perform the copy.
 */
class FieldCommand<T> implements EditCommand {
  readonly label: string;
  private captured = false;
  private prevValue!: T;

  constructor(
    private readonly partId: string,
    private readonly newValue: T,
    label: string,
    private readonly get: (part: IkiPart) => T,
    private readonly set: (part: IkiPart, value: T) => void,
  ) {
    this.label = label;
  }

  apply(doc: EditorDocument): void {
    const part = doc.findPart(this.partId);
    if (!this.captured) {
      this.prevValue = this.get(part);
      this.captured = true;
    }
    this.set(part, this.newValue);
  }

  invert(doc: EditorDocument): void {
    const part = doc.findPart(this.partId);
    this.set(part, this.prevValue);
  }
}

/** Edit a part's RGBA fill. The 4-tuple is mutable, so the command clones on
 *  construction (caller's array), on capture (part's current color), and on
 *  assign (writing to the part) — it never retains the caller's or model's
 *  array by reference. */
export class SetPartColor extends FieldCommand<
  [number, number, number, number]
> {
  constructor(partId: string, rgba: [number, number, number, number]) {
    super(
      partId,
      [...rgba] as [number, number, number, number],
      "Set color",
      (part) => [...part.color],
      (part, value) => {
        part.color = [...value] as [number, number, number, number];
      },
    );
  }
}

/** Edit a part's width (model-space units). */
export class SetPartWidth extends FieldCommand<number> {
  constructor(partId: string, value: number) {
    super(
      partId,
      value,
      "Set width",
      (part) => part.width,
      (part, v) => {
        part.width = v;
      },
    );
  }
}

/** Edit a part's height (model-space units). */
export class SetPartHeight extends FieldCommand<number> {
  constructor(partId: string, value: number) {
    super(
      partId,
      value,
      "Set height",
      (part) => part.height,
      (part, v) => {
        part.height = v;
      },
    );
  }
}

/** Edit a part's paint order. */
export class SetPartOrder extends FieldCommand<number> {
  constructor(partId: string, value: number) {
    super(
      partId,
      value,
      "Set order",
      (part) => part.order,
      (part, v) => {
        part.order = v;
      },
    );
  }
}

/**
 * Edit one channel of a part's base transform. `x`/`y` are required; the rest
 * are optional and may be absent on the part. For an optional channel the
 * command captures the raw current value INCLUDING `undefined`, and restoring
 * `undefined` DELETES the key so undo returns the part to its original
 * (possibly-omitted) shape. Engine defaults (rotation 0 / scale 1 / opacity 1)
 * are NOT substituted here.
 */
export class SetPartTransform extends FieldCommand<number | undefined> {
  constructor(partId: string, channel: EditTransformChannel, value: number) {
    super(
      partId,
      value,
      "Set transform",
      (part) => part.transform[channel],
      (part, v) => {
        if (v === undefined) {
          delete part.transform[channel];
        } else {
          part.transform[channel] = v;
        }
      },
    );
  }
}

/**
 * Capture the warp deformer's grid as one keyform at the driving parameter
 * `value`, upserting `offsets` into the deformer's single grid warp. The 4-tuple-style
 * mutable `offsets` array is cloned on construction so a later caller mutation
 * cannot corrupt apply/redo (mirrors {@link SetPartColor}).
 *
 * `apply` validates BEFORE mutating: the deformer must have exactly one grid
 * warp (several are refused — which driver to write into is ambiguous), the
 * offsets length must equal `grid.points.length`, and `value` must lie within
 * the driving parameter's declared `[min,max]` (fail fast, before
 * `parseIkiModel` would reject it). Prior keyforms are deep-copied once on the
 * first `apply` (capture-once like {@link FieldCommand}); `invert` restores
 * that deep copy so re-apply after undo never aliases.
 */
export class CaptureGridKeyform implements EditCommand {
  readonly label = "Capture grid keyform";
  private readonly offsets: number[];
  private captured = false;
  private prevKeyforms!: IkiGridKeyform[];

  constructor(
    private readonly deformerId: string,
    private readonly value: number,
    offsets: number[],
  ) {
    this.offsets = [...offsets];
  }

  apply(doc: EditorDocument): void {
    const deformer = doc.findWarpDeformer(this.deformerId);
    const count = deformer.warps?.length ?? 0;
    if (count > 1) {
      throw new Error(
        `deformers."${this.deformerId}".warps: ${count} grid warps — capture targets a deformer with exactly one grid warp (which entry to write into is ambiguous)`,
      );
    }
    const warp = deformer.warps?.[0];
    if (!warp) {
      throw new Error(
        `deformers."${this.deformerId}".warps: no grid warp to capture into`,
      );
    }
    if (this.offsets.length !== deformer.grid.points.length) {
      throw new Error(
        `deformers."${this.deformerId}".warps[0].keyforms.offsets length ${this.offsets.length} must equal grid.points length ${deformer.grid.points.length}`,
      );
    }
    const param = doc
      .getModel()
      .parameters.find((p) => p.id === warp.parameter);
    if (!param) {
      throw new Error(
        `deformers."${this.deformerId}".warps[0].parameter "${warp.parameter}" is not a declared parameter`,
      );
    }
    if (this.value < param.min || this.value > param.max) {
      throw new Error(
        `deformers."${this.deformerId}".warps[0].keyforms.value ${this.value} is outside parameter "${warp.parameter}" range [${param.min},${param.max}]`,
      );
    }

    if (!this.captured) {
      this.prevKeyforms = structuredClone(warp.keyforms);
      this.captured = true;
    }
    warp.keyforms = upsertGridKeyform(warp.keyforms, this.value, [
      ...this.offsets,
    ]);
  }

  invert(doc: EditorDocument): void {
    const warp = doc.findWarpDeformer(this.deformerId).warps?.[0];
    if (!warp) {
      throw new Error(
        `deformers."${this.deformerId}".warps: no grid warp to restore into`,
      );
    }
    warp.keyforms = structuredClone(this.prevKeyforms);
  }
}

/**
 * Generic single-field command targeting a matrix deformer, mirroring
 * {@link FieldCommand} but resolving via `doc.findMatrixDeformer` instead of
 * `doc.findPart`. Capture-once on first `apply`; restore on `invert`.
 */
class DeformerFieldCommand<T> implements EditCommand {
  readonly label: string;
  private captured = false;
  private prevValue!: T;

  constructor(
    private readonly deformerId: string,
    private readonly newValue: T,
    label: string,
    private readonly get: (deformer: IkiMatrixDeformer) => T,
    private readonly set: (deformer: IkiMatrixDeformer, value: T) => void,
  ) {
    this.label = label;
  }

  apply(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    if (!this.captured) {
      this.prevValue = this.get(deformer);
      this.captured = true;
    }
    this.set(deformer, this.newValue);
  }

  invert(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    this.set(deformer, this.prevValue);
  }
}

/** Edit a matrix deformer's pivot x. */
export class SetDeformerPivotX extends DeformerFieldCommand<number> {
  constructor(deformerId: string, value: number) {
    super(
      deformerId,
      value,
      "Set pivot x",
      (d) => d.pivot.x,
      (d, v) => {
        d.pivot.x = v;
      },
    );
  }
}

/** Edit a matrix deformer's pivot y. */
export class SetDeformerPivotY extends DeformerFieldCommand<number> {
  constructor(deformerId: string, value: number) {
    super(
      deformerId,
      value,
      "Set pivot y",
      (d) => d.pivot.y,
      (d, v) => {
        d.pivot.y = v;
      },
    );
  }
}

/**
 * Set a matrix deformer's pivot x and y atomically (one drag = one undo step).
 * {@link SetDeformerPivotX} and {@link SetDeformerPivotY} remain for the
 * Inspector's single-axis number inputs.
 */
export class SetDeformerPivot implements EditCommand {
  readonly label = "Set pivot";
  private captured = false;
  private prevPivot!: { x: number; y: number };
  private readonly pivot: { x: number; y: number };

  constructor(
    private readonly deformerId: string,
    pivot: { x: number; y: number },
  ) {
    // Fresh clone so a caller mutating their arg after construction cannot
    // corrupt apply/redo.
    this.pivot = { x: pivot.x, y: pivot.y };
  }

  apply(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    if (!this.captured) {
      this.prevPivot = { x: deformer.pivot.x, y: deformer.pivot.y };
      this.captured = true;
    }
    deformer.pivot = { x: this.pivot.x, y: this.pivot.y };
  }

  invert(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    // Fresh clone — never alias the captured object so repeated undo/redo
    // cycles cannot corrupt the saved prior value.
    deformer.pivot = { x: this.prevPivot.x, y: this.prevPivot.y };
  }
}

/** Channels of {@link IkiDeformerTransform} this editor can edit. */
export type DeformerTransformChannel =
  | "x"
  | "y"
  | "rotation"
  | "scaleX"
  | "scaleY";

/**
 * Edit one channel of a matrix deformer's base transform. Because
 * {@link IkiDeformerTransform} REQUIRES finite `x` and `y`, this command
 * captures and restores the WHOLE prior `transform` object (present or absent)
 * rather than a single channel, so undo can delete the transform when it did
 * not previously exist, and redo never produces a partial object missing `x`/`y`.
 *
 * When no `transform` is present on the deformer, `apply` creates one from
 * the identity base `{ x: 0, y: 0 }` — the minimal valid shape the validator
 * accepts — then writes the edited channel. For example, editing `rotation`
 * on a transform-less deformer yields `{ x: 0, y: 0, rotation: <value> }`.
 */
export class SetDeformerTransform implements EditCommand {
  readonly label = "Set deformer transform";
  private captured = false;
  private prevTransform!: IkiDeformerTransform | undefined;

  constructor(
    private readonly deformerId: string,
    private readonly channel: DeformerTransformChannel,
    private readonly value: number,
  ) {}

  apply(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    if (!this.captured) {
      // Shallow clone is sufficient — IkiDeformerTransform is a flat number map.
      this.prevTransform =
        deformer.transform === undefined
          ? undefined
          : { ...deformer.transform };
      this.captured = true;
    }
    // Start from the existing transform or the identity base. The identity base
    // is { x: 0, y: 0 } because the validator unconditionally requires finite
    // x and y whenever a transform object is present.
    const next: IkiDeformerTransform = {
      ...(deformer.transform ?? { x: 0, y: 0 }),
    };
    next[this.channel] = this.value;
    deformer.transform = next;
  }

  invert(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    if (this.prevTransform === undefined) {
      delete deformer.transform;
    } else {
      // Assign a fresh clone — never alias the captured object so repeated
      // undo/redo cycles cannot corrupt the saved prior value.
      deformer.transform = { ...this.prevTransform };
    }
  }
}

/**
 * Replace a matrix deformer's `bindings` array wholesale. A single command
 * covers add, edit, and remove (pass the desired final array; pass `[]` to
 * remove all). Mirrors {@link CaptureGridKeyform}'s deep-copy discipline:
 * clone-on-construction, capture-once, fresh deep copy on invert.
 *
 * Each {@link IkiDeformerBinding} is a flat object so a per-element spread
 * `{ ...b }` is a sufficient deep copy.
 */
export class SetDeformerBindings implements EditCommand {
  readonly label = "Set deformer bindings";
  private readonly bindings: IkiDeformerBinding[];
  private captured = false;
  private prevBindings!: IkiDeformerBinding[] | undefined;

  constructor(
    private readonly deformerId: string,
    bindings: IkiDeformerBinding[],
  ) {
    // Clone the caller's array on construction — prevents post-execute mutation
    // of the caller's array from corrupting apply/redo.
    this.bindings = bindings.map((b) => ({ ...b }));
  }

  apply(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);

    // Validate a NARROW synthetic candidate before capture/mutate, exactly as
    // {@link SetPartBindings} does and for the same reason: a full
    // structuredClone(doc.getModel()) would also validate parts and deformers
    // the user is not editing, and those routinely hold in-flight `NaN` from an
    // emptied numeric input — so an unrelated blank field would refuse this
    // edit, and report it against the wrong object. The Inspector offers every
    // parameter in the model, so an undeclared id, a non-finite endpoint, or a
    // non-matrix channel must still be caught here.
    //
    // NOT covered by this shape: a binding that feeds a physics chain's own
    // anchor. That rule needs the whole deformer hierarchy, and reproducing it
    // over a sanitized model would mean hand-maintaining a second model shape
    // beside the validator. It stays an export-time check in `toIkiModel()`.
    // Parts and deformers share one flat id namespace, so the two synthetic
    // objects below must not both be "_".
    const candidateDeformer: Record<string, unknown> = {
      kind: "matrix",
      id: "_d",
      pivot: { x: 0, y: 0 },
    };
    if (this.bindings.length > 0) {
      candidateDeformer.bindings = this.bindings.map((b) => ({ ...b }));
    }
    const candidate = {
      version: IKI_FORMAT_VERSION,
      name: "_",
      canvas: { width: 1, height: 1 },
      parameters: doc.getModel().parameters,
      parts: [
        {
          id: "_",
          color: [0, 0, 0, 1],
          width: 1,
          height: 1,
          transform: { x: 0, y: 0 },
          order: 0,
        },
      ],
      deformers: [candidateDeformer],
    };
    // The synthetic deformer is always at deformers[0]; rewrite that prefix so
    // the surfaced error names the real target.
    try {
      parseIkiModel(candidate);
    } catch (e) {
      if (e instanceof IkiFormatError) {
        throw new IkiFormatError(
          e.message.replace(
            /^deformers\[0\]/,
            `deformers."${this.deformerId}"`,
          ),
        );
      }
      throw e;
    }

    if (!this.captured) {
      // Preserve the original absent-vs-empty distinction.
      this.prevBindings =
        deformer.bindings === undefined
          ? undefined
          : deformer.bindings.map((b) => ({ ...b }));
      this.captured = true;
    }
    if (this.bindings.length > 0) {
      // Assign a fresh deep copy — model must never alias the command's stored array.
      deformer.bindings = this.bindings.map((b) => ({ ...b }));
    } else {
      // Delete the key on empty: keeps the model shape minimal and correctly
      // represents "no bindings" as an absent key rather than an empty array.
      delete deformer.bindings;
    }
  }

  invert(doc: EditorDocument): void {
    const deformer = doc.findMatrixDeformer(this.deformerId);
    if (this.prevBindings === undefined) {
      delete deformer.bindings;
    } else {
      // Assign a fresh deep copy — never alias the captured array so re-apply
      // after undo cannot corrupt the saved prior value.
      deformer.bindings = this.prevBindings.map((b) => ({ ...b }));
    }
  }
}

/**
 * Reparent a deformer (matrix or warp) under a new parent, or promote it to
 * root (`newParentId === undefined`). Calls {@link validateDeformerReparent}
 * FIRST so invalid reparents (cycles, warp-under-warp, a pivot outside the new
 * warp parent's grid, unknown id) throw before any
 * capture or mutation — a throwing apply leaves the model and undo stack
 * untouched.
 *
 * Absent-vs-present distinction: captures both the prior `parent` value AND
 * whether the key was present on the object, so `invert` can delete the key
 * (restore "absent") rather than blindly assigning `undefined`.
 */
export class SetDeformerParent implements EditCommand {
  readonly label = "Set deformer parent";
  private captured = false;
  private prevParent: string | undefined = undefined;
  private prevHadParent = false;

  constructor(
    private readonly deformerId: string,
    private readonly newParentId: string | undefined,
  ) {}

  apply(doc: EditorDocument): void {
    // Validate FIRST — throws before capture/mutate on any violation.
    validateDeformerReparent(
      doc.getModel().deformers ?? [],
      this.deformerId,
      this.newParentId,
    );

    // A new ANCESTOR can still bind a parameter that a physics chain anchored
    // here emits, which the format rejects as feedback. That rule needs the
    // whole hierarchy, and validating a full clone of the document here refuses
    // the edit whenever any unrelated part or deformer holds in-flight `NaN`
    // from an emptied numeric input — reporting it against the wrong object.
    // So the feedback case stays an export-time check in `toIkiModel()`, where
    // it was before, rather than trading a rare corruption for a common block.
    //
    // Known cost of that trade: the host surfaces the export error (the editor
    // app re-exports on a ~200ms debounce), but the message names the CHAIN, not
    // the edit — reparent `headDeformer` and you get
    // `physicsChains[0].segments[1].output.parameter "..." feeds its own anchor
    // deformer chain (feedback)`, which reads as a complaint about a hair lock.
    // If a friendlier error surface ever lands, this is the message to special-case.
    const deformer = doc.findDeformer(this.deformerId);
    if (!this.captured) {
      this.prevHadParent = Object.prototype.hasOwnProperty.call(
        deformer,
        "parent",
      );
      this.prevParent = deformer.parent;
      this.captured = true;
    }
    if (this.newParentId !== undefined) {
      deformer.parent = this.newParentId;
    } else {
      delete deformer.parent;
    }
  }

  invert(doc: EditorDocument): void {
    const deformer = doc.findDeformer(this.deformerId);
    if (this.prevHadParent) {
      deformer.parent = this.prevParent;
    } else {
      delete deformer.parent;
    }
  }
}

/**
 * Add a new part to the model. Validates the candidate model with
 * {@link parseIkiModel} BEFORE mutating, so a structurally invalid part
 * (bad color tuple, missing required fields, id collision with a deformer)
 * throws an `IkiFormatError` and leaves the model untouched.
 *
 * Captures the prior base-UV entry for the part's id on the FIRST apply so
 * invert can restore the exact pre-add state. This guards the id-reuse hazard:
 * DeletePart(X) → AddPart(X′, different mesh) → undo(add) → undo(delete) —
 * without restore, X's constructor-captured base would be gone, causing
 * applyAtlas to fail when X is restored by the undo of the delete.
 */
export class AddPart implements EditCommand {
  readonly label = "Add part";
  private readonly part: IkiPart;
  private captured = false;
  private prevBaseMeshUvs: number[] | undefined = undefined;

  constructor(part: IkiPart) {
    // Clone on construction — prevents caller mutation from corrupting apply/redo.
    this.part = structuredClone(part);
  }

  apply(doc: EditorDocument): void {
    // (a) Cheap id-uniqueness pre-check with a source-qualified message.
    const hit = findIdCollision(doc.getModel(), this.part.id);
    if (hit === "part") {
      throw new Error(
        `parts: id "${this.part.id}" collides with an existing part id`,
      );
    }
    if (hit === "deformer") {
      throw new Error(
        `parts: id "${this.part.id}" collides with an existing deformer id`,
      );
    }

    // (b) Full structural validation on a candidate clone — propagate
    //     IkiFormatError unchanged so the caller gets a path-qualified message.
    const candidate = structuredClone(doc.getModel());
    candidate.parts.push(structuredClone(this.part));
    parseIkiModel(candidate);

    // (c) All checks pass — mutate the real model with a fresh clone so the
    //     model never aliases the command's stored part.
    doc.getModel().parts.push(structuredClone(this.part));

    // Register base mesh UVs so applyAtlas can remap this part. Capture the
    // prior entry on the FIRST apply only — redo must NOT re-capture or it
    // would clobber the saved prior and make invert unable to restore correctly.
    const prev = doc.captureBaseMeshUvs(this.part.id);
    if (!this.captured) {
      this.prevBaseMeshUvs = prev;
      this.captured = true;
    }
  }

  invert(doc: EditorDocument): void {
    const parts = doc.getModel().parts;
    const i = parts.findIndex((p) => p.id === this.part.id);
    if (i !== -1) parts.splice(i, 1);
    // Restore the exact prior base-UV state so a constructor-captured entry for
    // a deleted part with this id survives the undo of the add.
    doc.restoreBaseMeshUvs(this.part.id, this.prevBaseMeshUvs);
  }
}

/**
 * Add a new deformer (matrix or warp) to the model. Validates the candidate
 * model with {@link parseIkiModel} BEFORE mutating — this enforces the warp
 * rest-grid invariant, points length, pivot, parent, and bindings without
 * hand-rolling partial checks. Mirrors {@link AddPart} but also tracks whether
 * `model.deformers` was absent before the first apply, so `invert` can restore
 * the exact key-absence state (mirrors {@link SetDeformerBindings}).
 */
export class AddDeformer implements EditCommand {
  readonly label = "Add deformer";
  private readonly deformer: IkiDeformer;
  private captured = false;
  private prevDeformersAbsent = false;

  constructor(deformer: IkiDeformer) {
    // Clone on construction — prevents caller mutation from corrupting apply/redo.
    this.deformer = structuredClone(deformer);
  }

  apply(doc: EditorDocument): void {
    const model = doc.getModel();

    // (a) Cheap id-uniqueness pre-check with a source-qualified message.
    const hit = findIdCollision(model, this.deformer.id);
    if (hit === "deformer") {
      throw new Error(
        `deformers: id "${this.deformer.id}" collides with an existing deformer id`,
      );
    }
    if (hit === "part") {
      throw new Error(
        `deformers: id "${this.deformer.id}" collides with an existing part id`,
      );
    }

    // (b) Full structural validation on a candidate clone.
    const candidate = structuredClone(model);
    candidate.deformers = [
      ...(candidate.deformers ?? []),
      structuredClone(this.deformer),
    ];
    parseIkiModel(candidate);

    // (c) All checks pass — capture-once, then mutate.
    if (!this.captured) {
      this.prevDeformersAbsent = model.deformers === undefined;
      this.captured = true;
    }
    if (model.deformers === undefined) {
      model.deformers = [];
    }
    model.deformers.push(structuredClone(this.deformer));
  }

  invert(doc: EditorDocument): void {
    const model = doc.getModel();
    const arr = model.deformers;
    if (!arr) return;
    const i = arr.findIndex((d) => d.id === this.deformer.id);
    if (i !== -1) arr.splice(i, 1);
    // Restore the absent-vs-present distinction. If deformers did not exist
    // before apply, delete the key once the array is empty again.
    if (this.prevDeformersAbsent && arr.length === 0) {
      delete model.deformers;
    }
  }
}

/**
 * Delete a part by id, preserving its original array slot so `invert` restores
 * it at the same position. Slot position is cosmetic (the renderer uses the
 * `order` field for paint ordering), but restoring the index keeps undo
 * visually predictable.
 *
 * No `parseIkiModel` pre-check is needed: removing an element from an already-
 * valid model cannot introduce a structural violation — EXCEPT for the part→part
 * references in the contract: `clip.masks` and `occlusion.by`. `apply` refuses to
 * delete a part still used as another part's `clip.masks` or `occlusion.by`
 * entry (guards below), so it can never leave a dangling ref that would fail
 * `toIkiModel()`.
 *
 * Texture-reference safety (package invariant): `apply` refuses to delete a
 * part that still carries `part.texture`. Texture/atlas state is non-undoable
 * per the 5b boundary; clear the texture first via
 * {@link EditorDocument.clearPartTextureRef} (model-committed) or
 * {@link EditorDocument.applyAtlas} with no assignment (imported) — both are
 * non-undoable. By the time a part is deletable it carries no texture, so
 * `invert` can never restore a stale texture index that would render the wrong
 * atlas region after a later atlas repack. No transactional atlas capture is
 * needed in this command.
 */
export class DeletePart implements EditCommand {
  readonly label = "Delete part";
  private captured = false;
  private removed!: IkiPart;
  private index!: number;

  constructor(private readonly partId: string) {}

  apply(doc: EditorDocument): void {
    // Validate FIRST — throws with path-qualified message if unknown.
    const part = doc.findPart(this.partId);

    // Texture guard — enforced at the `@ikijs/editor` boundary so public callers
    // cannot bypass it (the example store adds a friendly pre-check, but this
    // is the real invariant). Throw before any capture or mutation.
    if (part.texture !== undefined) {
      throw new Error(
        `parts."${this.partId}": cannot delete — part has a texture reference; clear its texture first`,
      );
    }

    const parts = doc.getModel().parts;

    // Clip-mask guard — `clip.masks` is a part→part reference in the model
    // contract. Deleting a referenced mask would leave a dangling ref that fails
    // parseIkiModel on toIkiModel(). Refuse rather than corrupt (mirrors the
    // texture guard above). Throw before any capture or mutation.
    const masker = parts.find(
      (p) => p.id !== this.partId && p.clip?.masks.includes(this.partId),
    );
    if (masker) {
      throw new Error(
        `parts."${this.partId}": cannot delete — used as a clip mask by part "${masker.id}"; remove its clip first`,
      );
    }

    // Occluder guard — `occlusion.by` is the other part→part reference; same
    // reason as the clip-mask guard above.
    const occluded = parts.find(
      (p) => p.id !== this.partId && p.occlusion?.by.includes(this.partId),
    );
    if (occluded) {
      throw new Error(
        `parts."${this.partId}": cannot delete — used as an occluder by part "${occluded.id}"; remove its occlusion first`,
      );
    }

    const i = parts.indexOf(part);
    if (!this.captured) {
      this.removed = structuredClone(part);
      this.index = i;
      this.captured = true;
    }
    parts.splice(i, 1);
  }

  invert(doc: EditorDocument): void {
    // Restore at the original slot — exact deep restore including bindings and
    // mesh. No texture key is present (apply enforced that invariant before
    // capture), so the snapshot is always atlas-safe on restore.
    doc.getModel().parts.splice(this.index, 0, structuredClone(this.removed));
  }
}

/**
 * Delete a deformer by id. Calls {@link validateDeformerDelete} FIRST so the
 * delete is refused while anything still references it — a child deformer, an
 * attached part, or a physics chain anchored to it — enforcing the same
 * referential safety as {@link SetDeformerParent} and {@link SetPartDeformer}.
 *
 * `invert` re-inserts the deformer at its original index.
 */
export class DeleteDeformer implements EditCommand {
  readonly label = "Delete deformer";
  private captured = false;
  private removed!: IkiDeformer;
  private index!: number;

  constructor(private readonly deformerId: string) {}

  apply(doc: EditorDocument): void {
    const model = doc.getModel();
    // Validate FIRST — throws before capture/mutate on any referential violation.
    validateDeformerDelete(
      model.deformers ?? [],
      model.parts,
      model.physicsChains ?? [],
      this.deformerId,
    );
    // validateDeformerDelete guarantees the deformer (and thus the array) exists.
    const arr = model.deformers!;
    const i = arr.findIndex((d) => d.id === this.deformerId);
    if (!this.captured) {
      this.removed = structuredClone(arr[i]);
      this.index = i;
      this.captured = true;
    }
    arr.splice(i, 1);
  }

  invert(doc: EditorDocument): void {
    // Re-insert at the original slot. `apply` only captures after
    // validateDeformerDelete passed, so the array it spliced out of is present:
    // fabricating one here would hide a broken undo stack and silently restore
    // just this node instead of surfacing the loss of the rest of the hierarchy.
    doc
      .getModel()
      .deformers!.splice(this.index, 0, structuredClone(this.removed));
  }
}

/**
 * Replace a part's `bindings` array wholesale. A single command covers add,
 * edit, and remove (pass the desired final array; pass `[]` to remove all).
 * Mirrors {@link SetDeformerBindings}'s deep-copy and absent-vs-empty discipline:
 * clone-on-construction, capture-once, fresh deep copy on every assign/invert.
 *
 * Each {@link IkiBinding} is a flat object, so a per-element spread `{ ...b }`
 * is a sufficient deep copy.
 *
 * Validates the WRITTEN bindings against the declared parameters via a narrow
 * synthetic {@link parseIkiModel} candidate (so unrelated in-flight invalid
 * editor state — e.g. a NaN width on another part — cannot false-reject a
 * binding edit). Validation runs BEFORE any mutation; on failure the model and
 * undo stack are left untouched.
 *
 * Empty bindings → omit the `bindings` key on the candidate AND delete
 * `part.bindings` on apply (keeps the model shape minimal; represents "no
 * bindings" as an absent key rather than an empty array).
 */
export class SetPartBindings implements EditCommand {
  readonly label = "Set part bindings";
  private readonly bindings: IkiBinding[];
  private captured = false;
  private prevBindings!: IkiBinding[] | undefined;

  constructor(
    private readonly partId: string,
    bindings: IkiBinding[],
  ) {
    // Clone the caller's array on construction — prevents post-execute mutation
    // of the caller's array from corrupting apply/redo.
    this.bindings = bindings.map((b) => ({ ...b }));
  }

  apply(doc: EditorDocument): void {
    // Build a narrow synthetic candidate carrying only the validation-relevant
    // context. A full structuredClone(doc.getModel()) is deliberately avoided
    // because unrelated parts may carry NaN in-flight values (e.g. from
    // NumberField.valueAsNumber), which would cause false-positive validation
    // failures. The synthetic model is the minimal shape parseIkiModel accepts.
    const candidatePart: Record<string, unknown> = {
      id: "_",
      color: [0, 0, 0, 1],
      width: 1,
      height: 1,
      transform: { x: 0, y: 0 },
      order: 0,
    };
    // Omit the bindings key entirely when empty — "no bindings" is represented
    // as key absence; an empty array is not a valid value in the format contract.
    if (this.bindings.length > 0) {
      candidatePart.bindings = this.bindings.map((b) => ({ ...b }));
    }
    const candidate = {
      version: IKI_FORMAT_VERSION,
      name: "_",
      canvas: { width: 1, height: 1 },
      parameters: doc.getModel().parameters,
      parts: [candidatePart],
    };
    // Validation before any mutation. The synthetic candidate always places the
    // part at parts[0], so the validator emits paths like "parts[0].bindings[i]".
    // Rewrite that prefix to name the real target so the surfaced error is
    // actionable ("parts."part-a".bindings[i]" rather than "parts[0].bindings[i]").
    try {
      parseIkiModel(candidate);
    } catch (e) {
      if (e instanceof IkiFormatError) {
        throw new IkiFormatError(
          e.message.replace(/^parts\[0\]/, `parts."${this.partId}"`),
        );
      }
      throw e;
    }

    // Resolution after validation so an unknown partId throws with a
    // path-qualified message (findPart throws) but only after the bindings
    // themselves are confirmed structurally valid.
    const part = doc.findPart(this.partId);
    if (!this.captured) {
      // Preserve the original absent-vs-empty distinction.
      this.prevBindings =
        part.bindings === undefined
          ? undefined
          : part.bindings.map((b) => ({ ...b }));
      this.captured = true;
    }
    if (this.bindings.length > 0) {
      // Assign a fresh deep copy — model must never alias the command's stored array.
      part.bindings = this.bindings.map((b) => ({ ...b }));
    } else {
      // Delete the key on empty: keeps the model shape minimal and correctly
      // represents "no bindings" as an absent key rather than an empty array.
      delete part.bindings;
    }
  }

  invert(doc: EditorDocument): void {
    const part = doc.findPart(this.partId);
    if (this.prevBindings === undefined) {
      delete part.bindings;
    } else {
      // Assign a fresh deep copy — never alias the captured array so re-apply
      // after undo cannot corrupt the saved prior value.
      part.bindings = this.prevBindings.map((b) => ({ ...b }));
    }
  }
}

/**
 * Attach a part to a deformer, or detach it (`newDeformerId === undefined`).
 * Calls {@link validatePartAttach} FIRST so invalid attachments (warp without
 * mesh, unknown ids) throw before any capture or mutation.
 *
 * Absent-vs-present distinction mirrors {@link SetDeformerParent}: captures
 * both the prior `deformer` value and whether the key was present, so `invert`
 * can delete the key rather than assigning `undefined`.
 */
export class SetPartDeformer implements EditCommand {
  readonly label = "Set part deformer";
  private captured = false;
  private prevDeformer: string | undefined = undefined;
  private prevHadDeformer = false;

  constructor(
    private readonly partId: string,
    private readonly newDeformerId: string | undefined,
  ) {}

  apply(doc: EditorDocument): void {
    // Validate FIRST — throws before capture/mutate on any violation.
    validatePartAttach(
      doc.getModel().deformers ?? [],
      this.partId,
      doc.getModel().parts,
      this.newDeformerId,
    );
    const part = doc.findPart(this.partId);
    if (!this.captured) {
      this.prevHadDeformer = Object.prototype.hasOwnProperty.call(
        part,
        "deformer",
      );
      this.prevDeformer = part.deformer;
      this.captured = true;
    }
    if (this.newDeformerId !== undefined) {
      part.deformer = this.newDeformerId;
    } else {
      delete part.deformer;
    }
  }

  invert(doc: EditorDocument): void {
    const part = doc.findPart(this.partId);
    if (this.prevHadDeformer) {
      part.deformer = this.prevDeformer;
    } else {
      delete part.deformer;
    }
  }
}

/**
 * Return true if the deformer identified by `deformerId` exists in the model
 * and has `kind === "warp"`. Used by SetPartMesh to detect warp-deformer
 * attachment without importing reparent.ts internals.
 */
function isWarpDeformer(model: IkiModel, deformerId: string): boolean {
  const d = (model.deformers ?? []).find((x) => x.id === deformerId);
  return d?.kind === "warp";
}

/** Which key holds a part's two-parameter keyforms, `undefined` with none. */
const grid2DKey = (part: IkiPart): "warp2d" | "warps2d" | undefined =>
  part.warp2d !== undefined
    ? "warp2d"
    : part.warps2d !== undefined
      ? "warps2d"
      : undefined;

/**
 * Add, regenerate, or remove the triangle mesh on a part.
 *
 * - `mesh !== undefined` → add or replace the mesh, registering the
 *   unit-square base UVs in the side-table so {@link EditorDocument.applyAtlas}
 *   can remap them later.
 * - `mesh === undefined` → delete `part.mesh` and remove the side-table entry.
 *
 * Fails fast (BEFORE any mutation) on warp-topology violations:
 *   - REMOVE while `part.warps` is present (even empty) or the part is
 *     attached to a warp deformer — the format rejects any `warps` key once
 *     the mesh is gone.
 *   - ADD/REPLACE while `part.warps` has authored offsets (`length > 0`) —
 *     regenerating the mesh invalidates offset positions silently; the user
 *     must remove the warps first.
 *   - REMOVE or ADD/REPLACE while `part.warp2d` or `part.warps2d` is
 *     present — their keyform offsets are bound to the mesh's vertex count AND
 *     order, so even a same-count replacement would scramble them; the user
 *     must remove them first.
 *
 * The remove guard checks PRESENCE of `part.warps` (not length) while the
 * add/replace guard checks LENGTH > 0. This asymmetry is intentional: the
 * format allows `warps: []` only when a mesh exists, so any present key
 * (even empty) would become invalid after mesh removal; but replacing a mesh
 * under an empty `warps: []` is harmless because there are no authored offsets.
 */
export class SetPartMesh implements EditCommand {
  readonly label = "Set part mesh";
  private readonly mesh: IkiMesh | undefined;
  private captured = false;
  private prevHadMesh = false;
  private prevMesh: IkiMesh | undefined;
  private prevBaseMeshUvs: number[] | undefined;

  constructor(
    private readonly partId: string,
    mesh: IkiMesh | undefined,
  ) {
    // Clone on construction — prevents caller mutation from corrupting apply/redo.
    this.mesh = mesh === undefined ? undefined : structuredClone(mesh);
  }

  apply(doc: EditorDocument): void {
    // (a) Resolve the live part up front — unlike SetPartBindings, which resolves
    //     after parseIkiModel, we need the live part here because the warp-topology
    //     guards at step (c) inspect part.warps / part.deformer before any mutation.
    const part = doc.findPart(this.partId);

    // (b) Structural validation — only needed when adding or replacing a mesh.
    //     Build a NARROW synthetic candidate carrying only the new mesh so that
    //     unrelated in-flight parts with NaN values cannot cause false failures.
    if (this.mesh !== undefined) {
      const candidatePart = {
        id: "_",
        color: [0, 0, 0, 1],
        width: 1,
        height: 1,
        transform: { x: 0, y: 0 },
        order: 0,
        mesh: structuredClone(this.mesh),
      };
      const candidate = {
        version: IKI_FORMAT_VERSION,
        name: "_",
        canvas: { width: 1, height: 1 },
        parameters: doc.getModel().parameters,
        parts: [candidatePart],
      };
      try {
        parseIkiModel(candidate);
      } catch (e) {
        if (e instanceof IkiFormatError) {
          throw new IkiFormatError(
            e.message.replace(/^parts\[0\]/, `parts."${this.partId}"`),
          );
        }
        throw e;
      }
    }

    // (c) Warp-topology fail-fast — BEFORE any mutation, after structural validation.
    //     The two paths key on DIFFERENT predicates; this asymmetry is intentional
    //     (see class JSDoc above).
    const attachedToWarp =
      part.deformer !== undefined &&
      isWarpDeformer(doc.getModel(), part.deformer);

    if (this.mesh === undefined) {
      // REMOVE: guard on warps PRESENCE (even empty) OR warp-deformer attachment.
      // The format rejects ANY present `warps` key once the mesh is gone, so even
      // an empty array would make toIkiModel() throw.
      if (part.warps !== undefined || attachedToWarp) {
        throw new IkiFormatError(
          `parts."${this.partId}": cannot remove mesh — part has warps or is attached to a warp deformer; remove its warps / detach from the warp deformer first`,
        );
      }
      // `warp2d` and `warps2d` require a mesh too (the format rejects them
      // without one).
      const key = grid2DKey(part);
      if (key !== undefined) {
        throw new IkiFormatError(
          `parts."${this.partId}": cannot remove mesh — part has a ${key}, which requires a mesh; remove its ${key} first`,
        );
      }
      // Clip-mask guard — the format requires a clip mask to be a mesh part, so
      // stripping the mesh from a referenced mask would dangle the ref and fail
      // toIkiModel(). Mirrors the DeletePart clip-mask guard.
      const masker = doc
        .getModel()
        .parts.find(
          (p) => p.id !== this.partId && p.clip?.masks.includes(this.partId),
        );
      if (masker) {
        throw new IkiFormatError(
          `parts."${this.partId}": cannot remove mesh — used as a clip mask by part "${masker.id}" (masks require a mesh); remove its clip first`,
        );
      }
      // Occluder guard — an occluder must have a mesh too. Mirrors DeletePart.
      const occluded = doc
        .getModel()
        .parts.find(
          (p) => p.id !== this.partId && p.occlusion?.by.includes(this.partId),
        );
      if (occluded) {
        throw new IkiFormatError(
          `parts."${this.partId}": cannot remove mesh — used as an occluder by part "${occluded.id}" (occluders require a mesh); remove its occlusion first`,
        );
      }
    } else {
      // ADD/REPLACE: guard on authored offsets (length > 0). An empty warps: []
      // has no offsets to invalidate, so replacing the mesh under it is harmless.
      if ((part.warps?.length ?? 0) > 0) {
        throw new IkiFormatError(
          `parts."${this.partId}": cannot regenerate mesh — part has warps whose offsets are bound to the current rest mesh; remove its warps first`,
        );
      }
      // Unlike `warps`, any replacement is refused: the offsets are bound to
      // vertex order, so a same-count mesh would still scramble them.
      const key = grid2DKey(part);
      if (key !== undefined) {
        throw new IkiFormatError(
          `parts."${this.partId}": cannot regenerate mesh — part has a ${key} whose offsets are bound to the current rest mesh's vertices; remove its ${key} first`,
        );
      }
    }

    // (d) Mutate + side-table maintenance.

    // (i) Single first-apply capture block — captures BOTH prevMesh and
    //     prevBaseMeshUvs together, BEFORE any mutation. captureBaseMeshUvs has
    //     a side effect (registers current mesh.uvs); step (iii) overwrites it.
    if (!this.captured) {
      this.prevHadMesh = part.mesh !== undefined;
      this.prevMesh = part.mesh ? structuredClone(part.mesh) : undefined;
      this.prevBaseMeshUvs = doc.captureBaseMeshUvs(this.partId);
      this.captured = true;
    }
    // Redo: do NOT re-capture (would clobber the saved prior). The mutation
    // below is fully reconstructable from this.mesh + this.partId.

    // (ii) Apply the model mutation.
    if (this.mesh !== undefined) {
      // Compute stored UVs: if the part has an active texture, remap the
      // unit-square base UVs into the texture's atlas sub-rectangle.
      const storedUvs =
        part.texture !== undefined
          ? remapMeshUvsToRect(this.mesh.uvs, part.texture.uv)
          : this.mesh.uvs.slice();
      part.mesh = {
        vertices: this.mesh.vertices.slice(),
        uvs: storedUvs,
        indices: this.mesh.indices.slice(),
      };
    } else {
      delete part.mesh;
    }

    // (iii) Re-register the side-table to the correct final state, overwriting
    //       the (i) read's incidental re-registration. Write ONLY via
    //       restoreBaseMeshUvs — never via a new setBaseMeshUvs API.
    if (this.mesh !== undefined) {
      // Register the UNIT-SQUARE base (not the texture-remapped storedUvs) so
      // applyAtlas can always derive correct atlas-space UVs from the base.
      doc.restoreBaseMeshUvs(this.partId, this.mesh.uvs.slice());
    } else {
      doc.restoreBaseMeshUvs(this.partId, undefined);
    }
  }

  invert(doc: EditorDocument): void {
    const part = doc.findPart(this.partId);
    // Restore the mesh, preserving the absent-vs-present distinction.
    // applyAtlas (and texture changes generally) are NON-undoable and do NOT
    // clear the undo stack. So by the time undo() is called, part.texture may
    // have been changed by a later applyAtlas that this command never saw. To
    // avoid restoring stale texture-space UVs, rebuild uvs from the captured
    // unit-square base against the CURRENT texture rect rather than trusting
    // prevMesh.uvs verbatim.
    if (this.prevHadMesh) {
      // A mesh part ALWAYS has a registered unit-square base under the invariant
      // (applyAtlas preflights requireBaseUvs for every mesh part). If the base is
      // absent here the side-table invariant is broken — fail fast rather than
      // silently restoring stale texture-space uvs that would corrupt rendering.
      if (this.prevBaseMeshUvs === undefined) {
        throw new Error(
          `parts."${this.partId}": cannot invert SetPartMesh — no base mesh uvs captured for a mesh part (broken side-table invariant)`,
        );
      }
      const restored = structuredClone(this.prevMesh!);
      // Remap the unit-square base into the current texture rect (if any).
      restored.uvs =
        part.texture !== undefined
          ? remapMeshUvsToRect(this.prevBaseMeshUvs, part.texture.uv)
          : this.prevBaseMeshUvs.slice();
      part.mesh = restored;
    } else {
      delete part.mesh;
    }
    // Restore the side-table to the exact prior state (unit-square base).
    doc.restoreBaseMeshUvs(this.partId, this.prevBaseMeshUvs);
  }
}

/**
 * Validate a candidate `physics` array against the model's declared parameters
 * via a NARROW synthetic model — full `parameters` + the full candidate physics
 * array + one trivial part. Mirrors {@link SetPartBindings}' synthetic-candidate
 * (avoids false-positives from unrelated in-flight NaN part numerics) but carries
 * the FULL physics array so the cross-rig rules (dup id / dup output / feedback)
 * run. On `IkiFormatError`, rewrite the failing `physics[n]` path to name the rig
 * AT THE FAILING INDEX — a cross-rig failure can surface at a different index than
 * the edited rig, so the rewrite follows the message index, not the command target.
 */
function validatePhysicsCandidate(
  doc: EditorDocument,
  candidatePhysics: IkiPhysics[],
): void {
  const candidatePart: Record<string, unknown> = {
    id: "_",
    color: [0, 0, 0, 1],
    width: 1,
    height: 1,
    transform: { x: 0, y: 0 },
    order: 0,
  };
  const candidate = {
    version: IKI_FORMAT_VERSION,
    name: "_",
    canvas: { width: 1, height: 1 },
    parameters: doc.getModel().parameters,
    parts: [candidatePart],
    deformers: doc.getModel().deformers,
    physics: candidatePhysics,
    physicsChains: doc.getModel().physicsChains,
  };
  try {
    parseIkiModel(candidate);
  } catch (e) {
    if (e instanceof IkiFormatError) {
      const m = e.message.match(/^physics\[(\d+)\]/);
      const rigId = m ? candidatePhysics[Number(m[1])]?.id : undefined;
      if (rigId !== undefined) {
        throw new IkiFormatError(
          e.message.replace(/^physics\[\d+\]/, `physics."${rigId}"`),
        );
      }
    }
    throw e;
  }
  // The stand-in part carries no occlusion, so the format's rule that an
  // occlusion cannot be keyed on a physics output never ran above.
  for (const rig of candidatePhysics) {
    const part = doc
      .getModel()
      .parts.find((p) => p.occlusion?.parameter === rig.output.parameter);
    if (part !== undefined) {
      throw new IkiFormatError(
        `physics."${rig.id}".output.parameter "${rig.output.parameter}" keys parts."${part.id}".occlusion; an occlusion amount cannot be keyed on a physics output`,
      );
    }
  }
}

/**
 * Add a physics rig to `model.physics`. Mirrors {@link AddDeformer}: clone on
 * construction, cheap friendly duplicate-id pre-check, full synthetic-candidate
 * validation before mutating, capture the absent-vs-present `physics` state once,
 * and on invert delete the key when the array empties back to its prior absence.
 */
export class AddPhysicsRig implements EditCommand {
  readonly label = "Add physics rig";
  private readonly rig: IkiPhysics;
  private captured = false;
  private prevPhysicsAbsent = false;

  constructor(rig: IkiPhysics) {
    // Deep clone — input/output are nested objects a shallow spread would alias.
    this.rig = structuredClone(rig);
  }

  apply(doc: EditorDocument): void {
    const model = doc.getModel();
    // (a) Friendly duplicate-id pre-check (the format check from validate.ts is
    //     the real guard; this surfaces an actionable message before validate).
    if ((model.physics ?? []).some((r) => r.id === this.rig.id)) {
      throw new Error(
        `physics: id "${this.rig.id}" collides with an existing physics rig id`,
      );
    }
    // (b) Full-physics synthetic validation with the rig appended.
    validatePhysicsCandidate(doc, [
      ...(model.physics ?? []),
      structuredClone(this.rig),
    ]);
    // (c) Capture-once, then mutate with a fresh clone.
    if (!this.captured) {
      this.prevPhysicsAbsent = model.physics === undefined;
      this.captured = true;
    }
    if (model.physics === undefined) {
      model.physics = [];
    }
    model.physics.push(structuredClone(this.rig));
  }

  invert(doc: EditorDocument): void {
    const model = doc.getModel();
    const arr = model.physics;
    if (!arr) return;
    const i = arr.findIndex((r) => r.id === this.rig.id);
    if (i !== -1) arr.splice(i, 1);
    if (this.prevPhysicsAbsent && arr.length === 0) {
      delete model.physics;
    }
  }
}

/**
 * Delete a physics rig by id. Mirrors {@link DeleteDeformer}: resolve/validate
 * first, capture the removed rig + its index once, splice. Removing the LAST rig
 * deletes the `physics` key to keep the exported shape minimal; invert re-inserts
 * at the original index (recreating the array if it was deleted).
 */
export class DeletePhysicsRig implements EditCommand {
  readonly label = "Delete physics rig";
  private captured = false;
  private removed!: IkiPhysics;
  private index!: number;

  constructor(private readonly rigId: string) {}

  apply(doc: EditorDocument): void {
    const rig = doc.findPhysicsRig(this.rigId); // throws if unknown
    const arr = doc.getModel().physics!;
    const i = arr.indexOf(rig);
    if (!this.captured) {
      this.removed = structuredClone(rig);
      this.index = i;
      this.captured = true;
    }
    arr.splice(i, 1);
    // Minimal exported shape: drop the key once the last rig is gone.
    if (arr.length === 0) {
      delete doc.getModel().physics;
    }
  }

  invert(doc: EditorDocument): void {
    const model = doc.getModel();
    (model.physics ??= []).splice(this.index, 0, structuredClone(this.removed));
  }
}

/**
 * Replace a physics rig in place (tuning). Mirrors {@link SetDeformerBindings}
 * but DEEP-clones the nested `input`/`output` (a shallow spread would alias them).
 * Forbids rename (`rig.id` must equal the target `rigId`) — this command tunes a
 * rig, never re-keys it. Validates the whole candidate (the edited rig swapped in
 * at its index) so cross-rig rules still run, then captures the prior rig once.
 */
export class SetPhysicsRig implements EditCommand {
  readonly label = "Set physics rig";
  private readonly rig: IkiPhysics;
  private captured = false;
  private prevRig!: IkiPhysics;

  constructor(
    private readonly rigId: string,
    rig: IkiPhysics,
  ) {
    this.rig = structuredClone(rig);
  }

  apply(doc: EditorDocument): void {
    // No-rename guard — fail before mutating.
    if (this.rig.id !== this.rigId) {
      throw new Error(
        `physics."${this.rigId}": cannot change rig id to "${this.rig.id}" (rename unsupported)`,
      );
    }
    const model = doc.getModel();
    const i = (model.physics ?? []).findIndex((r) => r.id === this.rigId);
    if (i === -1) {
      throw new Error(`physics: no physics rig with id "${this.rigId}"`);
    }
    // Validate a candidate with the edited rig swapped in at its index.
    const candidate = model.physics!.map((r, idx) =>
      idx === i ? structuredClone(this.rig) : r,
    );
    validatePhysicsCandidate(doc, candidate);
    if (!this.captured) {
      this.prevRig = structuredClone(model.physics![i]);
      this.captured = true;
    }
    model.physics![i] = structuredClone(this.rig);
  }

  invert(doc: EditorDocument): void {
    const arr = doc.getModel().physics;
    if (!arr) return;
    const i = arr.findIndex((r) => r.id === this.rigId);
    if (i !== -1) arr[i] = structuredClone(this.prevRig);
  }
}
