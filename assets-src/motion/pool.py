"""pool.py: pool the per-clip measurements of all measured aerial clips into measurements.json["pooled"].

  $VENV/bin/python pool.py

Reads measurements.json (per-clip summaries) and tracks/<key>.samples.json (raw samples written by
measure.py). Large-sample quantities (walk speed, spacing) are pooled with equal weight per clip
(each clip subsampled to the same count) so one long clip cannot dominate; event quantities (onsets,
breakaways, balance samples) are pooled as all events. Per-clip medians and n are kept so the
between-clip spread is visible.
"""
import json
import numpy as np
from pathlib import Path

from measure import fit_balance, stats

HERE = Path(__file__).resolve().parent


def q(x):
    x = np.asarray([v for v in x if np.isfinite(v)], float)
    if not len(x):
        return None
    return {"median": round(float(np.median(x)), 2),
            "iqr": [round(float(np.percentile(x, 25)), 2), round(float(np.percentile(x, 75)), 2)], "n": int(len(x))}


def main():
    d = json.loads((HERE / "measurements.json").read_text())
    clips = [k for k, v in d.items() if v.get("measurable") and v.get("view") == "aerial" and k != "pooled"
             and (HERE / "tracks" / f"{k}.samples.json").exists() and not v.get("excludeFromPool")]
    rng = np.random.default_rng(0)
    smp = {k: json.loads((HERE / "tracks" / f"{k}.samples.json").read_text()) for k in clips}
    out = {"clips": clips, "perClip": {}}
    pooled = {"walkSpeed": [], "nnWalk": [], "fz": [], "fzAll": [], "moveOff": [], "breakRun": [], "balance": [],
              "ringR90": [], "ringOmega": [], "ringVt": []}
    for k in clips:
        e, s = d[k], smp[k]
        pc = {}
        for name in ("walkSpeed", "nnWalk"):
            x = np.array(s[name])
            if len(x) >= 50:
                pc[name] = q(x)
                if name == "walkSpeed" and e.get("walkSpeedUnreliable"):
                    pc[name]["excluded"] = e["walkSpeedUnreliable"]
                    continue
                pooled[name].append(rng.choice(x, 1000, replace=len(x) < 1000))
        ons = [o for o in s["onsets"] if o["away"] > 0.3 and o["dist"] < 80]
        first = [o["dist"] for o in ons if o["nbMoving"] < 0.5]
        pc["flightZone"] = q(first)
        pc["flightZoneAllOnsets"] = q([o["dist"] for o in ons])
        pc["moveOffSpeed"] = q([o["speedAfter"] for o in ons])
        pooled["fz"] += first
        pooled["fzAll"] += [o["dist"] for o in ons]
        pooled["moveOff"] += [o["speedAfter"] for o in ons]
        runs = [b["runM"] for b in s["breaks"]]
        pc["breakawayRun"] = q(runs)
        pooled["breakRun"] += runs
        bal = [{"angle": a, "dpsi": p, "awayTurn": bool(t)} for a, p, t in s["balance"]]
        pc["balanceSamples"] = len(bal)
        pooled["balance"] += bal
        rg = s.get("rings", [])
        if len(rg) >= 5:
            pc["milling"] = {"seconds": len(rg), "R90": q([r["R90"] for r in rg]),
                             "omega": q([r["omega"] for r in rg]), "vt": q([r["vt"] for r in rg])}
            pooled["ringR90"] += [r["R90"] for r in rg]
            pooled["ringOmega"] += [r["omega"] for r in rg]
            pooled["ringVt"] += [r["vt"] for r in rg]
        pc["mpp"] = e.get("metresPerPixel")
        out["perClip"][k] = pc
    P = {}
    for name in ("walkSpeed", "nnWalk"):
        if pooled[name]:
            x = np.concatenate(pooled[name])
            P[name] = q(x)
            P[name]["fracAbove2"] = round(float(np.mean(x > 2.0)), 3) if name == "walkSpeed" else None
            P[name]["clipMedians"] = {k: out["perClip"][k][name]["median"] for k in clips if name in out["perClip"][k]}
    P["flightZoneFirstMovers"] = q(pooled["fz"])
    P["flightZoneAllOnsets"] = q(pooled["fzAll"])
    P["moveOffSpeed"] = q(pooled["moveOff"])
    P["breakawayRun"] = q(pooled["breakRun"])
    P["balance"] = fit_balance(pooled["balance"])
    if pooled["ringR90"]:
        P["milling"] = {"R90": q(pooled["ringR90"]), "omega": q(pooled["ringOmega"]), "vt": q(pooled["ringVt"]),
                        "periodS": q([2 * np.pi / w for w in pooled["ringOmega"] if w > 0])}
    out["pooled"] = P
    out["note"] = ("walkSpeed/nnWalk: equal weight per clip (1000 resampled values each); event quantities pooled "
                   "as all events. See README for detection-quality caveats.")
    d["pooled"] = out
    (HERE / "measurements.json").write_text(json.dumps(d, indent=1) + "\n")
    print(json.dumps(out, indent=1)[:6000])


if __name__ == "__main__":
    main()
