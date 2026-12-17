#!/usr/bin/env python3
"""Check each Freesound sound's licence on its own page. Usage: fs_verify.py id ..."""
import re, sys, urllib.request, html
for sid in sys.argv[1:]:
    url = f"https://freesound.org/s/{sid}/"
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30)
        h = r.read().decode("utf8", "replace")
    except Exception as e:
        print(sid, "ERR", e); continue
    lic = re.findall(r'href="(https?://creativecommons.org/[^"]+)"', h)
    title = html.unescape((re.search(r'<title>(.*?)</title>', h, re.S) or [None, "?"])[1].strip()).replace("Freesound - ", "")
    mp3 = (re.search(r'data-mp3="([^"]+)"', h) or [None, ""])[1]
    print(f"{sid}\t{sorted(set(lic))}\t{title}\t{r.geturl()}\t{mp3}")
