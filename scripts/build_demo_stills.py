"""Extract gate-matched stills from the approved 30 fps public excerpts only."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "public/demo"


def build(ffmpeg):
    src = (DEMO / "reviewed-real-session.json").read_bytes()
    study = json.loads(src)
    evidence = json.loads((DEMO / "coach-evidence.json").read_text())
    if (study["provenance"]["publication_permission"] != "confirmed" or
            evidence["source_sha256"] != hashlib.sha256(src).hexdigest()):
        raise ValueError("Public review identity mismatch")
    clips = study["analysis"]["video_review"]["clips"]
    out = DEMO / "stills"
    out.mkdir(exist_ok=True)
    records, clip_hashes = [], {}
    for section in evidence["sections"]:
        for row in section["result"]["laps"]:
            lap, sector = row["lap"], section["id"]
            clip, = [c for c in clips if c["sector_id"] == sector and c["lap"] == lap]
            profile = row["spatial_profile"]
            if (clip["gps_warning"] or lap in section["gps_flagged_laps"] or row["status"] != "candidate" or
                    not row["quality"]["analysis_eligible"] or row.get("registration", {}).get("status") != "accepted" or
                    profile.get("status") != "available" or profile.get("method") != "shared_directed_spatial_gates"):
                continue
            url = clip["url"]
            if not re.fullmatch(r"/demo/video/sector-[123]-lap-[456]\.mp4", url):
                raise ValueError("Not an approved public excerpt")
            video = ROOT / "public" / url.lstrip("/")
            clip_hashes[url] = hashlib.sha256(video.read_bytes()).hexdigest()
            points = profile["points"]
            for phase, idx in [("entry", 0), ("middle", len(points)//2), ("exit", len(points)-1)]:
                point = points[idx]
                target = point["session_time_s"] - clip["telemetry_start_s"]
                if not 0 <= target < clip["duration_s"]:
                    raise ValueError("Gate outside excerpt")
                n = round(target*30)
                name = f"{Path(url).stem}-{phase}.jpg"
                run = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-y", "-i", str(video),
                                      "-map_metadata", "-1", "-an", "-vf", f"select=eq(n\\,{n}),showinfo",
                                      "-frames:v", "1", "-q:v", "2", str(out/name)], capture_output=True, text=True, check=True)
                pts = re.search(r"\bn:\s*0\s+pts:\s*\d+\s+pts_time:([\d.]+)", run.stderr)
                if not pts or abs(float(pts[1])-target) > 1/60+.00001 or not (out/name).stat().st_size:
                    raise ValueError("No matching video frame")
                records.append(dict(sector=sector,lap=lap,phase=phase,index=idx,metres=point["distance_m"],
                                    clip=url,pts=float(pts[1]),src="/demo/stills/"+name))
    (ROOT/"frontend/lib/publishedStillIndex.json").write_text(json.dumps(dict(
        source=evidence["source_sha256"], clip_hashes=clip_hashes, frames=records), indent=2)+"\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--ffmpeg", default="ffmpeg")
    build(p.parse_args().ffmpeg)
