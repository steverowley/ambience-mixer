"""Final check on the shipped files: does each one still sound like what it is
named, against everything it must not be? Scored on the files in sounds/."""
import json, pathlib, subprocess, sys
import numpy as np, torch
from transformers import ClapModel, ClapProcessor

ROOT = pathlib.Path(__file__).parent
APP = ROOT.parent.parent
brief = json.loads((ROOT / "brief.json").read_text(encoding="utf8"))
render = json.loads((ROOT / "render.json").read_text(encoding="utf8"))
dev = "cuda" if torch.cuda.is_available() else "cpu"
model = ClapModel.from_pretrained("laion/larger_clap_general").to(dev).eval()
proc = ClapProcessor.from_pretrained("laion/larger_clap_general")
feats = lambda o: o if torch.is_tensor(o) else o.pooler_output
SR = 48000

@torch.no_grad()
def check(key):
    spec = brief["sounds"][key]
    neg = [n for n in spec["neg"] + brief["_neg_common"]
           if not (spec.get("allow_voices") and n == "people talking")
           and not (spec.get("allow_music") and n == "music")
           and n not in spec.get("skip_common", [])]
    neg = list(dict.fromkeys(neg))
    f = APP / "sounds" / render[key]["file"]
    x = subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                       capture_output=True).stdout
    m = np.frombuffer(x, dtype=np.float32)
    clips = [m[s:s + 10 * SR] for s in range(0, len(m) - 10 * SR, 10 * SR)]
    t = proc(text=[spec["pos"]] + neg, return_tensors="pt", padding=True).to(dev)
    T = torch.nn.functional.normalize(feats(model.get_text_features(**t)), dim=-1)
    a = proc(audio=clips, sampling_rate=SR, return_tensors="pt").to(dev)
    A = torch.nn.functional.normalize(feats(model.get_audio_features(**a)), dim=-1)
    p = (model.logit_scale_a.exp() * A @ T.T).softmax(-1).cpu().numpy()
    worst_neg = neg[int(p[:, 1:].mean(0).argmax())]
    return float(p[:, 0].mean()), float(p[:, 0].min()), worst_neg, float(p[:, 1:].mean(0).max())

bad = 0
for key in sorted(render):
    on, low, wn, wp = check(key)
    flag = "OK " if on >= 0.6 and low >= 0.2 else "LOOK"
    bad += flag != "OK "
    print(f"{flag} {key:15s} on-target {on:.2f} (lowest 10 s: {low:.2f})  most-like unwanted: {wn} {wp:.2f}", flush=True)
print(f"\n{len(render) - bad}/{len(render)} clear")
