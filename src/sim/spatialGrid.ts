import type { Rect } from "./world";

/**
 * Uniform grid rebuilt every step with a counting sort, so queries touch only
 * nearby cells and nothing is allocated per frame.
 */
export class SpatialGrid {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly cellStart: Int32Array;
  private readonly cellCount: Int32Array;
  private items: Int32Array;
  private cellOf: Int32Array;
  private xs: Float32Array = new Float32Array(0);
  private zs: Float32Array = new Float32Array(0);

  constructor(bounds: Rect, cellSize: number, capacity: number) {
    this.cellSize = cellSize;
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
    this.rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cellSize));
    this.cellStart = new Int32Array(this.cols * this.rows + 1);
    this.cellCount = new Int32Array(this.cols * this.rows);
    this.items = new Int32Array(capacity);
    this.cellOf = new Int32Array(capacity);
  }

  private cellIndex(x: number, z: number): number {
    let cx = Math.floor((x - this.minX) / this.cellSize);
    let cz = Math.floor((z - this.minZ) / this.cellSize);
    cx = cx < 0 ? 0 : cx >= this.cols ? this.cols - 1 : cx;
    cz = cz < 0 ? 0 : cz >= this.rows ? this.rows - 1 : cz;
    return cz * this.cols + cx;
  }

  rebuild(xs: Float32Array, zs: Float32Array, count: number): void {
    if (this.items.length < count) {
      this.items = new Int32Array(count);
      this.cellOf = new Int32Array(count);
    }
    this.xs = xs;
    this.zs = zs;
    this.cellCount.fill(0);
    for (let i = 0; i < count; i++) {
      const c = this.cellIndex(xs[i], zs[i]);
      this.cellOf[i] = c;
      this.cellCount[c]++;
    }
    let sum = 0;
    for (let c = 0; c < this.cellCount.length; c++) {
      this.cellStart[c] = sum;
      sum += this.cellCount[c];
    }
    this.cellStart[this.cellCount.length] = sum;
    this.cellCount.fill(0);
    for (let i = 0; i < count; i++) {
      const c = this.cellOf[i];
      this.items[this.cellStart[c] + this.cellCount[c]++] = i;
    }
  }

  /**
   * Writes indices of items within radius r of (x, z) into out and returns how
   * many were written (capped at out.length). Pass skip to exclude one index.
   */
  query(x: number, z: number, r: number, out: Int32Array, skip = -1): number {
    const rSq = r * r;
    const x0 = Math.max(0, Math.floor((x - r - this.minX) / this.cellSize));
    const x1 = Math.min(this.cols - 1, Math.floor((x + r - this.minX) / this.cellSize));
    const z0 = Math.max(0, Math.floor((z - r - this.minZ) / this.cellSize));
    const z1 = Math.min(this.rows - 1, Math.floor((z + r - this.minZ) / this.cellSize));
    let n = 0;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cz * this.cols + cx;
        const end = this.cellStart[c + 1];
        for (let k = this.cellStart[c]; k < end; k++) {
          const j = this.items[k];
          if (j === skip) continue;
          const dx = this.xs[j] - x;
          const dz = this.zs[j] - z;
          if (dx * dx + dz * dz <= rSq) {
            if (n >= out.length) return n;
            out[n++] = j;
          }
        }
      }
    }
    return n;
  }
}
