import {
  type IkiGrid2DWarp,
  type IkiModel,
  type IkiOcclusion,
  type IkiParameter,
  type IkiPart,
  type IkiWarp,
  type IkiWarpDeformer,
  partWarps2d,
} from "@ikijs/format";
import { ParameterStore } from "./parameter-store";
import {
  type Affine,
  multiply,
  rotate,
  scale,
  toMat3,
  translate,
} from "./affine";
import { evaluateTransform, resolveDeformers } from "./deform";
import { poseBox } from "./land";
import { occlusionAmount } from "./occlusion";
import { drawnView, targetSize, topmostDrawn } from "./readback";
import { checkedView, projectPixel, projectView, type IkiView } from "./view";
import { applyPartKeyforms, dropZeroOffsets, dropZeroOffsets2d } from "./warp";
import { applyWarpToChild, type ResolvedWarpGrid } from "./warp-grid";

/**
 * Alpha threshold used only during the stencil mask-write pass: a mask fragment
 * marks the stencil only where its coverage alpha is at least this. Keeps the
 * clip region to the mask's opaque body, not its anti-aliased fringe.
 */
const MASK_ALPHA_CUTOFF = 0.5;

/**
 * Outcome of {@link IkiPlayer.load}: the indices into `model.textures` that
 * failed to decode or upload (empty = every declared texture loaded or, with the
 * WebGL context lost meanwhile, decoded). The model is still swapped in and
 * rendered; parts using a failed texture are skipped.
 * A host can inspect this to detect and report a partial load.
 */
export interface IkiLoadResult {
  failedTextures: number[];
  /**
   * True when a newer `load()` (or `cancelLoad()`, `destroy()`) superseded
   * this call before it adopted anything — the model was NOT loaded and
   * `failedTextures` is empty because nothing was attempted, not because
   * everything succeeded. Without this flag a caller awaiting the losing
   * promise cannot tell the two apart.
   */
  superseded: boolean;
}

/**
 * Engine-internal runtime representation of an uploaded mesh.
 *
 * `rest` is a copy of the authored vertices (Float32Array for direct GL upload);
 * `scratch` is a same-length preallocated buffer that the per-frame warp
 * pipeline writes morphed positions into before uploading.
 *
 * Index winding convention for an implicit-quad fixture: [0,1,2, 2,1,3]
 * (counter-clockwise from bottom-left). CULL_FACE is disabled, so winding
 * direction is not enforced, but mesh generators must match this.
 */
interface PartMesh {
  position: WebGLBuffer;
  uv: WebGLBuffer;
  index: WebGLBuffer;
  indexCount: number;
  rest: Float32Array;
  /**
   * Preallocated warp output buffer; only present when the part has `warps`
   * or two-parameter ones, or hangs off a warp deformer.
   */
  scratch?: Float32Array;
  warps?: IkiWarp[];
  /** The part's two-parameter warps (`partWarps2d`), summed with `warps`. */
  warps2d: readonly IkiGrid2DWarp[];
  /** The warp deformer this mesh hangs off, if any (its part.deformer is kind:"warp"). */
  warpDeformer?: IkiWarpDeformer;
  /** Local-space scratch (same length as `rest`) for the per-frame warp pipeline. */
  local?: Float32Array;
  /** The {@link IkiPlayer.drawParts} call whose pose `position` holds. */
  posedIn?: number;
}

/**
 * Drives a single `.iki` model on a WebGL2 canvas.
 *
 * v1 scope: parts are solid-color or atlas-sampled textured quads or meshes,
 * transformed each frame by their base transform plus the sum of their parameter
 * bindings. `load()` is async — it decodes and uploads textures before swapping
 * the model in. Mesh parts additionally carry per-vertex UV and optional warp
 * keyforms, interpolated each frame on the CPU into a dynamic vertex buffer.
 * The model's box is fitted and centred on the canvas unless the host frames
 * something else with {@link IkiPlayer.setView}. {@link IkiPlayer.start} runs
 * the frame loop; a host with its own frame rate calls
 * {@link IkiPlayer.renderFrame} instead. A lost WebGL context needs nothing of
 * the host: the canvas is blank until the browser restores it, and the player
 * then uploads the model again and draws it as it is posed by then.
 */
export class IkiPlayer {
  private readonly gl: WebGL2RenderingContext;
  // Made by setUpGl(): in the constructor, and again when a lost context is back.
  private program!: WebGLProgram;
  private quad!: WebGLBuffer;
  private uMatrix!: WebGLUniformLocation;
  private uColor!: WebGLUniformLocation;
  private uUseTexture!: WebGLUniformLocation;
  private uTex!: WebGLUniformLocation;
  private uUvOffset!: WebGLUniformLocation;
  private uUvScale!: WebGLUniformLocation;
  private uUseMeshUv!: WebGLUniformLocation;
  private uAlphaCutoff!: WebGLUniformLocation;
  private aPos!: number;
  private aUv!: number;
  /** True when the context granted a stencil buffer; clipping and occlusion need it. */
  private stencilAvailable!: boolean;
  /**
   * False from the loss of the WebGL context until the installed model is
   * uploaded to the restored one: there is nothing to draw with.
   */
  private glReady = true;
  /** Bumped by every context loss; lets a restore another loss overtook bail. */
  private contextLosses = 0;
  /**
   * The offscreen target `getContentBounds` and `hitTest` draw into, created
   * on first use. `size` is the size its storage was last specified at.
   */
  private offscreen?: {
    framebuffer: WebGLFramebuffer;
    color: WebGLRenderbuffer;
    stencil: WebGLRenderbuffer;
    size?: { width: number; height: number };
  };

