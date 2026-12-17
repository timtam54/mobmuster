"""
Build the paddock soundscape (static/audio/paddock/*.m4a) from CC0 Freesound recordings.

  python3 assets-src/audio/build_paddock.py        (needs numpy + scipy; macOS afconvert)

Downloads each source's Freesound preview (128 kbps MP3; no login needed) into
assets-src/audio/raw/ (git-ignored), cuts the bits we want, levels them and encodes mono or
stereo AAC .m4a. Every source is CC0 (checked on its Freesound page); see static/audio/README.md.

Loops ("beds") are written with LOOP_PAD seconds of the loop's own wrap-around on both ends, so
the game loops [LOOP_PAD, LOOP_PAD + length] and an AAC encoder delay (a few ms) can't put a
click or gap at the loop point.

Find more CC0 sounds with fs_search.py, check a licence with fs_verify.py.
"""
import subprocess
import urllib.request
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

here = Path(__file__).parent
raw = here / "raw"
out = here.parent.parent / "static" / "audio" / "paddock"
SR = 44100
LOOP_PAD = 0.25
rng = np.random.default_rng(7)

# Freesound id -> preview name (id_userid), all CC0.
SOURCES = {
    146436: "146436_1661766",  # felix.blume: dry grass rustling in the wind, Chile
    669105: "669105_1278777",  # theauteurist: Australian bush morning bird atmos (SE Queensland)
    529573: "529573_2061858",  # Garuda1982: meadow with many insects
    699360: "699360_3086325",  # ImmergoMedia: galah01
    699362: "699362_3086325",  # galah03
    699365: "699365_3086325",  # galah06
    699369: "699369_3086325",  # galah10
    555187: "555187_2290525",  # dbache: Australian ravens
    353060: "353060_2290525",  # dbache: Australian magpie
    163727: "163727_1661766",  # felix.blume: cow mooing (Limousin)
    177253: "177253_276010",  # JosephSardin: cow moos
    401636: "401636_1643758",  # Mystikuum: cows mooing
    546479: "546479_11588763",  # invertedturtle: cow moo 2
    513565: "513565_2898771",  # spurioustransients: cow moo #8 (medium distance)
    827111: "827111_15895934",  # TheKingOfGeeks360: Hereford bull bellow
    813363: "813363_11606594",  # NickTayloe: restless cattle mooing (Angus, split up)
    194899: "194899_544580",  # lolamadeus: distressed mother cow and calves
    860984: "860984_15895934",  # TheKingOfGeeks360: calf bawling, single
    391026: "391026_1661766",  # felix.blume: cow and calf
    816802: "816802_17552599",  # Luisa_Sanchez: horse steps on grass 2
    479691: "479691_2524442",  # craigsmith: muffled hooves on dirt (gallop past)
    547967: "547967_969948",  # gurek: a herd of horses running
    527430: "527430_11519060",  # bruno.auzet: 6 horses gallop on desert stones
    437111: "437111_2524442",  # craigsmith: four horse snorts
    538697: "538697_11519060",  # bruno.auzet: horse snort while walking
    275388: "275388_1053041",  # metaepitome: horse breathing
    481831: "481831_2524442",  # craigsmith: sitting down on horse saddle (leather, tack)
    536187: "536187_9616576",  # IENBA: leather creak / stretching
}


def fetch(sid: int) -> Path:
    raw.mkdir(exist_ok=True)
    mp3, wav = raw / f"{sid}.mp3", raw / f"{sid}.st.wav"
    if not mp3.exists():
        name = SOURCES[sid]
        url = f"https://cdn.freesound.org/previews/{str(sid)[:-3]}/{name}-hq.mp3"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        mp3.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    if not wav.exists():
        subprocess.run(["afconvert", "-f", "WAVE", "-d", f"LEI16@{SR}", "-c", "2", str(mp3), str(wav)], check=True)
    return wav


def load(sid: int, stereo=False) -> np.ndarray:
    w = wave.open(str(fetch(sid)))
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).reshape(-1, 2) / 32768
    return x if stereo else x.mean(axis=1)


def cut(x, a, b):
    return x[int(a * SR) : int(b * SR)].copy()


def fade(x, fin=0.01, fout=0.05):
    x = x.copy()
    i, o = int(fin * SR), int(fout * SR)
    shape = (-1,) + (1,) * (x.ndim - 1)
    if i:
        x[:i] *= np.linspace(0, 1, i).reshape(shape)
    if o:
        x[-o:] *= np.linspace(1, 0, o).reshape(shape)
    return x


def hp(x, f):
    return sosfilt(butter(2, f, "highpass", fs=SR, output="sos"), x, axis=0)


