"""Cut Clancy's voice-over clips from his course videos' audio using the whisper .srt timestamps.

Each clip is (output path, source slug, first words, last words). The clip runs from the start of the
transcript segment containing the first words to the end of the segment containing the last words.
"""
import re, subprocess, sys
CL = "/Users/timhams/Documents/mustering-demo/assets-src/clancy"
CUT = f"{CL}/cut.sh"  # macOS avconvert (no ffmpeg needed)

def ts(t):
    h, m, s = t.replace(",", ".").split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)

def segments(slug):
    raw = open(f"{CL}/{slug}.srt").read().strip().split("\n\n")
    out = []
    for block in raw:
        lines = block.strip().split("\n")
        if len(lines) < 3: continue
        a, b = lines[1].split(" --> ")
        out.append((ts(a), ts(b), " ".join(lines[2:])))
    return out

norm = lambda t: re.sub(r"[^a-z0-9 ]", "", t.lower())

def find(slug, first, last):
    segs = segments(slug)
    words = []  # (word, seg index)
    for i, (_, _, t) in enumerate(segs):
        for w in norm(t).split(): words.append((w, i))
    seq = [w for w, _ in words]
    def locate(phrase, start=0):
        p = norm(phrase).split()
        for k in range(start, len(seq) - len(p) + 1):
            if seq[k:k + len(p)] == p: return k
        raise ValueError(f"'{phrase}' not found in {slug}")
    a = locate(first)
    b = locate(last, a) + len(norm(last).split()) - 1
    s0, s1 = words[a][1], words[b][1]
    text = " ".join(seq[a:b + 1])
    return segs[s0][0], segs[s1][1], text

CLIPS = [
    ("demo/intro",    "settling_breaking_in_cattle_mustering_163", "what it's doing is it's starting to train", "learn to tuck and roll in"),
    ("demo/approach", "getting_fresh_mob_to_ring", "allowed every animal", "get them to give"),
    ("demo/ring",     "getting_fresh_mob_to_ring", "this is the ringing step", "ringing effect going"),
    ("demo/blowout",  "basic_steps_ringing", "I never get too worried", "50 metres off the mob"),
    ("demo/standoff", "basic_steps_ringing", "But the worst thing you can do", "let them settle and think about it"),
    ("demo/fetch",    "basic_steps_ringing", "They'll either want to come back", "a minute or two"),
    ("demo/settle",   "basic_steps_ringing", "this mob here is just walking around so beautifully", "they're ready to go"),
    ("demo/backoff",  "basic_steps_ringing", "everything they've told us is really good", "let them sort of settle down"),
    ("demo/wing",     "basic_steps_ringing", "Let's change our shape", "starting to march on"),
    # In-game coach tips (played while riding)
    ("coach/ring",     "getting_fresh_mob_to_ring", "this is the ringing step", "ringing effect going"),
    ("coach/tell",     "getting_fresh_mob_to_ring", "turn heads of any", "get them to give"),
    ("coach/spill",    "getting_fresh_mob_to_ring", "one or two horsemen just poke in", "take it around the mob"),
    ("coach/bolt",     "basic_steps_ringing", "I never get too worried", "50 metres off the mob"),
    ("coach/chasing",  "basic_steps_ringing", "But the worst thing you can do", "let them settle and think about it"),
    ("coach/stray",    "basic_steps_ringing", "They'll either want to come back", "a minute or two"),
    ("coach/settled",  "basic_steps_ringing", "this mob here is just walking around so beautifully", "they're ready to go"),
    ("coach/drive",    "basic_steps_ringing", "Let's change our shape", "starting to march on"),
    ("coach/roll",     "rolling_fast_lead", "ride up that wing", "settle Out again"),
    ("coach/too-fast", "settling_breaking_in_cattle_mustering_163", "the mobs always going to tell us", "to get in there close"),
    ("coach/gate",     "step1_rolling_face", "once you've got onto the back of the pen", "making the gateway a bad spot"),
    # Walking them on (strung out, towards the gate)
    ("coach/strung",    "why_strung_out", "They're in that walking mindset", "walk out to feed"),
    ("coach/thin-lead", "keeping_thin_lead", "we've got to keep our wing skinny enough", "spearing them out"),
    ("coach/lead-pull", "thin_your_lead", "to start thinning down that lead", "create a bit of pull for our tail to follow"),
    ("coach/feed",      "feeding_along_strung", "all you got to do is just tuck those old ones", "five ten then twenty"),
    ("coach/tail",      "wake_up_tail", "make sure I connect them up pretty quickly", "for those guys to follow"),
    ("coach/lean",      "leaning_on_wing", "You just don't hit them as hard", "start to creep in and lean on them"),
]

if __name__ == "__main__":
    only = sys.argv[1:]  # optionally just these outputs, e.g. coach/feed
    for out, slug, first, last in CLIPS:
        if only and out not in only: continue
        try:
            a, b, text = find(slug, first, last)
        except ValueError as e:
            print("MISS", out, e); continue
        dest = f"/Users/timhams/Documents/mustering-demo/static/audio/{out}.m4a"
        r = subprocess.run([CUT, f"{CL}/{slug}.m4a", dest, str(max(0, a - 0.15)), str(b + 0.35)], capture_output=True, text=True)
        print(f"{out:16} {b - a:5.1f}s {r.stdout.strip()}  | {text[:110]}")
