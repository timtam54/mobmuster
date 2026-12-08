"""
Cut the game's bike engine sound (static/audio/bike/idle.wav and ride.wav) from the on-board
recording, as long stretches that loop seamlessly: the engine's own sound, barely changed.

  python assets-src/engine/cut_beds.py

idle: the steady idle near the end of the recording. ride: riding along (revs and gear changes).
Needs numpy.
"""
import wave
from pathlib import Path
import numpy as np

here = Path(__file__).parent
out = here.parent.parent / "static" / "audio" / "bike"
STRETCHES = {"idle": (28.2, 33.0), "ride": (8.0, 16.2)}  # seconds in crm250-onboard.wav
FADE = 0.35  # crossfade at the loop point, seconds
OUT_RATE = 32000  # plenty for an engine; keeps the files small for phones

w = wave.open(str(here / "crm250-onboard.wav")); sr = w.getframerate(); ch = w.getnchannels(); sw = w.getsampwidth()
raw = w.readframes(w.getnframes())
if sw == 3:
    b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
    v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
    v = np.where(v >= 2 ** 23, v - 2 ** 24, v) / 2 ** 23
else:
    v = np.frombuffer(raw, dtype=np.int16) / 32768
stereo = v.reshape(-1, ch).astype(float)

for name, (a, b) in STRETCHES.items():
    i, j, f = int(a * sr), int(b * sr), int(FADE * sr)
    seg = stereo[i:j + f].copy()
    n = j - i
    # Equal-power crossfade: the bit just past the end fades into the start, so the loop point is seamless.
    t = np.linspace(0, np.pi / 2, f)[:, None]
    seg[:f] = seg[:f] * np.sin(t) + seg[n:n + f] * np.cos(t)
    seg = seg[:n]
    seg -= seg.mean(axis=0)
    seg = seg / np.sqrt(np.mean(seg ** 2)) * 0.16
    seg = np.clip(seg, -0.98, 0.98)
    # Resample to OUT_RATE (linear is fine at this ratio for engine noise).
    pos = np.arange(0, n, sr / OUT_RATE)
    seg = np.stack([np.interp(pos, np.arange(n), seg[:, c]) for c in range(ch)], axis=1)
    o = wave.open(str(out / f"{name}.wav"), "w"); o.setnchannels(ch); o.setsampwidth(2); o.setframerate(OUT_RATE)
    o.writeframes((seg * 32767).astype(np.int16).tobytes()); o.close()
    print(name, f"{n / sr:.2f}s", "stereo" if ch == 2 else "mono")