def lp(x, f):
    return sosfilt(butter(2, f, "lowpass", fs=SR, output="sos"), x, axis=0)


def level(x, rms_db=-20.0, peak_db=-1.0):
    """Loudness to rms_db (of the loud part), then limit the peak."""
    x = x - x.mean(axis=0)
    e = np.sqrt(np.mean(x**2, axis=-1)) if x.ndim > 1 else np.abs(x)
    loud = np.sort(e)[int(len(e) * 0.5) :]  # loud half, so silence around a call doesn't count
    r = np.sqrt(np.mean(loud**2)) + 1e-9
    x = x * (10 ** (rms_db / 20) / r)
    pk = np.abs(x).max()
    if pk > 10 ** (peak_db / 20):
        x *= 10 ** (peak_db / 20) / pk
    return x


def flatten(x, win=0.4):
    """Even out a pass-by's swell so it can loop (divide by its slow envelope)."""
    n = int(win * SR)
    env = np.sqrt(np.convolve(x**2, np.ones(n) / n, mode="same")) + 1e-4
    return x / np.maximum(env, env.max() * 0.05)


def seamless(x, xfade=1.0):
    """Crossfade the tail into the head so the clip loops; returns the loop (length len(x) - xfade)."""
    f = int(xfade * SR)
    n = len(x) - f
    y = x[:n].copy()
    t = np.linspace(0, np.pi / 2, f).reshape((-1,) + (1,) * (x.ndim - 1))
    y[:f] = x[:f] * np.sin(t) + x[n:] * np.cos(t)
    return y


def padded_loop(loop):
    p = int(LOOP_PAD * SR)
    return np.concatenate([loop[-p:], loop, loop[:p]])


def write(name, x, kbps=96):
    out.mkdir(parents=True, exist_ok=True)
    x = np.clip(x, -1, 1)
    ch = 1 if x.ndim == 1 else x.shape[1]
    tmp = raw / f"_{name}.wav"
    with wave.open(str(tmp), "wb") as w:
        w.setnchannels(ch)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())
    dst = out / f"{name}.m4a"
    subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", str(kbps * 1000 * ch), "-q", "127", str(tmp), str(dst)], check=True)
    tmp.unlink()
    print(f"{name:14} {len(x) / SR:5.1f}s {ch}ch {dst.stat().st_size / 1024:6.1f} KB")


def oneshot(name, sid, a, b, *, rms=-20, hpf=80, fin=0.01, fout=0.08, kbps=96):
    x = cut(load(sid), a, b)
    if hpf:
        x = hp(x, hpf)
    write(name, fade(level(x, rms), fin, fout), kbps)


# --- ambience beds (loops) ---
def beds():
    wind = hp(cut(load(146436, stereo=True), 85, 116), 60)
    write("amb-wind", padded_loop(level(seamless(wind, 1.0), -20)), kbps=48)  # 30 s loop
    birds = hp(cut(load(669105, stereo=True), 0, 41), 300)
    write("amb-birds", padded_loop(level(seamless(birds, 1.0), -20)), kbps=48)  # 40 s loop
    insects = hp(cut(load(529573), 10, 41), 1500)
    write("amb-insects", padded_loop(level(seamless(insects, 1.0), -20)), kbps=48)  # 30 s loop


def hoof_hits():
    """Single hoof falls on grass and dirt, as arrays (also used to build the herd beds)."""
    picks = [(816802, t) for t in (0.683, 0.833, 1.083, 1.287, 2.070, 2.928, 3.153)] + [
        (479691, t) for t in (0.195, 1.237, 3.273, 3.637, 4.161)
    ]
    hits = []
    for sid, t in picks:
        x = hp(cut(load(sid), t - 0.008, t + 0.14), 60)
        hits.append(fade(level(x, -14, -1), 0.003, 0.06))
    return hits


def resample(x, rate):
    n = int(len(x) / rate)
    return np.interp(np.arange(n) * rate, np.arange(len(x)), x)


def scatter(hits, length, per_sec, pitch, db_range, cutoff):
    """Many hooves: hits scattered at random over a loop (wrapping round, so it loops)."""
    n = int(length * SR)
    y = np.zeros(n)
    for _ in range(int(length * per_sec)):
        h = resample(hits[rng.integers(len(hits))], rng.uniform(*pitch))
        h = h * 10 ** (rng.uniform(*db_range) / 20)
        s = rng.integers(n)
        idx = (s + np.arange(len(h))) % n
        np.add.at(y, idx, h)
    # Filter circularly: run the loop through twice and keep the second pass.
    return lp(np.concatenate([y, y]), cutoff)[n:]


