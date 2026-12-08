"""
Cut the game's bike engine loops (static/audio/bike/{idle,mid,high}.wav) from one recording.

  python assets-src/engine/cut_loops.py 090912-004

Finds the steadiest stretch near idle (~8-14 firings/s), mid (~20-30) and high (~38-60) revs,
trims each to a whole number of firings, crossfades the loop point and levels it. Prints each
loop's rpm (single cylinder: rpm = firings/s x 120) for LOOPS in src/game/audio/engineSound.ts.
Needs numpy and macOS afconvert.
"""
import json, subprocess, sys, tempfile, wave
from pathlib import Path
import numpy as np

name = sys.argv[1] if len(sys.argv) > 1 else "090912-004"
here = Path(__file__).parent
out_dir = here.parent.parent / "static" / "audio" / "bike"
tmp = Path(tempfile.mkdtemp()) / "full.wav"
subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", str(here / f"{name}.mp3"), str(tmp)], check=True)
w = wave.open(str(tmp)); sr = w.getframerate()
x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768


def firing(seg):
    """Firing rate (Hz) from the loudness envelope's autocorrelation, and how regular it is."""
    env = np.abs(seg[::4]); s4 = sr / 4
    k = max(1, int(s4 * 0.008)); env = np.convolve(env, np.ones(k) / k, "same"); env -= env.mean()
    ac = np.correlate(env, env, "full")[len(env) - 1:]
    if ac[0] <= 0: return 0.0, 0.0
    lo, hi = int(s4 / 70), int(s4 / 5)
    lag = lo + int(np.argmax(ac[lo:hi]))
    return s4 / lag, float(ac[lag] / ac[0])


bands = {"idle": (8, 15, 2.0), "mid": (19, 32, 0.9), "high": (36, 62, 0.8)}
picks = {}
for band, (lo, hi, length) in bands.items():
    best = None
    # Skip the start of the recording (the engine starting) and anything quiet (not running).
    for start in np.arange(1.5, len(x) / sr - length, 0.05):
        seg = x[int(start * sr):int((start + length) * sr)]
        if 20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9) < -30: continue
        f, strength = firing(seg)
        if not (lo <= f <= hi): continue
        # Steady: the first and second halves fire at the same rate.
        f1, _ = firing(seg[: len(seg) // 2]); f2, _ = firing(seg[len(seg) // 2:])
        steady = 1 - min(1, abs(f1 - f2) / f)
        score = strength * steady
        if best is None or score > best[0]: best = (score, start, f, length)
    if best is None:
        # Not long enough at these revs: try a shorter window.
        bands[band] = (lo, hi, length / 2)
        print(f"{band}: nothing steady for {length}s, try a different recording", file=sys.stderr)
        continue
    picks[band] = best

info = {}
for band, (score, start, f, length) in picks.items():
    n_periods = max(1, round(length * f)); n = int(n_periods / f * sr); fade = int(0.015 * sr)
    a = int(start * sr)
    seg = x[a:a + n + fade].copy()
    ramp = np.linspace(0, 1, fade)
    seg[:fade] = seg[:fade] * ramp + seg[n:n + fade] * (1 - ramp)
    seg = seg[:n] - seg[:n].mean()
    seg = np.clip(seg / np.sqrt(np.mean(seg ** 2)) * 0.18, -0.98, 0.98)
    o = wave.open(str(out_dir / f"{band}.wav"), "w"); o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr)
    o.writeframes((seg * 32767).astype(np.int16).tobytes()); o.close()
    info[band] = {"rpm": round(f * 120), "seconds": round(n / sr, 2), "from": round(float(start), 2), "score": round(score, 2)}
print(json.dumps({"recording": name, **info}, indent=1))