  private model?: IkiModel;
  private view?: IkiView;
  private parts: IkiPart[] = [];
  private params = new ParameterStore([]);
  private rafId?: number;
  /** Uploaded textures, index-aligned with `model.textures`; `null` = unusable. */
  private textures: (WebGLTexture | null)[] = [];
  /**
   * Bumped by every `load`, `cancelLoad` and `destroy`; lets a stale async
   * load bail.
   */
  private loadGeneration = 0;
  /** True from the moment `load()` is entered until it resolves or throws. */
  private loadPending = false;
  /** Latches the un-awaited-load report, so a repeat caller says it once. */
  private warnedLoadUnfinished = false;
  private destroyed = false;
  /**
   * Engine-internal mesh buffers, keyed by the part's INDEX in `this.parts`
   * (NOT by part id — duplicate ids must not swap buffers).
   */
  private partMeshes = new Map<number, PartMesh>();
  /** Counts the {@link drawParts} calls, each one pose. */
  private drawCall = 0;
  /**
   * Clip groups resolved once per `load()`: consumer part index (into `this.parts`)
   * → its mask part indices. A part absent from this map is unclipped.
   */
  private partClipGroups = new Map<number, number[]>();
  /**
   * Occlusion resolved once per `load()`: occluded part index → its occluders'
   * part indices and its field. Empty for a model without the field, and then
   * the frame loop does no per-part lookup.
   */
  private partOcclusions = new Map<
    number,
    { occluders: number[]; occlusion: IkiOcclusion }
  >();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      // The whole pipeline is premultiplied-alpha: textures are uploaded
      // premultiplied, the fragment shader keeps them so, the blend function
      // is ONE / ONE_MINUS_SRC_ALPHA, and the page compositor reads the
      // framebuffer as premultiplied. Straight-alpha (`premultipliedAlpha: false`) cannot
      // be made consistent with SRC_ALPHA-style blending: semi-transparent
      // pixels over a transparent background come out premultiplied anyway
      // and composite too dark.
      premultipliedAlpha: true,
      // Stencil buffer backs clip masks (a part rendered only inside its masks'
      // coverage) and occlusion (a part hidden inside its occluders'). Granted by every modern browser; the load() guard reports if not.
      stencil: true,
    });
    if (!gl) throw new Error("WebGL2 is not available in this browser");
    this.gl = gl;
    this.setUpGl();
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);
  }

  /** The program, the quad and the blend state: all that no model owns. */
  private setUpGl(): void {
    const { gl } = this;
    this.stencilAvailable = gl.getContextAttributes()?.stencil ?? false;

    this.program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.uMatrix = getUniform(gl, this.program, "u_matrix");
    this.uColor = getUniform(gl, this.program, "u_color");
    this.uUseTexture = getUniform(gl, this.program, "u_useTexture");
    this.uTex = getUniform(gl, this.program, "u_tex");
    this.uUvOffset = getUniform(gl, this.program, "u_uvOffset");
    this.uUvScale = getUniform(gl, this.program, "u_uvScale");
    this.uUseMeshUv = getUniform(gl, this.program, "u_useMeshUv");
    this.uAlphaCutoff = getUniform(gl, this.program, "u_alphaCutoff");
    // Fetch attribute locations here so renderFrame can set them explicitly
    // per draw path (mesh vs quad), rather than hiding the wiring in createUnitQuad.
    this.aPos = gl.getAttribLocation(this.program, "a_pos");
    this.aUv = gl.getAttribLocation(this.program, "a_uv");

    this.quad = createUnitQuad(gl);

    gl.enable(gl.BLEND);
    // Premultiplied-alpha "over": the shader already multiplied rgb by alpha.
    // (See the premultipliedAlpha context note above — SRC_ALPHA blending into
    // a straight-alpha canvas darkens semi-transparent parts.)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private readonly onContextLost = (event: Event): void => {
    // Unless the event is cancelled the browser never restores the context.
    event.preventDefault();
    this.glReady = false;
    this.contextLosses++;
    // All of it died with the context; a restored one refuses the old handles.
    this.textures = [];
    this.partMeshes = new Map();
    this.offscreen = undefined;
  };

  private readonly onContextRestored = (): void => {
    this.restore().catch((error: unknown) => {
      console.error(
        "Iki: could not draw the model again after the WebGL context was restored",
        error,
      );
    });
  };

  /** Upload the installed model to a restored context, and draw it as it is posed. */
  private async restore(): Promise<void> {
    this.setUpGl();
    const { model, params, contextLosses } = this;
    if (model) {
      // Every load installs a parameter store of its own, so another store means
      // that a newer model is in, and it is on the new context already.
      const { superseded } = await this.adoptModel(
        model,
        () => this.params !== params || this.contextLosses !== contextLosses,
        params,
      );
      if (superseded) return;
    } else {
      this.glReady = true;
    }
    // A host that draws only on change has no frame coming.
    this.renderFrame();
  }

  /**
   * Load a model and reset parameters to their defaults. All textures are
   * decoded and uploaded before the model is swapped in — the swap is atomic,
   * so you never see a partially-textured frame. `start()` may be called any
   * time, but nothing renders until the first `load()` resolves. For an
   * embedded `data:` atlas this is near-instant.
   *
   * The player keeps its own copy of some of the model: to show an edit, load
   * the edited model rather than change the loaded one in place.
   *
   * Individual texture decode/upload failures are non-fatal: they are logged
   * via `console.error`, the affected parts are skipped, and `load()` still
   * resolves — the returned {@link IkiLoadResult} lists the indices of any
   * textures that failed, so a host can detect and report a partial load. The
   * model is assumed already validated by `@ikijs/format`.
   *
   * A WebGL context lost meanwhile is no failure either: the model is
   * installed, and drawn once the browser restores the context. Until then
   * {@link getContentBounds} and {@link hitTest} answer `undefined`.
   *
   * Mesh buffer allocation failure IS fatal (unlike per-texture skip) because
   * textures have an `IkiLoadResult.failedTextures` reporting surface and mesh
   * buffers have none — there is no partial-mesh concept in the format.
   *
   * AWAIT THIS before reading {@link getParameters}. The swap happens after
   * texture decoding, so an un-awaited `load()` leaves the parameter store
   * empty for the rest of the tick; `getParameters` reports that case rather
   * than letting a host conclude the model drives nothing.
   */
  async load(model: IkiModel): Promise<IkiLoadResult> {
    // `finally` rather than a reset before each `return`: a fatal mesh-buffer
    // throw must not latch this on and make every later getParameters() a
    // false alarm.
    this.loadPending = true;
    try {
      const generation = ++this.loadGeneration;
      return await this.adoptModel(
        model,
        () => generation !== this.loadGeneration,
        new ParameterStore(model.parameters),
      );
    } finally {
      this.loadPending = false;
    }
  }

  /**
   * Supersede any in-flight {@link load} as a newer one would: it resolves
   * `{ superseded: true, failedTextures: [] }` and adopts nothing. The
   * installed model stays and keeps rendering. For a host whose next request
   * failed before it reached `load()` (its fetch errored), which would
   * otherwise let the older load land after it. A no-op with no load pending.
   */
  cancelLoad(): void {
    ++this.loadGeneration;
  }

  /**
   * Decode and upload `model`, then swap it in with `params`, unless
   * `superseded` says so once the textures are decoded.
   */
  private async adoptModel(
    model: IkiModel,
    superseded: () => boolean,
    params: ParameterStore,
  ): Promise<IkiLoadResult> {
    // v1 decodes `data:` URIs only; external sources are skipped (resolver TBD).
    const sources = model.textures ?? [];
    const decoded = await Promise.allSettled(
      sources.map((tex) => decodeTexture(tex.source)),
    );

    const closeBitmaps = (): void => {
      for (const result of decoded) {
        if (result.status === "fulfilled" && result.value) result.value.close();
      }
    };
    // A newer load(), cancelLoad() or destroy() superseded us while decoding —
    // bail without creating GL textures or swapping any state.
    if (superseded() || this.destroyed) {
      closeBitmaps();
      return { failedTextures: [], superseded: true };
    }

    const lost = (): boolean => this.gl.isContextLost();
    if (!lost()) {
      try {
        const result = this.upload(model, params, decoded);
        if (!lost()) return result;
      } catch (error) {
        if (!lost()) throw error;
      }
    }
    // Lost while decoding or uploading: install the model without its GPU half,
    // which restore() uploads once the browser gives the context back.
    console.warn(
      "Iki: the WebGL context is lost; the model is drawn once the browser restores it",
    );
    closeBitmaps();
    this.glReady = false;
    this.model = model;
    this.params = params;
    return {
      failedTextures: decoded.flatMap((result, i) =>
        result.status === "fulfilled" && result.value ? [] : [i],
      ),
      superseded: false,
    };
  }

  /** The GPU half of {@link adoptModel}, and the swap. */
  private upload(
    model: IkiModel,
    params: ParameterStore,
    decoded: PromiseSettledResult<ImageBitmap | null>[],
  ): IkiLoadResult {
    const { gl } = this;

    // Queried once per load, not per texture: a GL parameter read is a driver
    // round-trip and this bound is constant for the context's lifetime.
    // `getParameter` yields null on a context lost since adoptModel's check, and
    // `width > null` coerces to `width > 0`, which would reject every texture
    // and blame a "nullpx limit". Skip the bound then; adoptModel sees the loss.
    const maxTextureSizeRaw: unknown = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const maxTextureSize =
      typeof maxTextureSizeRaw === "number" ? maxTextureSizeRaw : undefined;

    // [7] getError returns the OLDEST latched error and says nothing about which
    // call produced it, so anything the render loop left pending during the
    // await would be pinned on the first texture. Start from a clean slate.
    drainGlErrors(gl);

    const uploaded: (WebGLTexture | null)[] = decoded.map((result, i) => {
      if (result.status === "rejected") {
        console.error(`Iki: failed to decode textures[${i}]`, result.reason);
        return null;
      }
      const bitmap = result.value;
      // External source was skipped during decode.
      if (!bitmap) return null;

      // An atlas wider than the driver's limit uploads as a GL error and leaves
      // a non-null but unsamplable texture, which would then render as black
      // rather than being reported. Reject it up front instead.
      if (
        maxTextureSize !== undefined &&
        (bitmap.width > maxTextureSize || bitmap.height > maxTextureSize)
      ) {
        console.error(
          `Iki: textures[${i}] is ${bitmap.width}x${bitmap.height}, over this device's ${maxTextureSize}px limit`,
        );
        bitmap.close();
        return null;
      }

      const texture = gl.createTexture();
      if (!texture) {
        bitmap.close();
        console.error(`Iki: failed to allocate GL texture for textures[${i}]`);
        return null;
      }
      gl.bindTexture(gl.TEXTURE_2D, texture);
      // Upload PREMULTIPLIED so LINEAR filtering happens on premultiplied
      // texels. Sampled straight, a texel at an alpha edge blends its rgb with
      // whatever rgb its transparent neighbour happens to carry — black, or
      // the palette entry a quantized atlas stored there — and a part whose
      // edge sits on skin (the nose cut out of the face) drew a one-pixel
      // outline of that colour; hair strands got a speckled fringe the same
      // way. Premultiplied, a transparent texel contributes nothing.
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      // Clear again so the check after texImage2D can only reflect texImage2D.
      drainGlErrors(gl);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bitmap,
      );
      bitmap.close();
      // Out-of-memory and other upload failures surface only here; without the
      // check the slot stays non-null and is reported as a successful load.
      const uploadError = gl.getError();
      if (uploadError !== gl.NO_ERROR) {
        gl.deleteTexture(texture);
        console.error(
          `Iki: failed to upload textures[${i}] (GL error 0x${uploadError.toString(16)})`,
        );
        return null;
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return texture;
    });

    // Build the new model's render state into LOCAL variables BEFORE adopting
    // anything. Do NOT read this.parts here — it still points at the PREVIOUS
    // model until the adoption swap below; reading it would build buffers for
    // old parts keyed by the new loop's indices.
    const nextParts = [...model.parts].sort((a, b) => a.order - b.order);
    const nextPartMeshes = new Map<number, PartMesh>();

    for (let i = 0; i < nextParts.length; i++) {
      const part = nextParts[i];
      if (!part.mesh) continue;

      const { mesh } = part;
      // Collect buffers as they are created so we can clean up on partial failure.
      const currentPartBuffers: WebGLBuffer[] = [];

      const positionBuf = gl.createBuffer();
      if (!positionBuf) {
        // Nothing created yet for this part — clean up prior parts + textures.
        deletePartMeshBuffers(gl, nextPartMeshes);
        deleteUploadedTextures(gl, uploaded);
        throw new Error("Iki: failed to allocate mesh buffer");
      }
      currentPartBuffers.push(positionBuf);

      const uvBuf = gl.createBuffer();
      if (!uvBuf) {
        // position VBO created but uv VBO failed — delete position to avoid leak.
        for (const b of currentPartBuffers) gl.deleteBuffer(b);
        deletePartMeshBuffers(gl, nextPartMeshes);
        deleteUploadedTextures(gl, uploaded);
        throw new Error("Iki: failed to allocate mesh buffer");
      }
      currentPartBuffers.push(uvBuf);

      const indexBuf = gl.createBuffer();
      if (!indexBuf) {
        // position + uv created but index failed — delete both.
        for (const b of currentPartBuffers) gl.deleteBuffer(b);
        deletePartMeshBuffers(gl, nextPartMeshes);
        deleteUploadedTextures(gl, uploaded);
        throw new Error("Iki: failed to allocate mesh buffer");
      }

      // All three buffers allocated — upload data.
      const rest = new Float32Array(mesh.vertices);
      // A mesh part whose `deformer` references a kind:"warp" deformer is a warp
      // child: it morphs every frame (bind→sample against the grid) even with no
      // part-local warps, so it also needs DYNAMIC_DRAW + scratch + a local buffer.
      const warpDeformer =
        part.deformer !== undefined
          ? model.deformers?.find(
              (d): d is IkiWarpDeformer =>
                d.kind === "warp" && d.id === part.deformer,
            )
          : undefined;
      const isWarpChild = warpDeformer !== undefined;
      // Only allocate scratch and use DYNAMIC_DRAW when this part has warps of
      // either kind, or is a warp child; the rest never morph and skip per-frame upload.
      const warps2d = dropZeroOffsets2d(partWarps2d(part));
      const hasWarps = (part.warps?.length ?? 0) > 0 || warps2d.length > 0;
      const dynamic = hasWarps || isWarpChild;
      const scratch = dynamic
        ? new Float32Array(mesh.vertices.length)
        : undefined;
      // Warp children also need a second scratch for the part-local pipeline
      // (part keyforms + TRS) before grid binding.
      const local = isWarpChild
        ? new Float32Array(mesh.vertices.length)
        : undefined;

      // Clear first so the check after the three uploads reflects only them.
      drainGlErrors(gl);

      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        rest,
        dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW,
      );

      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array(mesh.uvs),
        gl.STATIC_DRAW,
      );

      // Vertex count is validator-capped at 65536, so Uint16 cannot wrap.
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        new Uint16Array(mesh.indices),
        gl.STATIC_DRAW,
      );

      // Allocation was checked above, but `bufferData` can still raise
      // OUT_OF_MEMORY and leave a valid-but-EMPTY buffer, which draws garbage or
      // nothing at all. The contract on this class calls a mesh-buffer failure
      // fatal precisely because it has no `failedTextures`-style reporting
      // surface — which only holds if the failure is detected here.
      const meshUploadError = gl.getError();
      if (meshUploadError !== gl.NO_ERROR) {
        for (const b of currentPartBuffers) gl.deleteBuffer(b);
        gl.deleteBuffer(indexBuf);
        deletePartMeshBuffers(gl, nextPartMeshes);
        deleteUploadedTextures(gl, uploaded);
        throw new Error(
          `Iki: failed to upload mesh buffers for part "${part.id}" (GL error 0x${meshUploadError.toString(16)})`,
        );
      }

      nextPartMeshes.set(i, {
        position: positionBuf,
        uv: uvBuf,
        index: indexBuf,
        indexCount: mesh.indices.length,
        rest,
        scratch,
        warps: part.warps && dropZeroOffsets(part.warps),
        warps2d,
        warpDeformer,
        local,
      });
    }

    // Resolve clip groups once: consumer part index → mask part indices. The
    // model is already validated (every mask id maps to a unique mesh part), so
    // this is a plain id→index lookup, not a per-frame reconstruction.
    const nextClipGroups = new Map<number, number[]>();
    const indexById = new Map<string, number>();
    for (let i = 0; i < nextParts.length; i++) {
      indexById.set(nextParts[i].id, i);
    }
    for (let i = 0; i < nextParts.length; i++) {
      const clip = nextParts[i].clip;
      if (!clip) continue;
      const maskIndices = clip.masks
        .map((maskId) => indexById.get(maskId))
        .filter((mi): mi is number => mi !== undefined);
      if (maskIndices.length > 0) nextClipGroups.set(i, maskIndices);
    }
    const nextOcclusions = new Map<
      number,
      { occluders: number[]; occlusion: IkiOcclusion }
    >();
    for (let i = 0; i < nextParts.length; i++) {
      const occlusion = nextParts[i].occlusion;
      if (!occlusion) continue;
      const occluders = occlusion.by
        .map((id) => indexById.get(id))
        .filter((oi): oi is number => oi !== undefined);
      if (occluders.length > 0) {
        nextOcclusions.set(i, { occluders, occlusion });
      }
    }
    if (nextClipGroups.size > 0 && !this.stencilAvailable) {
      console.error(
        "Iki: model uses clip masks but this WebGL2 context has no stencil buffer; rendering unclipped",
      );
    }
    if (nextOcclusions.size > 0 && !this.stencilAvailable) {
      console.error(
        "Iki: model uses occlusion but this WebGL2 context has no stencil buffer; rendering unhidden",
      );
    }

    // Atomic adoption: release the previous model's part-mesh buffers and textures,
    // then adopt the new model's state in a single block so the render loop
    // never sees a half-adopted model.
    deletePartMeshBuffers(gl, this.partMeshes);
    for (const texture of this.textures) {
      if (texture) gl.deleteTexture(texture);
    }

    this.model = model;
    this.params = params;
    this.parts = nextParts;
    this.partMeshes = nextPartMeshes;
    this.partClipGroups = nextClipGroups;
    this.partOcclusions = nextOcclusions;
    this.textures = uploaded;
    this.glReady = true;

    return {
      failedTextures: uploaded.flatMap((t, i) => (t === null ? [i] : [])),
      superseded: false,
    };
  }

  /**
   * Start the render loop. Safe to call more than once, and a no-op after
   * {@link destroy} — the program and buffers the loop draws with are gone, so
   * restarting would only spray GL errors. A host that paces its own frames
   * never calls this: it calls {@link renderFrame} instead.
   */
  start(): void {
    if (this.rafId !== undefined || this.destroyed) return;
    const loop = (): void => {
      this.renderFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId === undefined) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = undefined;
  }

  /**
   * Set a parameter value (clamped to its range). Unknown ids and non-finite
   * values are ignored — see {@link ParameterStore.set}.
   */
  setParameter(id: string, value: number): void {
    this.params.set(id, value);
  }

  /**
   * Frame the canvas on `view` (centre and size in model units) instead of the
   * model's box, which is the default. Pass a wider view for a full body whose
   * raised arms leave the box (how much room is the host's call: a combined
   * pose sets the reach), or a smaller one for a face crop. Parts clip at the
   * canvas's edge, never at the view. The view survives `load()`; `setView()`
   * with no argument restores the default. Throws on a non-finite centre or a
   * non-positive size.
   */
  setView(view?: IkiView): void {
    this.view = view ? checkedView(view) : undefined;
  }

  /**
   * Current value of a parameter, or 0 for an unknown id.
   *
   * Hosts need this to avoid shadowing the engine's state: the motion drivers
   * read the live pose to compute the next one, and without a read accessor
   * every host has to keep its own mirror of what it last wrote — and keep that
   * mirror's clamping in step with {@link ParameterStore} by hand.
   */
  getParameter(id: string): number {
    return this.params.get(id);
  }

  /**
   * The model's parameter descriptors, for building UI or host wiring.
   *
   * Empty until the first {@link load} resolves. Reaching it through an
   * un-awaited `load()` is the one mistake in this class that produces no
   * error and no motion: the caller gets `[]`, concludes the model has no
   * parameters, and drives nothing — so that case is reported instead of
   * being indistinguishable from a model that really declares none. A
   * reload is deliberately NOT reported: those parameters are stale rather
   * than absent, and warning there would fire on legitimate concurrent reads.
   */
  getParameters(): IkiParameter[] {
    if (
      this.loadPending &&
      this.model === undefined &&
      !this.warnedLoadUnfinished
    ) {
      this.warnedLoadUnfinished = true;
      console.error(
        "Iki: getParameters() ran before load() finished, so it returned an empty list — await load() before reading parameters.",
      );
    }
    return this.params.list();
  }

  destroy(): void {
    this.stop();
    // Invalidate any in-flight load so it bails before touching GL state.
    this.destroyed = true;
    ++this.loadGeneration;
    const { gl, canvas } = this;
    canvas.removeEventListener("webglcontextlost", this.onContextLost);
    canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
    for (const texture of this.textures) {
      if (texture) gl.deleteTexture(texture);
    }
    this.textures = [];
    deletePartMeshBuffers(gl, this.partMeshes);
    this.partMeshes = new Map();
    gl.deleteBuffer(this.quad);
    gl.deleteProgram(this.program);
    if (this.offscreen) {
      gl.deleteFramebuffer(this.offscreen.framebuffer);
      gl.deleteRenderbuffer(this.offscreen.color);
      gl.deleteRenderbuffer(this.offscreen.stencil);
      this.offscreen = undefined;
    }
  }

  /**
   * Draw one frame now, for a host that paces its own frames instead of
   * calling {@link start}: write the parameters, then call this.
   *
   * The canvas's drawing buffer is sized to its CSS size times
   * `devicePixelRatio` (floored, at least 1) whenever the two differ, so the
   * host sizes the canvas with CSS. A size change reallocates and clears the
   * buffer, and this same call redraws it.
   *
   * Before a model is loaded it clears the canvas. During a `load()` it draws
   * the model installed so far (the previous one, or none, which clears). After
   * {@link destroy}, and while the WebGL context is lost, it does nothing: no
   * canvas or GL access. While the {@link start} loop runs it draws one extra
   * frame and the loop keeps running.
   *
   * The canvas must be laid out: a detached or `display: none` canvas has a
   * client size of 0 and gets a 1 x 1 buffer. A host that draws only on change
   * calls this after a resize too; until then the old buffer shows stretched.
   */
  renderFrame(): void {
    if (this.destroyed || !this.glReady) return;
    const { gl, canvas } = this;

    const { width, height } = this.bufferSize();
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    if (!this.model) return;

    // Fit the view into the drawing buffer, preserving aspect, and convert
    // model units to clip space. Unset, the view is the model's box: the fit
    // the player always had.
    const { width: modelW, height: modelH } = this.model.canvas;
    const project = projectView(
      width,
      height,
      this.view ?? { x: 0, y: 0, width: modelW, height: modelH },
    );

    this.drawParts(project);
  }

  /** The drawing buffer's size `renderFrame` gives the canvas: CSS size times `devicePixelRatio`, floored, at least 1. */
  private bufferSize(): { width: number; height: number } {
    const { canvas } = this;
    const dpr = window.devicePixelRatio || 1;
    return {
      width: Math.max(1, Math.floor(canvas.clientWidth * dpr)),
      height: Math.max(1, Math.floor(canvas.clientHeight * dpr)),
    };
  }

  /**
   * The box of what the current pose DRAWS, as an {@link IkiView} (centre and
   * size in model units) ready for {@link setView}: the figure's own extent,
   * not the model's canvas and not what any view shows. `undefined` before a
   * model is loaded, after {@link destroy}, while the WebGL context is lost, for
   * a model with no parts, when nothing is drawn, or when the offscreen target
   * cannot be made (reported through `console.error`).
   *
   * The geometry of every part at this pose frames an offscreen render, longer
   * side 1024 px, drawn by the frame's own path, so clip masks, occlusion,
   * opacity and a texture's transparent margin count. Pixels whose alpha is
   * above 16 of 255 (about 6 %) are the drawn ones. The render's pixel is
   * 1/1024 of the geometry box's longer side, so each edge is that close to the
   * drawn one, relative to a box that a part drawing nothing still widens. The
   * view and the canvas's size do not enter, and the canvas is not drawn on or
   * resized.
   *
   * One pose, at a cost: an offscreen frame, a readback of up to 1024 x 1024
   * pixels (a pipeline stall on a GPU) and a scan. Call it when the pose to
   * frame is set (a figure at rest), not every frame. How much room a SET of
   * poses needs is the host's call: measure the ones that matter and take the
   * union.
   */
  getContentBounds(): IkiView | undefined {
    const { model } = this;
    if (this.destroyed || !this.glReady || !model) return undefined;
    const box = poseBox(model, this.params);
    if (!box) return undefined;
    const frame: IkiView = {
      x: (box.minX + box.maxX) / 2,
      y: (box.minY + box.maxY) / 2,
      width: box.maxX - box.minX,
      height: box.maxY - box.minY,
    };
    if (!(frame.width > 0 && frame.height > 0)) return undefined;

    const { gl } = this;
    const { width, height } = targetSize(frame);
    if (!this.bindOffscreen(width, height)) return undefined;
    const pixels = new Uint8Array(width * height * 4);
    try {
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      this.drawParts(projectView(width, height, frame));
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      // renderFrame never binds a framebuffer: leave the canvas's bound.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return drawnView(pixels, width, height, frame);
  }

  /**
   * The `id` of the topmost part drawn under a point, or `undefined` over
   * nothing. `x` and `y` are CSS pixels from the canvas's top-left (a pointer
   * event's `offsetX` / `offsetY`); a point outside the canvas, or not finite,
   * is `undefined`, as is a call before a model is loaded, after
   * {@link destroy}, while the WebGL context is lost, for a model with no parts,
   * or when the offscreen target cannot be made (reported through
   * `console.error`).
   *
   * The answer is for the frame {@link renderFrame} would draw now: the
   * current pose and view, the canvas's size times `devicePixelRatio`, and the
   * pixel under the point, sampled at its centre without the canvas's
   * antialiasing. A part counts where its own alpha (texture, colour,
   * opacity and occlusion fade) is above 16 of 255 (about 6 %), so a faint
   * blush over a cheek is the hit and a part under the threshold falls
   * through. Draw order, clip masks and occlusion are respected. Part ids are
   * unique in a validated model; one that skipped validation and repeats an
   * id gets the topmost part's id as it is. The model carries no hit areas:
   * the host maps ids to its own.
   *
   * Cost: a frame's CPU deform work, one one-pixel draw per part and a readback
   * of 4 bytes a part. The readback is small but synchronous: on a GPU it
   * waits for all queued GL work, the frame just submitted included. Call it
   * at most once per frame (on pointer move, not per event). The canvas is not
   * drawn on or resized.
   */
  hitTest(x: number, y: number): string | undefined {
    const { model, canvas, gl } = this;
    if (this.destroyed || !this.glReady || !model || this.parts.length === 0) {
      return undefined;
    }
    // Written so that NaN fails too.
    if (
      !(x >= 0 && x < canvas.clientWidth && y >= 0 && y < canvas.clientHeight)
    ) {
      return undefined;
    }
    const count = this.parts.length;
    const { width, height } = this.bufferSize();
    const dpr = window.devicePixelRatio || 1;
    const px = Math.min(width - 1, Math.floor(x * dpr));
    const py = Math.min(height - 1, Math.floor(y * dpr));
    const { width: modelW, height: modelH } = model.canvas;
    const project = projectPixel(
      width,
      height,
      this.view ?? { x: 0, y: 0, width: modelW, height: modelH },
      px,
      py,
    );
    if (!this.bindOffscreen(count, 1)) return undefined;
    const pixels = new Uint8Array(count * 4);
    try {
      gl.viewport(0, 0, count, 1);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      this.drawParts(project, true);
      gl.readPixels(0, 0, count, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      // renderFrame never binds a framebuffer: leave the canvas's bound.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const hit = topmostDrawn(pixels);
    return hit === undefined ? undefined : this.parts[hit].id;
  }

  /**
   * Bind the offscreen target at `width` x `height`, specifying its storage
   * when the size changed. When the framebuffer is not complete the default
   * one is bound again, or every later frame would draw into this one. A lost
   * context returns false, silently, as `renderFrame` is.
   */
  private bindOffscreen(width: number, height: number): boolean {
    const { gl } = this;
    if (gl.isContextLost()) return false;
    // The creates answer null only on a lost context, ruled out above.
    const target = (this.offscreen ??= {
      framebuffer: gl.createFramebuffer()!,
      color: gl.createRenderbuffer()!,
      stencil: gl.createRenderbuffer()!,
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    const { size } = target;
    if (!size || size.width !== width || size.height !== height) {
      target.size = { width, height };
      gl.bindRenderbuffer(gl.RENDERBUFFER, target.color);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.RENDERBUFFER,
        target.color,
      );
      gl.bindRenderbuffer(gl.RENDERBUFFER, target.stencil);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.STENCIL_INDEX8, width, height);
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        gl.STENCIL_ATTACHMENT,
        gl.RENDERBUFFER,
        target.stencil,
      );
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      console.error(
        `Iki: could not make a ${width} x ${height} offscreen target`,
      );
      return false;
    }
    return true;
  }

  /**
   * Draw every part into the bound framebuffer, in order, through the clip and
   * occlusion passes: the frame's draw path, shared by the canvas and the
   * offscreen measures. `project` maps model space to clip space.
   *
   * With `strip`, part `index` is drawn through the one-pixel viewport at
   * column `index` of an `n` x 1 target, `project` being a `projectPixel`:
   * clipping to the clip volume keeps every draw of that part (its clip masks'
   * and occluders' stencil passes included) inside its own pixel, and the
   * stencil buffer is cleared per part by the passes themselves, so each part
   * is drawn alone with its own mask or occlusion.
   */
  private drawParts(project: Affine, strip = false): void {
    const { gl } = this;
    this.drawCall++;
    gl.useProgram(this.program);

    // Every deformer for this frame: matrix worlds, and warp grids (grid
    // keyforms + parent matrix affine). Warp-child mesh parts sample the grids
    // instead of riding the affine dWorld·TRS chain.
    const deformers = this.model?.deformers;
    const resolved =
      deformers && deformers.length > 0
        ? resolveDeformers(deformers, this.params)
        : undefined;
    const deformerWorlds = resolved?.worlds;
    const warpGrids = resolved?.grids;

    // u_alphaCutoff defaults to 0 (no fragment is discarded) for normal parts;
    // the mask-write pass raises it temporarily (see drawClipped).
    gl.uniform1f(this.uAlphaCutoff, 0);
    for (let index = 0; index < this.parts.length; index++) {
      if (strip) gl.viewport(index, 0, 1, 1);
      const maskIndices = this.partClipGroups.get(index);
      if (maskIndices && this.stencilAvailable) {
        this.drawClipped(
          index,
          maskIndices,
          project,
          deformerWorlds,
          warpGrids,
        );
      } else {
        const occlusion =
          this.partOcclusions.size > 0
            ? this.partOcclusions.get(index)
            : undefined;
        const amount =
          occlusion && this.stencilAvailable
            ? occlusionAmount(
                occlusion.occlusion,
                this.params.get(occlusion.occlusion.parameter),
              )
            : 0;
        if (occlusion && amount > 0) {
          this.drawOccluded(
            index,
            occlusion.occluders,
            amount,
            project,
            deformerWorlds,
            warpGrids,
          );
        } else {
          // Unclipped (or stencil unavailable — load() already reported it).
          this.drawPart(index, project, deformerWorlds, warpGrids);
        }
      }
    }
  }

  /**
   * Draw an occluded part: stencil the union of its occluders' coverage (as a
   * mask's, colour-free, at the half-opaque contour), then draw the part once
   * outside it at full strength and, when the amount is under 1, once inside
   * it at `1 − amount`. Each sample gets exactly one copy, so there is no seam
   * and nothing of the part shows through an occluder's translucent pixels.
   * Restores the same state as {@link drawClipped}.
   */
  private drawOccluded(
    index: number,
    occluderIndices: number[],
    amount: number,
    project: Affine,
    deformerWorlds: Map<string, Affine> | undefined,
    warpGrids: Map<string, ResolvedWarpGrid> | undefined,
  ): void {
    const { gl } = this;

    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.STENCIL_TEST);
    gl.colorMask(false, false, false, false);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.uniform1f(this.uAlphaCutoff, MASK_ALPHA_CUTOFF);
    for (const occluderIndex of occluderIndices) {
      this.drawPart(occluderIndex, project, deformerWorlds, warpGrids);
    }

    gl.uniform1f(this.uAlphaCutoff, 0);
    gl.colorMask(true, true, true, true);

    gl.stencilMask(0x00);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.stencilFunc(gl.NOTEQUAL, 1, 0xff);
    this.drawPart(index, project, deformerWorlds, warpGrids);
    if (amount < 1) {
      gl.stencilFunc(gl.EQUAL, 1, 0xff);
      this.drawPart(index, project, deformerWorlds, warpGrids, 1 - amount);
    }

    gl.disable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  }

  /**
   * Draw a clipped part: stencil the union of its masks' alpha coverage, then
   * draw the part only where the stencil was written. The mask parts also draw
   * normally in their own `order` slot — this is an EXTRA, color-free pass over
   * the same per-frame deformed geometry. All stencil/colorMask state the pass
   * touches is restored before returning so later parts are unaffected.
   */
  private drawClipped(
    index: number,
    maskIndices: number[],
    project: Affine,
    deformerWorlds: Map<string, Affine> | undefined,
    warpGrids: Map<string, ResolvedWarpGrid> | undefined,
  ): void {
    const { gl } = this;

    // 1. Write coverage into the stencil (REPLACE 1), no color. Each mask is
    //    drawn with its per-frame deformed geometry; u_alphaCutoff discards the
    //    transparent fringe so only opaque coverage marks the stencil. Multiple
    //    masks union naturally (all write 1).
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.STENCIL_TEST);
    gl.colorMask(false, false, false, false);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.uniform1f(this.uAlphaCutoff, MASK_ALPHA_CUTOFF);
    for (const maskIndex of maskIndices) {
      this.drawPart(maskIndex, project, deformerWorlds, warpGrids);
    }

    // 2. Draw the consumer only where stencil == 1; restore color writes first.
    gl.uniform1f(this.uAlphaCutoff, 0);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0x00);
    gl.stencilFunc(gl.EQUAL, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    this.drawPart(index, project, deformerWorlds, warpGrids);

    // 3. Restore every stencil state this pass changed (colorMask + u_alphaCutoff
    //    already restored above) so the next unmasked part renders normally.
    gl.disable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  }

  /**
   * Draw a single part with its full per-part material + geometry state. Shared
   * by the normal pass, the stencil coverage-write passes (clip masks and
   * occluders), the masked consumer draw and the occluded draws — so every path
   * prepares the SAME complete uniform/texture/VBO state (the caller only sets
   * stencil/colorMask/u_alphaCutoff around it). `fade` scales the part's alpha
   * (an occluded part inside its coverage draws at `1 − amount`).
   */
  private drawPart(
    index: number,
    project: Affine,
    deformerWorlds: Map<string, Affine> | undefined,
    warpGrids: Map<string, ResolvedWarpGrid> | undefined,
    fade = 1,
  ): void {
    const { gl } = this;
    const part = this.parts[index];
    const texture = part.texture
      ? this.textures[part.texture.index]
      : undefined;
    // A textured part whose slot is null (skipped/failed) draws nothing.
    if (part.texture && !texture) return;

    const t = this.evaluate(part);
    // Warp-child mesh parts bypass the affine dWorld·TRS chain entirely: their
    // vertices are computed by the per-frame grid pipeline below (which bakes
    // part TRS into model-space positions), so u_matrix carries ONLY the view
    // projection.
    const warpChild = this.partMeshes.get(index)?.warpDeformer;
    // clip <- project <- [deformer?] <- translate <- rotate <- scale(size)
    let m: ReturnType<typeof multiply>;
    if (warpChild) {
      m = project;
    } else if (part.deformer !== undefined) {
      const dWorld = deformerWorlds!.get(part.deformer);
      if (!dWorld) {
        throw new Error(
          `part "${part.id}" references unknown deformer "${part.deformer}"`,
        );
      }
      m = multiply(multiply(project, dWorld), translate(t.x, t.y));
      m = multiply(m, rotate(t.rotation));
      m = multiply(m, scale(part.width * t.scaleX, part.height * t.scaleY));
    } else {
      m = multiply(project, translate(t.x, t.y));
      m = multiply(m, rotate(t.rotation));
      m = multiply(m, scale(part.width * t.scaleX, part.height * t.scaleY));
    }

    const [r, g, b, a] = part.color;
    gl.uniformMatrix3fv(this.uMatrix, false, toMat3(m));
    gl.uniform4f(this.uColor, r, g, b, a * t.opacity * fade);

    if (part.texture && texture) {
      const { uv } = part.texture;
      gl.uniform1i(this.uUseTexture, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(this.uTex, 0);
      gl.uniform2f(this.uUvOffset, uv.x, uv.y);
      gl.uniform2f(this.uUvScale, uv.width, uv.height);
    } else {
      gl.uniform1i(this.uUseTexture, 0);
    }

    if (part.mesh) {
      // --- Mesh draw path ---
      const pm = this.partMeshes.get(index);
      if (!pm) {
        // Impossible after the fatal-allocation rule in load(); throwing rather
        // than skipping matches the existing unknown-deformer-parent throw in
        // deform.ts and ensures engine bugs are never silently hidden.
        throw new Error(`Iki: mesh buffers missing for part "${part.id}"`);
      }

      gl.uniform1i(this.uUseMeshUv, 1);

      // For warped meshes, compute morphed positions and upload to the
      // DYNAMIC_DRAW VBO. Warp-less meshes skip this — their VBO already
      // holds `rest` from load() — and so does a part drawn again in the same
      // call (a mask, an occluder, one that is occluded), whose VBO holds this
      // pose.
      const posed = pm.posedIn === this.drawCall;
      pm.posedIn = this.drawCall;
      if (posed) {
        // Nothing to upload.
      } else if (pm.warpDeformer) {
        // --- Warp-deformer (group warp) child pipeline ---
        // Coordinate invariant (top bug risk): BIND against the RAW rest grid
        // (warpDeformer.grid — no keyform offsets, no parent affine), SAMPLE
        // against the RESOLVED grid (resolveDeformers' grids: offsets added,
        // THEN parent affine). Never bind against a resolved/deformed grid.
        const warpDef = pm.warpDeformer;
        const grid = warpGrids!.get(warpDef.id)!;
        // 1. part-local mesh warps into the local scratch (no-op if none).
        applyPartKeyforms(
          pm.rest,
          pm.warps,
          pm.warps2d,
          this.params,
          pm.local!,
        );
        // 2. live part TRS (eye/mouth open etc.), baked into the vertices.
        const trs = evaluateTransform(
          part.transform,
          part.bindings,
          this.params,
        );
        const partAffine = multiply(
          multiply(translate(trs.x, trs.y), rotate(trs.rotation)),
          scale(part.width * trs.scaleX, part.height * trs.scaleY),
        );
        // 2b+3+4. transform each local vertex by partAffine, rebind to the RAW
        // rest grid, and sample the RESOLVED (deformed) grid.
        applyWarpToChild(
          pm.local!,
          partAffine,
          warpDef.grid,
          grid,
          pm.scratch!,
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, pm.position);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pm.scratch!);
      } else if ((pm.warps && pm.warps.length > 0) || pm.warps2d.length > 0) {
        // scratch is always allocated for such a part (see load())
        applyPartKeyforms(
          pm.rest,
          pm.warps,
          pm.warps2d,
          this.params,
          pm.scratch!,
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, pm.position);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pm.scratch!);
      }

      // Position VBO (DYNAMIC_DRAW — morphed for warped parts, rest otherwise).
      gl.bindBuffer(gl.ARRAY_BUFFER, pm.position);
      gl.enableVertexAttribArray(this.aPos);
      gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);

      // UV VBO (STATIC_DRAW — mesh UVs are passed straight through, no flip).
      gl.bindBuffer(gl.ARRAY_BUFFER, pm.uv);
      gl.enableVertexAttribArray(this.aUv);
      gl.vertexAttribPointer(this.aUv, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pm.index);
      gl.drawElements(gl.TRIANGLES, pm.indexCount, gl.UNSIGNED_SHORT, 0);
    } else {
      // --- Implicit-quad draw path ---
      // Disable a_uv so no stale mesh UV buffer from a preceding mesh part is
      // sourced. The quad shader branch derives UV from a_pos, not a_uv.
      gl.uniform1i(this.uUseMeshUv, 0);
      gl.disableVertexAttribArray(this.aUv);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(this.aPos);
      gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /** Resolve a part's effective transform from its base plus active bindings. */
  private evaluate(part: IkiPart): ReturnType<typeof evaluateTransform> {
    return evaluateTransform(part.transform, part.bindings, this.params);
  }
}

