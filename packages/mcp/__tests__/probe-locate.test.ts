import { describe, expect, it } from "vitest";
import {
  GRID_ENTRIES_PER_TRIANGLE,
  GRID_MIN_POINTS,
  locatePoints,
  locatePointsScan,
  triangleGrid,
  type RestMesh,
} from "../src/probe";
import type { ProbePoint } from "../src/probe";

function meshOf(rest: number[], indices: number[]): RestMesh {
  const boxes = new Float64Array((indices.length / 3) * 4);
  for (let t = 0; t < indices.length / 3; t++) {
    const xs = [0, 1, 2].map((k) => rest[indices[t * 3 + k] * 2]);
    const ys = [0, 1, 2].map((k) => rest[indices[t * 3 + k] * 2 + 1]);
    boxes.set(
      [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      t * 4,
    );
  }
  return { indices, rest: Float64Array.from(rest), boxes };
}

/** An n by n grid of cells over 0..200, two triangles a cell. */
function gridMesh(n: number, rows = n): RestMesh {
  const rest: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= n; c++) rest.push((c / n) * 200, (r / rows) * 200);
  }
  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < n; c++) {
      const a = r * (n + 1) + c;
      indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
    }
  }
  return meshOf(rest, indices);
}

/** A circular fan: every triangle runs from the centre to the rim. */
function fanMesh(triangles: number): RestMesh {
  const rest = [100, 100];
  for (let i = 0; i < triangles; i++) {
    const a = (i / triangles) * 2 * Math.PI;
    rest.push(100 + 100 * Math.cos(a), 100 + 100 * Math.sin(a));
  }
  const indices: number[] = [];
  for (let i = 0; i < triangles; i++) {
    indices.push(0, 1 + i, 1 + ((i + 1) % triangles));
  }
  return meshOf(rest, indices);
}

/** The first quad's triangles, with three vertices inside it forming a
 *  triangle of their own. */
function overlapMesh(): RestMesh {
  return meshOf(
    [0, 0, 100, 0, 0, 100, 100, 100, 40, 40, 60, 40, 50, 60],
    [0, 1, 2, 1, 3, 2, 4, 5, 6],
  );
}

function samples(mesh: RestMesh): ProbePoint[] {
  const points: ProbePoint[] = [];
  // A lattice reaching past the mesh, and every vertex.
  for (let x = -10; x <= 210; x += 7.3) {
    for (let y = -10; y <= 210; y += 7.9) points.push([x, y]);
  }
  for (let k = 0; k < mesh.rest.length; k += 2) {
    points.push([mesh.rest[k], mesh.rest[k + 1]]);
  }
  return points;
}

describe("locatePoints", () => {
  for (const [name, mesh] of [
    ["a regular grid", gridMesh(30)],
    ["a grid of flat cells", gridMesh(5, 40)],
    ["an overlapping mesh", overlapMesh()],
    ["a triangle fan", fanMesh(400)],
  ] as const) {
    it(`finds the same triangle and weights as the scan on ${name}`, () => {
      const points = samples(mesh);
      expect(points.length).toBeGreaterThanOrEqual(GRID_MIN_POINTS);
      expect(locatePoints(mesh, points)).toEqual(
        locatePointsScan(mesh, points),
      );
    });
  }

  it("lists a regular grid's triangles in a few cells each, in index order", () => {
    const mesh = gridMesh(30);
    const grid = triangleGrid(mesh)!;
    expect(grid).not.toBeNull();
    const entries = grid.cells.reduce((sum, c) => sum + c.length, 0);
    expect(entries).toBeLessThanOrEqual(
      GRID_ENTRIES_PER_TRIANGLE * (mesh.boxes.length / 4),
    );
    for (const cell of grid.cells) {
      expect([...cell].sort((a, b) => a - b)).toEqual(cell);
    }
  });

  it("builds a grid for a mesh of many flat cells", () => {
    expect(triangleGrid(gridMesh(50, 399))).not.toBeNull();
  });

  it("builds no grid for a fan, whose boxes would fill every cell", () => {
    expect(triangleGrid(fanMesh(4000))).toBeNull();
  });

  it("scans a few points without building a grid", () => {
    const mesh = gridMesh(30);
    const points = samples(mesh).slice(0, GRID_MIN_POINTS - 1);
    expect(locatePoints(mesh, points)).toEqual(locatePointsScan(mesh, points));
  });
});
