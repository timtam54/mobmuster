"""Download one Clancy's course video (by slug) to /tmp/motion_<slug>.mp4.

  python fetch_one.py <slug> [worklist=/tmp/motion-worklist.txt]

The worklist comes from ../clancy/fetch_list.py; its URLs carry an access token, so this
script never prints or stores them. Delete the downloaded file once analysed.
"""
import shutil, sys, urllib.request

slug = sys.argv[1]
wl = sys.argv[2] if len(sys.argv) > 2 else "/tmp/motion-worklist.txt"
for line in open(wl):
    if line.startswith(slug + "|"):
        url = line.strip().split("|", 1)[1]
        out = f"/tmp/motion_{slug}.mp4"
        with urllib.request.urlopen(url, timeout=120) as r, open(out, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
        print(out)
        break
else:
    sys.exit(f"slug not in worklist: {slug}")
