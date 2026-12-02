"""Read-only source comparison. Run with Python 3.10+, PyAV and one approved pack argument."""
import argparse
import base64
from fractions import Fraction
from io import BytesIO
import json
import math
from pathlib import Path

import av


def pick(obj, fields):
    return {key: obj[key] for key in fields.split()}


def approved_readings(pack):
    result = pick(pack, "version corner gates landmark")
    result["stations"] = [pick(s, "name kind role") for s in pack["stations"]]
    result["drivers"] = []
    for driver in pack["drivers"]:
        row = pick(driver, "id start step times wheel crop quality contact")
        row["label"] = row["id"]
        row["apron"] = None if driver["apron"] is None else pick(driver["apron"], "enter leave")
        row["readings"] = []
        for r in driver["readings"]:
            reading = pick(r, "band view note")
            for key in ("crop", "focus"):
                if key in r:
                    reading[key] = r[key]
            if "drawing" in r:
                reading["drawing"] = pick(r["drawing"], "shoulder paint pickRadius")
            row["readings"].append(reading)
        result["drivers"].append(row)
    return result


def check(ok, message):
    if not ok:
        raise ValueError(message)


def marked_crops(d):
    result = {}

    def add(stamp, rect):
        frame = (stamp - d["start"]) * 60000 / 1001
        check(abs(frame - round(frame)) < .0001, "annotation falls off the native frame grid")
        result.setdefault(round(frame), set()).add(tuple(rect))

    add(d["wheel"], d["crop"])
    for r in d["readings"]:
        for t in [r["view"], *(r["band"] or [])]:
            add(t, r.get("crop", d["crop"]))
    if d["apron"]:
        for band in d["apron"].values():
            for t in band:
                add(t, d["crop"])
    return result


def crop_luma(frame, rect):
    plane = frame.planes[0]
    x, y, w, h = rect
    left, top = math.floor(x * frame.width), math.floor(y * frame.height)
    right, bottom = math.ceil((x+w) * frame.width), math.ceil((y+h) * frame.height)
    buf = memoryview(plane)
    return b"".join(buf[j*plane.line_size+left:j*plane.line_size+right] for j in range(top, bottom))


def mse(a, b):
    return sum((x-y)**2 for x, y in zip(a, b, strict=True)) / len(a)


def compare(source, public, driver):
    a, b = source.streams.video[0], public.streams.video[0]
    check(len(public.streams) == 1 and b.codec_context.name == "h264", "expected video-only AVC")
    check(a.average_rate == b.average_rate == Fraction(60000, 1001), "unexpected frame rate")
    check(a.time_base == b.time_base == Fraction(1, 60000), "unexpected track timescale")
    check(a.start_time == b.start_time == 0 and a.duration == b.duration, "clip clock changed")
    check(a.sample_aspect_ratio == b.sample_aspect_ratio == 1, "pixel aspect ratio changed")
    marks, refs, samples = marked_crops(driver), {}, {}
    count = 0
    for n, (sf, pf) in enumerate(zip(source.decode(a), public.decode(b), strict=True)):
        count += 1
        check(sf.pts == pf.pts == n*1001 and sf.duration == pf.duration == 1001, "frame clock changed")
        check((sf.width, sf.height) == (pf.width, pf.height) == (960, 540), "dimensions changed")
        check(sf.format.name == pf.format.name and sf.color_range == pf.color_range
              and sf.colorspace == pf.colorspace and not list(pf.side_data), "pixel format or side data")
        for offset in (-1, 0, 1):
            for rect in marks.get(n-offset, ()):
                refs[n-offset, rect, offset] = crop_luma(sf, rect)
                if not offset:
                    samples[n, rect] = crop_luma(pf, rect)
    check(count == a.frames == b.frames and b.duration == count*1001, "frame count mismatch")
    check(len(samples) == sum(map(len, marks.values())), "missing annotation")
    peak_error = 0
    for (n, rect), pixels in samples.items():
        error = mse(pixels, refs[n, rect, 0])
        adjacent = [mse(pixels, refs[n, rect, j]) for j in (-1, 1) if (n, rect, j) in refs]
        check(error < min(adjacent), f"wrong source frame for crop at frame {n}")
        peak_error = max(peak_error, error)
    psnr = 10 * math.log10(255**2 / peak_error) if peak_error else math.inf
    check(psnr >= 40, "marked crop fidelity below 40 dB luma PSNR")
    print(f"{driver['id']}: {count} frames, {len(samples)} marked crops, minimum luma PSNR {psnr:.2f} dB")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("pack", type=Path)
    args.add_argument("--demo", type=Path, default=Path(__file__).resolve().parents[1] / "public/demo")
    options = args.parse_args()
    pack = json.loads(options.pack.read_bytes())
    actual = json.loads((options.demo / "wheel-v1/study.json").read_bytes())
    check(actual == approved_readings(pack), "public readings differ from the field allowlist")
    check([d["id"] for d in actual["drivers"]] == list("ABC"), "unexpected driver set")
    for d in pack["drivers"]:
        clip = options.demo / "video" / f"wheel-{d['id'].lower()}-v1.mp4"
        data = BytesIO(base64.b64decode(d["media"], validate=True))
        with av.open(data) as source, av.open(str(clip)) as public:
            compare(source, public, d)


if __name__ == "__main__":
    main()
