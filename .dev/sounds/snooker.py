"""Which shipped file, and where, sounds like snooker/pool balls?"""
import json, pathlib, subprocess, sys
import numpy as np, torch
from transformers import ClapModel, ClapProcessor
ROOT = pathlib.Path(__file__).parent; APP = ROOT.parent.parent
render = json.loads((ROOT / "render.json").read_text(encoding="utf8"))
dev = "cuda"; SR = 48000
model = ClapModel.from_pretrained("laion/larger_clap_general").to(dev).eval()
proc = ClapProcessor.from_pretrained("laion/larger_clap_general")
feats = lambda o: o if torch.is_tensor(o) else o.pooler_output
labels = ["billiard balls clacking on a snooker table", "an indoor swimming pool with water splashing",
          "a changing room with lockers and hair dryers", "a gym with metal weights clanking",
          "people talking in a large echoing hall"]
with torch.no_grad():
    t = proc(text=labels, return_tensors="pt", padding=True).to(dev)
    T = torch.nn.functional.normalize(feats(model.get_text_features(**t)), dim=-1)
    for key in sys.argv[1:]:
        x = subprocess.run(["ffmpeg","-v","error","-i",str(APP/"sounds"/render[key]["file"]),"-ac","1","-ar",str(SR),"-f","f32le","-"],capture_output=True).stdout
        m = np.frombuffer(x, dtype=np.float32)
        clips = [m[s:s+5*SR] for s in range(0, len(m)-5*SR, 5*SR)]
        a = proc(audio=clips, sampling_rate=SR, return_tensors="pt").to(dev)
        A = torch.nn.functional.normalize(feats(model.get_audio_features(**a)), dim=-1)
        p = (model.logit_scale_a.exp() * A @ T.T).softmax(-1).cpu().numpy()
        print(f"\n{key}: mean " + "  ".join(f"{l.split()[0]}..={v:.2f}" for l, v in zip(labels, p.mean(0))))
        hits = [(i*5, round(float(p[i,0]),2)) for i in range(len(p)) if p[i,0] > 0.3]
        print("  snooker-like 5 s windows (s, p):", hits or "none")
