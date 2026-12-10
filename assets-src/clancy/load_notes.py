"""
Load the video notes into the VidNote table through the API (PUT /api/vidnote).

  python3 load_notes.py                       # dry run: shows what would be sent
  python3 load_notes.py --send                # send to the deployed API
  python3 load_notes.py --send --api http://localhost:5000

One row per video file: vidrecid is the first VidRec id for that file (videos.json). Sends the
transcript (.txt), the timed transcript (.srt), and from notes.json the summary, coverage and the
rest as the gamenotes JSON. Videos without a note yet still get their transcripts. `reviewed`
is left false: Clancy sets it once he's checked a note.
"""
import json, sys, urllib.request
from pathlib import Path

here = Path(__file__).parent
api = sys.argv[sys.argv.index("--api") + 1] if "--api" in sys.argv else "https://jobsafeproapi.azurewebsites.net"
send = "--send" in sys.argv
videos = json.loads((here / "videos.json").read_text())
notes = json.loads((here / "notes.json").read_text()) if (here / "notes.json").exists() else {}

first_id = {}  # slug -> lowest VidRec id for that video file
for vid, v in videos.items():
    first_id[v["slug"]] = min(int(vid), first_id.get(v["slug"], 10 ** 9))

sent = skipped = 0
for slug, vidrecid in sorted(first_id.items(), key=lambda kv: kv[1]):
    txt, srt = here / f"{slug}.txt", here / f"{slug}.srt"
    if not txt.exists():
        skipped += 1
        continue
    n = notes.get(slug, {})
    body = {
        "vidrecid": vidrecid,
        "transcript": txt.read_text().strip(),
        "srt": srt.read_text().strip() if srt.exists() else None,
        "summary": n.get("summary"),
        "coverage": n.get("coverage"),
        "gamenotes": json.dumps({k: n[k] for k in ("quotes", "videoShows", "inGame", "gaps", "tryIt") if k in n}, ensure_ascii=False) if n else None,
        "reviewed": False,
    }
    label = f"{vidrecid:4} {slug:40} {'note' if n else 'transcript only'}"
    if not send:
        print("would send", label)
        continue
    req = urllib.request.Request(f"{api}/api/vidnote", data=json.dumps(body).encode(), method="PUT",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        print(r.status, label)
    sent += 1
print(f"{'sent' if send else 'dry run'}: {sent if send else len(first_id) - skipped} videos; {skipped} not transcribed yet")
