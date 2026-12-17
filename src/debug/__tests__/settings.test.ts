import { describe, expect, it } from "vitest";
import { cloneConfig, HERD_CONFIG, type HerdConfig } from "@/src/sim/config";
import { PRESETS } from "../presets";
import { changedKeys, GROUPS, SETTINGS } from "../settings";
import { applySimple, readSimple, SIMPLE_SLIDERS } from "../simple";

describe("herd settings page", () => {
  it("has a slider for real settings, with the default inside its range", () => {
    for (const g of GROUPS) {
      for (const st of g.settings) {
        expect(st.key in HERD_CONFIG, st.key).toBe(true);
        const d = HERD_CONFIG[st.key] as number;
        expect(d >= st.min && d <= st.max, `${st.key} default ${d} outside ${st.min}..${st.max}`).toBe(true);
      }
    }
  });

  it("presets only name real settings, inside their slider ranges", () => {
    for (const p of PRESETS) {
      for (const [k, v] of Object.entries(p.config)) {
        expect(k in HERD_CONFIG, `${p.id}: ${k}`).toBe(true);
        const st = SETTINGS.get(k as keyof HerdConfig);
        if (st) expect((v as number) >= st.min && (v as number) <= st.max, `${p.id}: ${k}=${v}`).toBe(true);
      }
    }
    expect(changedKeys(cloneConfig(PRESETS.find((p) => p.id === "defaults")!.config))).toEqual([]);
  });

  it("simple sliders give the defaults at 1x and read back what they set", () => {
    for (const sl of SIMPLE_SLIDERS) {
      for (const [k] of sl.keys) expect(SETTINGS.has(k), `${sl.id}: ${k} needs an Advanced slider`).toBe(true);
      expect(applySimple(sl, 1)).toEqual(Object.fromEntries(sl.keys.map(([k]) => [k, HERD_CONFIG[k]])));
      expect(readSimple(sl, cloneConfig()).m).toBeCloseTo(1);
      const m = 1.5;
      const r = readSimple(sl, cloneConfig(applySimple(sl, m)));
      expect(r.mixed).toBe(false);
      expect(r.m).toBeCloseTo(Math.min(m, sl.range[1]), 1);
    }
  });
});
