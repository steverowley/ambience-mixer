"""Turn each chosen window into a seamless, level-matched loop file.

picks.json: {key: {"id": 495399, "start": 26}}   (loop length comes from brief.json)

Per sound:
  1. decode the source at 48 kHz stereo,
  2. fine-tune the loop length (+-2 s) so the material after the loop point
     matches the start in rhythm (a clock or rail joints stay in step),
  3. equal-power crossfade the tail into the head (uncorrelated textures keep
     their level through the blend),
  4. pad each end with PAD s of the loop's own continuation, so a decoder's
     priming or padding can never land inside the loop,
  5. normalise to TARGET LUFS, true peak under -1 dBTP,
  6. encode AAC-LC 96 kb/s .m4a, then decode it again and measure the seam.

Writes ../ambience-mixer/sounds/<key>.m4a and render.json (loop length per key).
"""
import json, subprocess, sys, pathlib, re, hashlib
import concurrent.futures as cf
import numpy as np, requests
from scipy.ndimage import minimum_filter1d, uniform_filter1d

ROOT = pathlib.Path(__file__).parent
DEST = ROOT.parent.parent / "sounds"; DEST.mkdir(exist_ok=True)
brief = json.loads((ROOT / "brief.json").read_text(encoding="utf8"))
picks = json.loads((ROOT / "picks.json").read_text(encoding="utf8"))
RJ = ROOT / "render.json"
out = json.loads(RJ.read_text(encoding="utf8")) if RJ.exists() else {}
SR, XF, PAD, TARGET = 48000, 4.0, 0.5, -24.0

def decode(f):
    p = subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True)
    return np.frombuffer(p.stdout, dtype=np.float32).reshape(-1, 2).copy()

def envelope(m):
    hop = SR // 100                                     # 10 ms frames
    n = len(m) // hop
    e = np.sqrt((m[: n * hop].reshape(n, hop) ** 2).mean(1) + 1e-12)
    d = np.maximum(0, np.diff(np.log(e)))               # onset strength
    return d - d.mean()

def best_length(x, s0, L):
    """The loop length near L whose continuation best matches the start."""
    m = x.mean(1); env = envelope(m)
    a0 = int(s0 * 100); n = int(XF * 100)
    head = env[a0:a0 + n]
    best, bestL = -9, L
    for dl in range(-200, 201):                           # +-2 s in 10 ms steps
        b0 = a0 + int(L * 100) + dl
        if b0 < 0 or b0 + n > len(env): continue
        tail = env[b0:b0 + n]
        c = float(np.dot(head, tail) / (np.linalg.norm(head) * np.linalg.norm(tail) + 1e-9))
        if c > best: best, bestL = c, L + dl / 100
    return bestL, best

CEIL = 10 ** (-1.0 / 20)     # -1 dBFS
MAX_LIMIT_DB = 9.0           # at most this much taken off the loudest peaks

def limit(y):
    """A lookahead peak limiter that treats the loop as a circle, so the
    gain it applies just before the loop point and just after it agree.
    Required gain per sample, a minimum over 20 ms (lookahead and hold),
    then a 10 ms average: every averaged value is at or below the required
    gain at that sample, so nothing overshoots the ceiling."""
    env = np.abs(y).max(1)
    need = np.minimum(1.0, CEIL / np.maximum(env, 1e-9))
    held = minimum_filter1d(need, size=960, mode="wrap")
    g = uniform_filter1d(held, size=480, mode="wrap")
    return y * g[:, None]

def loudness(x):
    p = subprocess.run(["ffmpeg", "-v", "info", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                        "-af", "ebur128=peak=true", "-f", "null", "-"], input=x.astype(np.float32).tobytes(), capture_output=True)
    t = p.stderr.decode("utf8", "replace")
    I = float(re.findall(r"I:\s+(-?[0-9.]+) LUFS", t)[-1])
    pk = float(re.findall(r"Peak:\s+(-?[0-9.inf]+) dBFS", t)[-1])
    return I, pk

SEAL = 0.05   # seconds; the app's sealLoop blends this much (index.html)

def seal(D, start, n, K):
    """Exactly what the app does after decoding: AAC does not keep the
    waveform, so the two encoded copies of the loop point differ, and jumping
    between them clicks. Blend the loop's last K samples into the pad's copy
    of the same moment, so the wrap lands on the stream it came from."""
    D = D.copy(); w = np.linspace(0, 1, K, endpoint=False)[:, None]
    D[start + n - K: start + n] = D[start + n - K: start + n] * (1 - w) + D[start - K: start] * w
    return D

def click(D, start, n):
    """How ordinary the step across the loop point is: the share (%) of the
    steps in the surrounding half second, inside the audio itself, that are
    at least as big. Above 1% means it is not an outlier: nothing to hear."""
    W = SR // 4
    seq = np.concatenate([D[start + n - W: start + n], D[start: start + W]]).mean(1)
    d2 = np.abs(np.diff(seq, 2))
    at = d2[W - 2: W].max()
    rest = np.concatenate([d2[: W - 4], d2[W + 2:]])
    return float(100 * (rest >= at).mean())

