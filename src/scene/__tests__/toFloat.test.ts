import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { toFloat } from "../models";

describe("toFloat", () => {
  it("keeps a compressed (quantized) model's shape when a transform is baked in", () => {
    // Positions stored as normalized 16-bit integers, as in a quantized glTF.
    const pts = [0.5, -0.25, 1, -1, 0.75, 0];
    const q = new Int16Array(pts.map((v) => Math.round(v * 32767)));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(q, 3, true));
    const m = new THREE.Matrix4().makeScale(10, 10, 10).setPosition(5, 0, -3);

    const baked = toFloat(g).applyMatrix4(m);
    const p = baked.getAttribute("position");
    expect(p.array).toBeInstanceOf(Float32Array);
    expect(p.getX(0)).toBeCloseTo(10, 2);
    expect(p.getY(0)).toBeCloseTo(-2.5, 2);
    expect(p.getZ(0)).toBeCloseTo(7, 2);
    expect(p.getX(1)).toBeCloseTo(-5, 2);
    // The original geometry is untouched.
    expect(g.getAttribute("position").array).toBe(q);
  });
});
