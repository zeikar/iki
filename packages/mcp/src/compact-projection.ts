/** Strip redundant controls from the generated projection at export. The
 *  editable lattices, patch replay and bake solves keep their full grids. */
import sharp from "sharp";
import {
  partIdsOfRole,
  type BakeReport,
  type CustomPart,
  type PatchReport,
} from "@ikijs/editor";
import {
  partWarps2d,
  StandardParameter as P,
  type IkiModel,
  type IkiPart,
} from "@ikijs/format";
import { locatePoints, restMesh } from "./probe";

/** A triangle samples the same UV triangle in every pose. Include the filter
 *  footprint and a mediump UV's rounding at the atlas resolution. Test the
 *  encoded page, including its faintest alpha, after palette quantization. */
function coverage(alpha: Buffer, width: number, height: number) {
  const pad = 1 + Math.ceil(Math.max(width, height) / 1024);
  return (uv: number[], a: number, b: number, c: number) => {
    const u = [a, b, c].map((i) => uv[2 * i] * width);
    const v = [a, b, c].map((i) => uv[2 * i + 1] * height);
    const left = Math.max(0, Math.floor(Math.min(...u)) - pad);
    const right = Math.min(width, Math.ceil(Math.max(...u)) + pad);
    const top = Math.max(0, Math.floor(Math.min(...v)) - pad);
    const bottom = Math.min(height, Math.ceil(Math.max(...v)) + pad);
    // Two halves of a cell have the same box. Move each edge out by the
    // filter's reach along its normal before testing texel centres.
    const winding = Math.sign(
      (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0]),
    );
    const edges = u.map((x, i) => {
      const j = (i + 1) % 3;
      const nx = (v[i] - v[j]) * winding;
      const ny = (u[j] - x) * winding;
      const margin = (pad + 0.5) * (Math.abs(nx) + Math.abs(ny));
      return { nx, ny, min: nx * x + ny * v[i] - margin };
    });
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (
          alpha[y * width + x] &&
          edges.every(
            ({ nx, ny, min }) => nx * (x + 0.5) + ny * (y + 0.5) >= min,
          )
        )
          return true;
      }
    }
    return false;
  };
}

function trim(
  part: IkiPart,
  painted: ReturnType<typeof coverage>,
  pins: Set<number>,
  bakes: BakeReport[],
) {
  const mesh = part.mesh!;
  const { indices, uvs } = mesh;
  const used = new Int32Array(uvs.length / 2).fill(-1);
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (!pins.has(a) && !pins.has(b) && !pins.has(c) && !painted(uvs, a, b, c))
      continue;
    kept.push(a, b, c);
    used[a] = used[b] = used[c] = 1;
  }
  if (!kept.length || kept.length === indices.length) return;
  let count = 0;
  for (let i = 0; i < used.length; i++) if (used[i] === 1) used[i] = count++;
  const pairs = (v: number[]) => v.filter((_, i) => used[i >> 1] >= 0);
  mesh.indices = kept.map((i) => used[i]);
  mesh.vertices = pairs(mesh.vertices);
  mesh.uvs = pairs(uvs);
  for (const w of part.warps ?? [])
    for (const k of w.keyforms) k.offsets = pairs(k.offsets);
  for (const w of partWarps2d(part))
    for (const k of w.keyforms2d) k.offsets = pairs(k.offsets);
  // The landing check compares each retained vertex with its original
  // request, in the same order as the mesh written to disk.
  for (const r of bakes) {
    if (r.part !== part.id) continue;
    r.vertexCount = count;
    r.wanted = r.wanted.map(pairs);
    for (const end of r.ends) end.wanted = pairs(end.wanted);
  }
}

export async function compactProjection(
  model: IkiModel,
  custom: Pick<CustomPart, "id" | "anchor" | "tie">[],
  patches: PatchReport[] = [],
  bakes: BakeReport[] = [],
) {
  const patched = new Set(patches.map((p) => p.target));
  // At a fixed height the projected feature fields, including tip and
  // cross, are affine in x. Bilinear sampling needs only the two ends.
  // A patch can move an interior control independently.
  for (const d of model.deformers ?? []) {
    if (
      d.kind !== "warp" ||
      d.parent !== "headDeformer" ||
      !d.warp2d ||
      patched.has(d.id)
    )
      continue;
    const { cols, points } = d.grid;
    const ends = (values: number[]) =>
      values.filter((_, i) => {
        const c = (i >> 1) % (cols + 1);
        return c === 0 || c === cols;
      });
    d.grid.points = ends(points);
    d.grid.cols = 1;
    for (const k of d.warp2d.keyforms2d) k.offsets = ends(k.offsets);
  }

  for (const [index, page] of model.textures!.entries()) {
    const parts = model.parts.filter(
      (p) =>
        p.texture?.index === index &&
        p.warp2d?.parameter === P.AngleX &&
        p.warp2d.parameterY === P.AngleY &&
        !patched.has(p.id),
    );
    if (!parts.length) continue;
    const png = Buffer.from(
      page.source.slice(page.source.indexOf(",") + 1),
      "base64",
    );
    const { data, info } = await sharp(png)
      .ensureAlpha()
      .extractChannel("alpha")
      .raw()
      .toBuffer({ resolveWithObject: true });
    const painted = coverage(data, info.width, info.height);
    for (const p of parts) {
      // A tie can be in a transparent gap on either the pin or its anchor.
      const ties = custom
        .filter((e) => p.id === e.id || partIdsOfRole(e.anchor).includes(p.id))
        .map((e) => e.tie);
      const pins = new Set<number>();
      if (ties.length) {
        for (const hit of locatePoints(restMesh(model, new Map(), p.id), ties))
          if (hit) for (const v of hit.tri) pins.add(v);
      }
      trim(p, painted, pins, bakes);
    }
  }

  // Atlas division leaves long decimal tails. Only shorten a coordinate
  // when the exact Float32 uploaded by the player stays the same.
  for (const { mesh } of model.parts) {
    if (!mesh) continue;
    mesh.uvs = mesh.uvs.map((v) => {
      const shorter = Math.round(v * 1e9) / 1e9;
      return Math.fround(shorter) === Math.fround(v) ? shorter : v;
    });
  }
}
