import { describe, expect, it } from "vitest";
import { createRng } from "../random";
import { SpatialGrid } from "../spatialGrid";

describe("SpatialGrid", () => {
  it("returns exactly the points a brute-force search finds", () => {
    const rng = createRng(3);
    const n = 400;
    const xs = new Float32Array(n);
    const zs = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = rng() * 300 - 150;
      zs[i] = rng() * 300 - 150;
    }
    const grid = new SpatialGrid({ minX: -160, maxX: 160, minZ: -160, maxZ: 160 }, 9, n);
    grid.rebuild(xs, zs, n);
    const out = new Int32Array(n);

    for (let q = 0; q < 50; q++) {
      const qx = rng() * 300 - 150;
      const qz = rng() * 300 - 150;
      const r = 3 + rng() * 25;
      const got = Array.from(out.subarray(0, grid.query(qx, qz, r, out))).sort((a, b) => a - b);
      const want: number[] = [];
      for (let i = 0; i < n; i++) if ((xs[i] - qx) ** 2 + (zs[i] - qz) ** 2 <= r * r) want.push(i);
      expect(got).toEqual(want);
    }
  });

  it("skips the requested index and handles points outside the bounds", () => {
    const xs = new Float32Array([0, 1, 500]);
    const zs = new Float32Array([0, 0, 500]);
    const grid = new SpatialGrid({ minX: -10, maxX: 10, minZ: -10, maxZ: 10 }, 5, 3);
    grid.rebuild(xs, zs, 3);
    const out = new Int32Array(8);
    expect(Array.from(out.subarray(0, grid.query(0, 0, 2, out, 0)))).toEqual([1]);
    // Out-of-bounds point is clamped into an edge cell but still distance-checked.
    expect(grid.query(10, 10, 2, out)).toBe(0);
  });
});
