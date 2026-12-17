"""Score every candidate recording and find the best loopable window in each.

For each sound in brief.json:
  - shortlist candidates by metadata (downloads, rating, words that match),
  - download the HQ preview (first few minutes is plenty),
  - CLAP zero-shot: per 10 s window, the probability the audio is the wanted
    description rather than any of the unwanted ones,
  - measure loudness steadiness, silence, clipping,
  - slide a loop-length window and score: on-target, steady (where the brief
    asks for it), clean, and a seam whose two sides sound alike.

Writes analysis.json and prints a ranked report.
"""
import json, math, re, subprocess, sys, pathlib, time
import numpy as np, requests, torch
import concurrent.futures as cf
from transformers import ClapModel, ClapProcessor

ROOT = pathlib.Path(__file__).parent
AUD = ROOT / "audio"; AUD.mkdir(exist_ok=True)
brief = json.loads((ROOT / "brief.json").read_text(encoding="utf8"))
cands = json.loads((ROOT / "candidates.json").read_text(encoding="utf8"))
OUT = ROOT / "analysis.json"
done = json.loads(OUT.read_text(encoding="utf8")) if OUT.exists() else {}
SR = 48000
dev = "cuda" if torch.cuda.is_available() else "cpu"
model = ClapModel.from_pretrained("laion/larger_clap_general").to(dev).eval()
proc = ClapProcessor.from_pretrained("laion/larger_clap_general")

BAD_WORDS = {"music", "song", "voice", "talking", "speech", "loop", "remix", "synth", "edit", "processed",
             "reversed", "glitch", "drone", "beat", "game"}

def meta_score(c, spec):
    words = set(re.findall(r"[a-z]+", (c["title"] + " " + " ".join(c["tags"])).lower()))
    want = set(re.findall(r"[a-z]+", " ".join(spec["q"]).lower())) - {"the", "of", "in", "on", "a"}
    bad = BAD_WORDS - want
    if spec.get("allow_music"): bad -= {"music", "song", "loop"}
    if spec.get("allow_voices"): bad -= {"voice", "talking", "speech"}
    s = math.log10(c["downloads"] + 10) + 0.4 * len(words & want) - 1.0 * len(words & bad)
    if c.get("rating") and c.get("ratings", 0) >= 3: s += (c["rating"] - 3.5) * 0.5
    return s

def fetch(c):
    """The low-quality preview, first ~3 minutes: plenty to judge content and
    find a window. The CDN allows ~75 KB/s per connection, so these are fetched
    six at a time; high quality is fetched later, for the winners only."""
    f = AUD / f"{c['id']}.ogg"                          # an earlier HQ download
    if f.exists() and f.stat().st_size > 10000: return f
    f = AUD / f"{c['id']}.lq.mp3"
    if not f.exists() or f.stat().st_size < 10000:
        r = None
        for attempt in range(3):
            try:
                r = requests.get(c["ogg"].replace("-hq.ogg", "-lq.mp3"),
                                 headers={"Range": "bytes=0-1600000", "User-Agent": "murmur-sound-sourcing/1.0"}, timeout=180)
            except requests.RequestException:
                r = None
            if r is not None and r.status_code in (200, 206): break
            # The CDN said no: back right off rather than push.
            time.sleep(60 * (attempt + 1))
        if r is None or r.status_code not in (200, 206): return None
        f.write_bytes(r.content)
    return f

def decode(f, seconds=190):
    p = subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-t", str(seconds), "-ac", "2", "-ar", str(SR),
                        "-f", "f32le", "-"], capture_output=True)
    x = np.frombuffer(p.stdout, dtype=np.float32)
    return x.reshape(-1, 2) if x.size else None

def feats(o):
    """transformers 5 returns an output object; the projected embedding is its pooler_output."""
    return o if torch.is_tensor(o) else o.pooler_output

@torch.no_grad()
def text_emb(texts):
    t = proc(text=texts, return_tensors="pt", padding=True).to(dev)
    e = feats(model.get_text_features(**t))
    return torch.nn.functional.normalize(e, dim=-1)

@torch.no_grad()
def window_probs(mono, pos_neg):
    win, hop = 10 * SR, 5 * SR
    starts = list(range(0, max(1, len(mono) - win + 1), hop))
    clips = [mono[s:s + win] for s in starts]
    embs = []
    for i in range(0, len(clips), 16):
        a = proc(audio=clips[i:i + 16], sampling_rate=SR, return_tensors="pt").to(dev)
        embs.append(torch.nn.functional.normalize(feats(model.get_audio_features(**a)), dim=-1))
    A = torch.cat(embs)
    cos = A @ pos_neg.T
    p = (model.logit_scale_a.exp() * cos).softmax(-1)
    return np.array(starts) / SR, p[:, 0].cpu().numpy(), p[:, 1:].cpu().numpy(), cos[:, 0].cpu().numpy()