def herd_beds(hits):
    walk = scatter(hits, 12.0, 26, (0.62, 0.9), (-26, 0), 1600)
    write("herd-walk", padded_loop(level(walk, -20)), kbps=64)
    # Running: two real galloping groups, evened out, plus a dense low drumming of hooves.
    a = flatten(cut(load(547967), 9.5, 16.5))
    b = flatten(cut(load(527430), 4.0, 11.0))
    real = seamless(level(hp(a, 50), -20) + level(hp(b, 50), -20) * 0.8, 1.0)  # 6 s loop
    drum = scatter(hits, len(real) / SR, 70, (0.5, 0.75), (-22, 0), 900)
    write("herd-run", padded_loop(level(lp(real, 4000) + level(drum, -22), -20)), kbps=64)


def main():
    beds()
    hits = hoof_hits()
    for i, h in enumerate(hits):
        write(f"hoof-{i + 1}", h, kbps=96)
    herd_beds(hits)

    # Birds (one-shots, placed round the paddock).
    oneshot("galah-1", 699360, 0.05, 0.6, hpf=300)
    oneshot("galah-2", 699362, 0.0, 1.1, hpf=300)
    oneshot("galah-3", 699365, 0.2, 1.7, hpf=300)
    oneshot("galah-4", 699369, 0.5, 1.6, hpf=300)
    oneshot("raven-1", 555187, 2.45, 5.6, hpf=200, fout=0.2)
    oneshot("raven-2", 555187, 20.7, 21.6, hpf=200)
    oneshot("raven-3", 555187, 32.7, 35.8, hpf=200, fout=0.2)
    oneshot("magpie-1", 353060, 17.3, 21.0, hpf=300, fout=0.25)
    oneshot("magpie-2", 353060, 33.6, 39.1, hpf=300, fout=0.3)

    # Cattle: quiet moos, stirred-up bawls, calves, and mothers answering.
    oneshot("moo-1", 163727, 0.2, 2.5)
    oneshot("moo-2", 177253, 1.15, 2.5)
    oneshot("moo-3", 177253, 3.6, 5.3)
    oneshot("moo-4", 177253, 6.2, 8.0)
    oneshot("moo-5", 177253, 10.0, 11.6)
    oneshot("moo-6", 401636, 0.9, 2.3)
    oneshot("moo-7", 401636, 2.4, 3.9)
    oneshot("moo-8", 546479, 0.0, 2.62, fout=0.15)
    oneshot("moo-9", 513565, 0.0, 5.5, fout=0.2)
    oneshot("bawl-1", 813363, 0.05, 1.8)
    oneshot("bawl-2", 813363, 4.3, 5.7)
    oneshot("bawl-3", 813363, 42.1, 44.8)
    oneshot("bawl-4", 813363, 157.3, 161.8, fout=0.2)
    oneshot("bawl-5", 813363, 177.0, 180.1, fout=0.2)
    oneshot("bawl-6", 827111, 0.5, 2.85)
    oneshot("cow-1", 194899, 20.4, 21.9)
    oneshot("cow-2", 194899, 244.9, 246.3)
    oneshot("cow-3", 194899, 293.2, 295.0)
    oneshot("cow-4", 194899, 300.4, 302.3)
    oneshot("calf-1", 860984, 0.55, 1.6)
    oneshot("calf-2", 194899, 118.5, 119.9)
    oneshot("calf-3", 194899, 122.0, 123.9)
    oneshot("calf-4", 194899, 92.4, 95.1)
    oneshot("calf-5", 194899, 128.2, 129.3)
    oneshot("calf-6", 391026, 17.8, 21.4)
    oneshot("calf-7", 391026, 21.6, 23.6)

    # The horse.
    oneshot("snort-1", 437111, 0.45, 1.6, rms=-18)
    oneshot("snort-2", 437111, 4.3, 4.85, rms=-18)
    oneshot("snort-3", 437111, 6.0, 7.1, rms=-18)
    oneshot("snort-4", 437111, 8.45, 9.05, rms=-18)
    oneshot("snort-5", 538697, 7.75, 8.4, rms=-18)
    oneshot("breath-1", 275388, 0.15, 3.9, rms=-18, fout=0.2)
    for i, (sid, a, b) in enumerate(
        [(481831, 1.75, 1.95), (481831, 2.0, 2.3), (481831, 2.95, 3.2), (481831, 3.18, 3.4), (536187, 0.67, 0.93), (536187, 6.38, 6.66)]
    ):
        oneshot(f"creak-{i + 1}", sid, a, b, rms=-22, hpf=200, fin=0.005, fout=0.04, kbps=64)


if __name__ == "__main__":
    main()
