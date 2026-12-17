"""Publish rendered sounds into the app.

- Writes the SOUNDS table into index.html between /*SOUNDS*/ and /*/SOUNDS*/.
- Writes sounds/CREDITS.md: every file, its Freesound source, author, licence.
- Deletes files in sounds/ that the table no longer names.
"""
import json, pathlib, re

ROOT = pathlib.Path(__file__).parent
APP = ROOT.parent.parent
render = json.loads((ROOT / "render.json").read_text(encoding="utf8"))
cands = json.loads((ROOT / "candidates.json").read_text(encoding="utf8"))
brief = json.loads((ROOT / "brief.json").read_text(encoding="utf8"))

# The name a sound carries when it is added on its own (a room may name it
# differently for its own setting).
NAMES = {
 "pool": "the pool", "river_low": "a river underneath", "swim_hall": "the swimming hall",
 "locker_room": "the locker room", "showers": "showers", "rain_window": "rain on the window",
 "thunder": "distant thunder", "wind_trees": "wind in the trees", "clock": "a grandfather clock",
 "fire": "the fire", "blizzard": "a blizzard outside", "purr": "a purring cat", "cafe": "a busy café",
 "rain_steady": "steady rain", "piano": "a piano in the corner", "counter": "the counter",
 "carriage": "the carriage", "tracks": "the tracks", "birdsong": "birdsong", "forest_river": "a forest river",
 "morning_forest": "the morning forest", "deep_water": "deep water", "whales": "distant whales",
 "bubbles": "bubbles", "under_ice": "ice overhead", "tavern": "the tavern", "plates": "plates and glasses",
 "lute": "a band you can half hear", "engines": "the engines", "ship": "the ship around you",
 "bridge": "the bridge on night shift"}

def source(key, sid):
    """A pick may come from another sound's search (the pool hall is a pool recording)."""
    for lst in [cands.get(key, [])] + list(cands.values()):
        for c in lst:
            if c["id"] == sid: return c
    raise KeyError((key, sid))

table = {}
rows = []
for key in sorted(render):
    r = render[key]
    if not (APP / "sounds" / r["file"]).exists(): continue
    table[key] = {"f": r["file"], "loop": r["loop"], "n": NAMES[key]}
    c = source(key, r["id"])
    if c.get("licence") != "CC0": raise SystemExit(f"{key}: source #{c['id']} is not CC0")
    rows.append(f"| `{r['file']}` | {NAMES[key]} | [{c['title']}]({c['url']}) | {c['user']} | CC0 1.0 | "
                f"{r['start']}s, {r['loop']}s loop |")

lit = json.dumps(table, ensure_ascii=False, separators=(",", ":"))
html = (APP / "index.html").read_text(encoding="utf8")
new, k = re.subn(r"/\*SOUNDS\*/.*?/\*/SOUNDS\*/", lambda m: "/*SOUNDS*/" + lit + "/*/SOUNDS*/", html, flags=re.S)
assert k == 1, "SOUNDS marker not found exactly once"
(APP / "index.html").write_text(new, encoding="utf8", newline="\n")

(APP / "sounds" / "CREDITS.md").write_text(
    "# Sounds\n\n"
    "Every recording in this folder comes from [Freesound](https://freesound.org) and is released\n"
    "into the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).\n"
    "No credit is required; it is given anyway, with thanks.\n\n"
    "Each file is a window of the original, made into a seamless loop and level-matched.\n\n"
    "| File | Used as | Source | Recorded by | Licence | Window |\n|---|---|---|---|---|---|\n"
    + "\n".join(rows) + "\n", encoding="utf8", newline="\n")

named = {t["f"] for t in table.values()}
for f in (APP / "sounds").glob("*.m4a"):
    if f.name not in named: f.unlink(); print("removed", f.name)
print(f"published {len(table)} sounds, {sum((APP/'sounds'/t['f']).stat().st_size for t in table.values())//1024} KB")