def mel_profile(x):
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    bands = np.logspace(np.log10(40), np.log10(16000), 24)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.array([20 * np.log10(spec[(f >= lo) & (f < hi)].mean() + 1e-9) for lo, hi in zip(bands[:-1], bands[1:])])

def analyse(key):
    spec = brief["sounds"][key]
    L, XF = spec["loop"], 4
    neg = list(spec["neg"])
    for n in brief["_neg_common"]:
        if n in neg or n in spec.get("skip_common", []): continue
        if spec.get("allow_voices") and n == "people talking": continue
        if spec.get("allow_music") and n == "music": continue
        neg.append(n)
    T = text_emb([spec["pos"]] + neg)
    ok = [c for c in cands.get(key, []) if c["id"] not in spec.get("exclude", [])]
    forced = [c for c in ok if c["id"] in spec.get("include", [])]
    pool = forced + [c for c in sorted(ok, key=lambda c: -meta_score(c, spec)) if c not in forced][:6 - len(forced) if len(forced) < 6 else 0]
    rows = []
    pool = [c for c in pool if c["duration"] >= L + XF + 1]
    with cf.ThreadPoolExecutor(2) as ex:
        files = dict(zip([c["id"] for c in pool], ex.map(fetch, pool)))
    for c in pool:
        f = files[c["id"]]
        x = decode(f) if f else None
        if x is None or len(x) < (L + XF) * SR: continue
        mono = x.mean(1)
        t, ppos, pneg, cpos = window_probs(mono, T)
        # 1 s loudness frames
        fr = mono[: len(mono) // SR * SR].reshape(-1, SR)
        db = 10 * np.log10((fr ** 2).mean(1) + 1e-12)
        clip = float((np.abs(x) > 0.99).mean())
        best = None
        for s0 in range(0, len(db) - (L + XF) + 1, 2):
            w = (t >= s0) & (t + 10 <= s0 + L + XF)
            if not w.any(): continue
            on = float(ppos[w].mean()); worst = float(ppos[w].min()); fit = float(cpos[w].mean())
            d = db[s0:s0 + L + XF]
            steady = float(np.std(d))
            silent = float((d < -60).mean())
            a = mono[s0 * SR: (s0 + XF) * SR]; b = mono[(s0 + L) * SR: (s0 + L + XF) * SR]
            seam = float(np.abs(mel_profile(a) - mel_profile(b)).mean()) + abs(db[s0:s0 + XF].mean() - db[s0 + L:s0 + L + XF].mean())
            score = on + 0.3 * worst + 2 * fit - spec["steady"] * 0.04 * steady - 2 * silent - 0.03 * seam - 50 * clip
            if not best or score > best["score"]:
                top_neg = neg[int(pneg[w].mean(0).argmax())]
                best = dict(score=round(score, 3), start=s0, on=round(on, 3), fit=round(fit, 3), worst=round(worst, 3),
                            steady_db=round(steady, 2), seam=round(seam, 2), silent=round(silent, 3),
                            level_db=round(float(d.mean()), 1), top_unwanted=top_neg,
                            top_unwanted_p=round(float(pneg[w].mean(0).max()), 3))
        if best:
            rows.append({**{k: c[k] for k in ("id", "user", "title", "duration", "url", "downloads", "rating")},
                         "clip": round(clip, 5), **best})
    rows.sort(key=lambda r: -r["score"])
    return rows

keys = sys.argv[1:] or list(brief["sounds"])
for key in keys:
    if key in done and done[key] and not "--redo" in sys.argv: continue
    if key.startswith("--"): continue
    if key not in cands: print(key, "no candidates yet"); continue
    rows = analyse(key)
    done[key] = rows
    OUT.write_text(json.dumps(done, indent=1, ensure_ascii=False, default=float), encoding="utf8")
    print(f"\n## {key}  ({brief['sounds'][key]['pos']})", flush=True)
    for r in rows[:4]:
        print(f"  {r['score']:+.2f} fit={r['fit']:.2f} on={r['on']:.2f} worst={r['worst']:.2f} steady={r['steady_db']:4.1f}dB seam={r['seam']:4.1f} "
              f"@{r['start']}s  #{r['id']} {r['title'][:38]!r} dl={r['downloads']} | unwanted: {r['top_unwanted']} {r['top_unwanted_p']:.2f}", flush=True)