// --- WebGL plumbing ---------------------------------------------------------
const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
uniform mat3 u_matrix;
uniform vec2 u_uvOffset;
uniform vec2 u_uvScale;
uniform bool u_useMeshUv;
// centroid: the context is multisampled (antialias defaults on), and a pixel
// that a triangle only partly covers is otherwise shaded at its centre even
// when that lies outside the triangle — v_uv then extrapolates past the
// part's inset atlas rect into the neighbouring region's gutter, which holds
// ANOTHER part's extruded edge. One real model drew a 1 px cream line along
// its back hair's top edge from the body packed above it. Centroid moves the
// evaluation inside the covered samples, so v_uv stays inside the rect.
centroid out vec2 v_uv;
void main() {
  if (u_useMeshUv) {
    // Mesh path: UVs are already top-left atlas-space; pass straight through,
    // no flip (the only flip in the pipeline lives in the quad branch below).
    v_uv = a_uv;
  } else {
    // Quad path: a_pos corners are +/-0.5; lift to 0..1 (y-up), then map into
    // the atlas sub-rect with a single V flip so the result is top-left UVs.
    vec2 uvLocal = a_pos + 0.5;
    v_uv = vec2(
      u_uvOffset.x + uvLocal.x * u_uvScale.x,
      u_uvOffset.y + (1.0 - uvLocal.y) * u_uvScale.y
    );
  }
  vec3 p = u_matrix * vec3(a_pos, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform vec4 u_color;
uniform bool u_useTexture;
uniform sampler2D u_tex;
uniform float u_alphaCutoff;
centroid in vec2 v_uv;
out vec4 outColor;
void main() {
  // Texels are premultiplied (see the upload); the untextured fill is opaque
  // white, premultiplied or not.
  vec4 base = u_useTexture ? texture(u_tex, v_uv) : vec4(1.0);
  vec4 tinted = base * u_color;
  // 0 for normal draws (no-op); raised during the stencil mask-write pass so
  // only opaque mask coverage marks the stencil (the transparent fringe is cut).
  if (tinted.a < u_alphaCutoff) discard;
  // The blend function and the canvas compositing contract (premultipliedAlpha:
  // true) both expect rgb already scaled by alpha. base.rgb is; the tint's own
  // alpha still has to scale it (base.a is already folded into base.rgb).
  outColor = vec4(tinted.rgb * u_color.a, tinted.a);
}`;

/**
 * Decode a texture source into an ImageBitmap, or `null` for an unsupported
 * (non-`data:`) source. v1 fetches `data:` URIs only — never arbitrary URLs.
 */
async function decodeTexture(source: string): Promise<ImageBitmap | null> {
  if (!source.startsWith("data:")) {
    console.warn(
      "Iki: external texture sources are unsupported in v1; skipping",
      source.slice(0, 32),
    );
    return null;
  }
  const blob = await (await fetch(source)).blob();
  // Premultiplied HERE, not (only) at upload: for an ImageBitmap source the
  // bitmap's own premultiplication is what texImage2D takes, and the
  // UNPACK_PREMULTIPLY_ALPHA_WEBGL flag alone left the texels straight — with
  // the shader no longer premultiplying, every semi-transparent strand then
  // blended additively and the whole character washed out to white.
  return createImageBitmap(blob, {
    imageOrientation: "none",
    premultiplyAlpha: "premultiply",
  });
}

/** Create the shared unit-quad position VBO (centered, triangle-strip). */
function createUnitQuad(gl: WebGL2RenderingContext): WebGLBuffer {
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("failed to allocate quad buffer");
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // Unit square centered on the origin, as a triangle strip.
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
    gl.STATIC_DRAW,
  );
  // Attribute pointers are set explicitly in renderFrame per draw path;
  // createUnitQuad only owns buffer allocation and data upload.
  return buffer;
}

/**
 * Clear every latched GL error so the next `getError()` reflects only the call
 * that follows this one. A lost context reports CONTEXT_LOST_WEBGL once and
 * NO_ERROR after, so this terminates.
 */
function drainGlErrors(gl: WebGL2RenderingContext): void {
  // Bounded: the spec guarantees this terminates (a lost context reports
  // CONTEXT_LOST_WEBGL once, then NO_ERROR), but this is the one file with no
  // unit coverage, and an unbounded driver loop would hang the tab with no
  // stack against a wedged or mocked context.
  for (let i = 0; i < 32 && gl.getError() !== gl.NO_ERROR; i++) {
    /* discard */
  }
}

/** Delete all position/uv/index buffers stored in a PartMesh map. */
function deletePartMeshBuffers(
  gl: WebGL2RenderingContext,
  meshes: Map<number, PartMesh>,
): void {
  for (const pm of meshes.values()) {
    gl.deleteBuffer(pm.position);
    gl.deleteBuffer(pm.uv);
    gl.deleteBuffer(pm.index);
  }
}

/** Delete all non-null textures from an uploaded texture array. */
function deleteUploadedTextures(
  gl: WebGL2RenderingContext,
  textures: (WebGLTexture | null)[],
): void {
  for (const texture of textures) {
    if (texture) gl.deleteTexture(texture);
  }
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexSrc: string,
  fragmentSrc: string,
): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error("failed to allocate WebGL program");
  gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, vertexSrc));
  gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`program link failed: ${log}`);
  }
  return program;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("failed to allocate shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader compile failed: ${log}`);
  }
  return shader;
}

function getUniform(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
): WebGLUniformLocation {
  const loc = gl.getUniformLocation(program, name);
  if (!loc) throw new Error(`uniform not found: ${name}`);
  return loc;
}
