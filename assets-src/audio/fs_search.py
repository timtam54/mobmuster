#!/usr/bin/env python3
"""Search Freesound for CC0 sounds (scrapes the public search page; no login).
Usage: fs_search.py "cow moo" [more queries...]   -> id, user, duration, downloads, title"""
import re, sys, urllib.parse, urllib.request, html

def search(q):
    url = "https://freesound.org/search/?" + urllib.parse.urlencode({"q": q, "f": 'license:"Creative Commons 0"', "s": "Downloads (most first)"})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    h = urllib.request.urlopen(req, timeout=30).read().decode("utf8", "replace")
    out = []
    for m in re.finditer(r'class="bw-player"(.*?)tabindex', h, re.S):
        b = m.group(1)
        g = lambda k: (re.search(k + r'="([^"]*)"', b) or [None, ""])[1]
        out.append((g("data-sound-id"), g("data-username"), float(g("data-duration") or 0), g("data-num-downloads"), html.unescape(g("data-title")), g("data-mp3")))
    return out

for q in sys.argv[1:]:
    print("==", q)
    for r in search(q):
        print(f"{r[0]:>7} {r[1][:18]:18} {r[2]:7.1f}s dl={r[3]:>6} {r[4][:60]}  {r[5]}")
