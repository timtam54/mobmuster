"""
Cut the game's bike engine loops (static/audio/bike/{idle,mid,high}.wav) from one recording.

  python assets-src/engine/cut_loops.py crm250-onboard.wav --two-stroke
  python assets-src/engine/cut_loops.py 090912-004.mp3

Finds the steadiest stretch at idle, mid and high revs, trims each to a whole number of engine
firings, crossfades the loop point and levels it. Prints each loop's rpm for LOOPS in
src/game/audio/engineSound.ts. A single-cylinder four-stroke fires once every two turns
(rpm = firings/s x 120); a two-stroke fires every turn (x 60). Needs numpy (and macOS afconvert for mp3).
"""
import json, subprocess, sys, tempfile, wave
from pathlib import Path
import numpy as np

args = [a for a in sys.argv[1:] if not a.startswith("--")]
two_stroke = "--two-stroke" in sys.argv
name = args[0] if args else "crm250-onboard.wav"
here = Path(__file__).parent
src = here / name
out_dir = here.parent.parent / "static" / "audio" / "bike"
per_firing = 60 if two_stroke else 120

if src.suffix.lower() != ".wav":
    tmp = Path(tempfile.mkdtemp()) / "full.wav"
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", str(src), str(tmp)], check=True)
    src = tmp


def load(path):
    w = wave.open(str(path)); sr = w.getframerate(); ch = w.getnchannels(); sw = w.getsampwidth()
    raw = w.readframes(w.getnframes())
    if sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 2 ** 23, v - 2 ** 24, v) / 2 ** 23
    else:
        v = np.frombuffer(raw, dtype=np.int16) / 32768
    return v.reshape(-1, ch).mean(axis=1).astype(float), sr


x, sr = load(src)


def firing(seg):
    """Firing rate (Hz) from the loudness envelope's autocorrelation, and how regular it is."""
    d = 4; env = np.abs(seg[::d]); s = sr / d
    k = max(1, int(s * 0.0025)); env = np.convolve(env, np.ones(k) / k, "same"); env -= env.mean()
    ac = np.correlate(env, env, "full")[len(env) - 1:]
    if ac[0] <= 0: return 0.0, 0.0
    lo, hi = int(s / 170), int(s / 6)
    lag = lo + int(np.argmax(ac[lo:hi]))
    return s / lag, float(ac[lag] / ac[0])


# rpm bands for each loop, and how long a loop to cut
bands = {"idle": (1000, 2100, 2.0), "mid": (2700, 4300, 0.9), "high": (4800, 8000, 0.8)}
loud_floor = 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9) - 12  # skip near-silent stretches
picks = {}
for band, (rlo, rhi, length) in bands.items():
    lo, hi = rlo / per_firing, rhi / per_firing
    best = None
    for start in np.arange(1.5, len(x) / sr - length, 0.05):
        seg = x[int(start * sr):int((start + length) * sr)]
        if 20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9) < loud_floor: continue
        f, strength = firing(seg)
        if not (lo <= f <= hi): continue
        f1, _ = firing(seg[: len(seg) // 2]); f2, _ = firing(seg[len(seg) // 2:])
        score = strength * (1 - min(1, abs(f1 - f2) / f))
        if best is None or score > best[0]: best = (score, start, f, length)
    if best is None:
        print(f"{band}: no steady stretch found in this recording", file=sys.stderr)
        continue
    picks[band] = best

info = {}
for band, (score, start, f, length) in picks.items():
    n = int(max(1, round(length * f)) / f * sr); fade = int(0.015 * sr); a = int(start * sr)
    seg = x[a:a + n + fade].copy()
    ramp = np.linspace(0, 1, fade)
    seg[:fade] = seg[:fade] * ramp + seg[n:n + fade] * (1 - ramp)
    seg = seg[:n] - seg[:n].mean()
    seg = np.clip(seg / np.sqrt(np.mean(seg ** 2)) * 0.18, -0.98, 0.98)
    o = wave.open(str(out_dir / f"{band}.wav"), "w"); o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr)
    o.writeframes((seg * 32767).astype(np.int16).tobytes()); o.close()
    info[band] = {"rpm": round(f * per_firing), "seconds": round(n / sr, 2), "from": round(float(start), 2), "score": round(score, 2)}
print(json.dumps({"recording": name, "two_stroke": two_stroke, **info}, indent=1))
