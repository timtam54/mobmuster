import { GRAZING, TROTTING, WALKING, type Herd } from "./herd";

export interface MobGroup {
  size: number;
  cx: number;
  cz: number;
  /** Length along the group's long axis divided by width across it (1 = round). */
  elongation: number;
  /** The animals in it. */
  members: number[];
}

export interface HerdMetrics {
  yarded: number;
  total: number;
  grazing: number;
  walking: number;
  trotting: number;
  meanAgitation: number;
  maxAgitation: number;
  meanSpeed: number;
  /** Mean distance from the herd centroid. */
  spread: number;
  /** Groups found by linking animals closer than linkDistance; largest first. */
  groups: MobGroup[];
}

/**
 * Summary stats for the debug HUD and tests. Allocates; call a few times a
 * second, not every frame.
 */
export function measureHerd(herd: Herd, linkDistance = 12): HerdMetrics {
  const n = herd.count;
  let yarded = 0, grazing = 0, walking = 0, trotting = 0;
  let agSum = 0, agMax = 0, spSum = 0, cx = 0, cz = 0;
  for (let i = 0; i < n; i++) {
    yarded += herd.yarded[i];
    const s = herd.state[i];
    if (s === GRAZING) grazing++;
    else if (s === WALKING) walking++;
    else if (s === TROTTING) trotting++;
    agSum += herd.agitation[i];
    agMax = Math.max(agMax, herd.agitation[i]);
    spSum += herd.speed[i];
    cx += herd.x[i];
    cz += herd.z[i];
  }
  cx /= n;
  cz /= n;
  let spread = 0;
  for (let i = 0; i < n; i++) spread += Math.hypot(herd.x[i] - cx, herd.z[i] - cz);
  spread /= n;

  return {
    yarded,
    total: n,
    grazing,
    walking,
    trotting,
    meanAgitation: agSum / n,
    maxAgitation: agMax,
    meanSpeed: spSum / n,
    spread,
    groups: findGroups(herd, linkDistance),
  };
}

export function findGroups(herd: Herd, linkDistance: number): MobGroup[] {
  const n = herd.count;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  // Rebuild on current positions; stepHerd rebuilds it again at the start of each step.
  herd.grid.rebuild(herd.x, herd.z, n);
  const buf = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = herd.grid.query(herd.x[i], herd.z[i], linkDistance, buf, i);
    for (let q = 0; q < k; q++) {
      const a = find(i);
      const b = find(buf[q]);
      if (a !== b) parent[a] = b;
    }
  }

  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let list = members.get(r);
    if (!list) members.set(r, (list = []));
    list.push(i);
  }

  const groups: MobGroup[] = [];
  for (const list of members.values()) {
    let gx = 0, gz = 0;
    for (const i of list) {
      gx += herd.x[i];
      gz += herd.z[i];
    }
    gx /= list.length;
    gz /= list.length;
    groups.push({ size: list.length, cx: gx, cz: gz, elongation: elongation(herd, list, gx, gz), members: list });
  }
  groups.sort((a, b) => b.size - a.size);
  return groups;
}

/** sqrt of the covariance eigenvalue ratio: ~length/width of the group. */
function elongation(herd: Herd, list: number[], cx: number, cz: number): number {
  if (list.length < 3) return 1;
  let sxx = 0, szz = 0, sxz = 0;
  for (const i of list) {
    const dx = herd.x[i] - cx;
    const dz = herd.z[i] - cz;
    sxx += dx * dx;
    szz += dz * dz;
    sxz += dx * dz;
  }
  const tr = sxx + szz;
  const det = sxx * szz - sxz * sxz;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc;
  const l2 = Math.max(1e-6, tr / 2 - disc);
  return Math.sqrt(l1 / l2);
}
