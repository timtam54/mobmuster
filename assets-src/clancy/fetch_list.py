"""
Build the transcription work list from the live video records (GET /api/vidrec/school/0).

Writes videos.json here (VidRec id -> slug, title, course, file: no links or keys), and the
work list with each video's download link to the path given (a scratch file, not the repo).

  python3 fetch_list.py /tmp/worklist.txt
"""
import json, re, sys, urllib.request
from pathlib import Path
from urllib.parse import unquote, urlparse

API = "https://jobsafeproapi.azurewebsites.net/api/vidrec/school/0"
here = Path(__file__).parent
known = {}  # blob file name -> slug already used for transcripts
for line in (here / "list.txt").read_text().splitlines():
    if "|" in line:
        slug, f = line.split("|", 1)
        known[unquote(f)] = slug

recs = json.load(urllib.request.urlopen(API, timeout=60))
by_file, videos, work = {}, {}, []
for r in sorted(recs, key=lambda r: r["id"]):
    path = unquote(urlparse(r["url"]).path)
    fname = path.split("/")[-1]
    slug = known.get(fname) or by_file.get(path)
    if not slug:
        base = re.sub(r"[^a-z0-9]+", "_", (r.get("title") or fname).lower()).strip("_")[:40]
        slug = f"{base}_{r['id']}"
    if path not in by_file:
        by_file[path] = slug
        work.append(f"{slug}|{r['url']}")
    videos[r["id"]] = {"slug": slug, "title": (r.get("title") or "").strip(), "course": r.get("schoolid"), "file": fname}

(here / "videos.json").write_text(json.dumps(videos, indent=1, ensure_ascii=False) + "\n")
Path(sys.argv[1]).write_text("\n".join(work) + "\n")
done = sum((here / f"{w.split('|')[0]}.txt").exists() for w in work)
print(f"{len(recs)} records, {len(work)} distinct videos, {done} already transcribed")
