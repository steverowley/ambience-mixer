"""Search Freesound for every sound in brief.json, keep only CC0 recordings,
and record what each one claims to be. Licence is re-checked on the sound's
own page; the search filter is a convenience, not proof.

Writes candidates.json: {key: [ {id, user, title, duration, ogg, url, tags,
description, downloads, rating, licence}, ... ]}
"""
import json, re, time, html, sys, pathlib, urllib.parse
import requests

ROOT = pathlib.Path(__file__).parent
brief = json.loads((ROOT / "brief.json").read_text(encoding="utf8"))
OUT = ROOT / "candidates.json"
cands = json.loads(OUT.read_text(encoding="utf8")) if OUT.exists() else {}

S = requests.Session()
S.headers["User-Agent"] = "murmur-sound-sourcing/1.0 (personal ambience app; contact via github.com/steverowley)"
last = [0.0]
def get(url):
    wait = 1.1 - (time.time() - last[0])
    if wait > 0: time.sleep(wait)
    for attempt in range(4):
        try:
            r = S.get(url, timeout=30); last[0] = time.time()
            if r.status_code == 200: return r.text
            if r.status_code == 429: time.sleep(10 * (attempt + 1)); continue
            return None
        except requests.RequestException:
            time.sleep(3)
    return None

def search(q, min_dur):
    f = 'license:"Creative Commons 0" duration:[%d TO *]' % min_dur
    url = "https://freesound.org/search/?" + urllib.parse.urlencode({"q": q, "f": f})
    page = get(url) or ""
    out = []
    for block in page.split('data-sound-id="')[1:]:
        sid = block[:block.index('"')]
        def a(name):
            m = re.search(name + r'="([^"]*)"', block)
            return html.unescape(m.group(1)) if m else None
        mp3 = a("data-mp3")
        if not mp3: continue
        user = re.search(r'/people/([^/]+)/sounds/' + sid, block)
        out.append({"id": int(sid), "user": user.group(1) if user else None,
                    "title": a("data-title"), "duration": float(a("data-duration") or 0),
                    "ogg": mp3.replace("-lq.mp3", "-hq.ogg")})
    return out

def detail(c):
    url = "https://freesound.org/people/%s/sounds/%d/" % (c["user"], c["id"])
    page = get(url)
    if not page: return None
    c["url"] = url
    c["licence"] = "CC0" if "creativecommons.org/publicdomain/zero/1.0" in page else "OTHER"
    c["tags"] = sorted(set(t.lower() for t in re.findall(r'href="/browse/tags/([^"/]+)/"', page)))
    m = re.search(r'downloads="(\d+)"', page); c["downloads"] = int(m.group(1)) if m else 0
    m = re.search(r'(?s)id="soundDescriptionSection">(.*?)</div>', page)
    c["description"] = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", m.group(1))).split())[:500] if m else ""
    m = re.search(r'Average rating of ([0-9.]+)', page); c["rating"] = float(m.group(1)) if m else None
    m = re.search(r'(\d+) ratings?', page); c["ratings"] = int(m.group(1)) if m else 0
    return c

keys = sys.argv[1:] or list(brief["sounds"])
for key in keys:
    if key in cands and cands[key]: continue
    spec = brief["sounds"][key]
    seen = {}
    for q in spec["q"]:
        for c in search(q, max(30, spec["loop"] // 2))[:12]:
            seen.setdefault(c["id"], c)
    rows = []
    for c in seen.values():
        d = detail(c)
        if not d or d["licence"] != "CC0": continue
        words = set(re.findall(r"[a-z0-9-]+", (d["title"] + " " + " ".join(d["tags"])).lower()))
        if words & set(spec.get("exclude_words", [])): continue
        rows.append(d)
    rows.sort(key=lambda c: -c["downloads"])
    cands[key] = rows
    OUT.write_text(json.dumps(cands, indent=1, ensure_ascii=False), encoding="utf8")
    print(f"{key:15s} {len(rows):3d} CC0 candidates", flush=True)
