"""Create the asset pack from a MATLAB mesh and the already published S1 excerpt.

The mesh argument is geometry only; the reference video is NOT an input.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.io import loadmat

root = Path(__file__).resolve().parents[1]
out = root / "public/ghost"
out.mkdir(exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument("mesh", type=Path)
mesh = loadmat(parser.parse_args().mesh, variable_names=["vertices", "colors", "faces"])
v, f, c = (mesh[k] for k in ("vertices", "faces", "colors"))
assert f.shape == c.shape and f.min() == 0 and f.max() < len(v)
# A fixed little-endian record: three signed XYZ vertices (mm), then RGB.
v = v.copy()
v[:, 0] += 525
v[:, 2] -= v[:, 2].min()
assert np.isfinite(v).all() and np.max(np.abs(v)) < 32768
rec = np.empty((len(f), 21), dtype=np.uint8)
rec[:, :18] = np.ascontiguousarray(np.round(v[f]).astype("<i2")).view(np.uint8).reshape(-1, 18)
rec[:, 18:] = c
(out / "kr2-mesh.bin").write_bytes(rec.tobytes())
load = lambda name: json.loads((root / "public/demo" / name).read_text())
a = load("reviewed-real-session.json")["analysis"]
s = load("coach-evidence.json")["sections"][0]
assert s["id"] in ("sector_1", "sector-1") or s["name"] == "Sector 1"
series = []
for n, key in [(4, "target"), (5, "reference")]:
    clip = next(x for x in a["video_review"]["clips"] if x["lap"] == n and x["sector_id"] == "sector_1")
    reg = next(x["registration"] for x in s["result"]["laps"] if x["lap"] == n)
    assert not clip["gps_warning"] and n not in s["gps_flagged_laps"] and reg["status"] == "accepted"
    assert a["track"][key + "_lap"] == n
    dx, dy = reg["translation_m"]
    rows = []
    for p in a["track"][key]:
        t = p["session_time_s"] - clip["telemetry_start_s"]
        if -.6 < t < clip["duration_s"] + .6:
            rows.append(dict(t=t, x=p["local_x_m"]+dx, y=p["local_y_m"]+dy,
                             speed=p["speed"], rpm=p["rpm"], valid=True))
    series.append(rows)
(out / "s1.json").write_text(json.dumps(dict(
    traces=series, source="published registered AiM S1 excerpt L4/L5",
    manualUncertainty=a["video_review"]["anchor_uncertainty_s"],
    url="/demo/video/sector-1-lap-4.mp4",duration=clip["duration_s"]), separators=(",", ":"),allow_nan=False))