def seam_check(body):
    """Spectral jump at the wrap, as a z-score against the jumps everywhere else."""
    m = body.mean(1); fr = 2048
    wrapped = np.concatenate([m[-SR:], m[:SR]])
    def flux(sig):
        n = len(sig) // fr
        S = np.abs(np.fft.rfft(sig[: n * fr].reshape(n, fr) * np.hanning(fr), axis=1))
        S = np.log(S + 1e-6)
        return np.abs(np.diff(S, axis=0)).mean(1)
    base = flux(m)
    w = flux(wrapped)[len(flux(wrapped)) // 2 - 1: len(flux(wrapped)) // 2 + 1].max()
    return float((w - base.mean()) / (base.std() + 1e-9))

cands = json.loads((ROOT / "candidates.json").read_text(encoding="utf8"))
def hq(key):
    """The high-quality preview of a pick, as far as its window needs."""
    pk = picks[key]
    f = ROOT / "audio" / f"{pk['id']}.ogg"
    need = int((pk["start"] + brief["sounds"][key]["loop"] + XF + 8) * 24500) + 200000   # ~192 kb/s
    if f.exists():
        d = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
                           capture_output=True, text=True).stdout.strip()
        try:
            if float(d) >= pk["start"] + brief["sounds"][key]["loop"] + XF: return f
        except ValueError: pass
    c = next(c for lst in [cands.get(key, [])] + list(cands.values()) for c in lst if c["id"] == pk["id"])
    # Bit rates vary (mono, 320 kb/s...): fetch, check the length, fetch more if short.
    for mult in (1, 3, None):
        hdr = {"User-Agent": "murmur-sound-sourcing/1.0"}
        if mult: hdr["Range"] = f"bytes=0-{need * mult}"
        r = requests.get(c["ogg"], headers=hdr, timeout=900)
        r.raise_for_status(); f.write_bytes(r.content)
        d = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
                           capture_output=True, text=True).stdout.strip()
        try:
            if float(d) >= pk["start"] + brief["sounds"][key]["loop"] + XF: break
        except ValueError: pass
    return f

keys = [k for k in sys.argv[1:] if not k.startswith("--")] or list(picks)
with cf.ThreadPoolExecutor(2) as ex: list(ex.map(hq, keys))
def render_one(key):
    pk = picks[key]; spec = brief["sounds"][key]
    src = ROOT / "audio" / f"{pk['id']}.ogg"
    x = decode(src)
    s0, L0 = pk["start"], pk.get("loop", spec["loop"])
    if (s0 + L0 + XF + 2) * SR > len(x): s0 = max(0, len(x) / SR - L0 - XF - 2)
    L, corr = best_length(x, s0, L0)
    a, n, xf = int(s0 * SR), int(L * SR), int(XF * SR)
    seg = x[a: a + n + xf]
    body = seg[:n].copy()
    t = np.linspace(0, 1, xf, dtype=np.float32)[:, None]
    body[:xf] = seg[:xf] * np.sin(t * np.pi / 2) + seg[n:n + xf] * np.cos(t * np.pi / 2)
    I, peak = loudness(body)
    gain = 10 ** ((TARGET - I) / 20)
    # Crackle and thunder are all peaks: the limiter may take up to 9 dB off
    # them; beyond that the sound is left quieter rather than flattened.
    over = peak + 20 * np.log10(gain) - (-1.0)
    if over > MAX_LIMIT_DB: gain *= 10 ** (-(over - MAX_LIMIT_DB) / 20)
    body = limit(body * gain)
    # The limiter took some loudness with the peaks; one gentle correction.
    I2, _ = loudness(body)
    if I2 < TARGET - 0.5:
        body = limit(body * 10 ** ((TARGET - I2) / 20))
    p = int(PAD * SR)
    file = np.concatenate([body[-p:], body, body[:p]])
    tmp = DEST / f"{key}.tmp.m4a"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "-map_metadata", "-1",
                    "-fflags", "+bitexact", str(tmp)],
                   input=file.astype(np.float32).tobytes(), check=True)
    # The name carries a fingerprint of the content, so a cached copy can never be stale.
    digest = hashlib.sha1(tmp.read_bytes()).hexdigest()[:8]
    for old in DEST.glob(f"{key}.*.m4a"):
        if old != tmp: old.unlink()
    dst = DEST / f"{key}.{digest}.m4a"; tmp.rename(dst)
    back = decode(dst)
    # Whatever the decoder's offset, the loop lies inside [PAD, PAD+L] give or take a few ms.
    raw = click(back, p, n)
    sealed = click(seal(back, p, n, int(SEAL * SR)), p, n)
    I2, _ = loudness(back[p: p + n])
    out[key] = {"file": dst.name, "loop": round(L, 3), "pad": PAD, "id": pk["id"],
                "start": s0, "lufs": round(I2, 1), "click_raw": round(raw, 2), "click_sealed": round(sealed, 2), "rhythm_match": round(corr, 2),
                "bytes": dst.stat().st_size}
    RJ.write_text(json.dumps(out, indent=1), encoding="utf8")
    print(f"{key:15s} loop {L:6.2f}s  {I2:5.1f} LUFS  loop-point step beaten by {raw:5.1f}% raw -> {sealed:5.1f}% sealed  rhythm {corr:+.2f}  {dst.stat().st_size//1024} KB", flush=True)

for key in keys:
    try:
        render_one(key)
    except Exception as e:
        print(f"{key:15s} FAILED: {e}", flush=True)
