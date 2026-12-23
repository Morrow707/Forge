"""Score a detector on the held-back plate outlines.

    python score_heldout.py WEIGHTS.pt CLIPS_DIR [--size 640]

CLIPS_DIR holds the saved clips as <entryId>.mp4 (pulled with the own-clip reader; never commit
them). For every held-back frame it reads the frame, runs the detector, matches each outlined bar
plate to the detector's best plate box (IoU 0.5) and prints, per filming day: how many plates were
found, and the detector's box height over the outline's height (median and spread). The plate
ruler measures the bar by that height, so 1.000 with a small spread is the goal; "found" is how
often the plate can be followed at all.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from ultralytics import YOLO

HERE = Path(__file__).parent
MATCH_IOU = 0.5
MIN_CONFIDENCE = 0.25
WIDTH, HEIGHT = 720, 1280


def iou(a, b):
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x2 - x1) * max(0, y2 - y1)
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


def frame(clip: Path, index: int):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(clip), "-vf", f"select=eq(n\\,{index})", "-vsync", "0",
         "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw[: WIDTH * HEIGHT * 3], np.uint8).reshape(HEIGHT, WIDTH, 3)


def main():
    weights, clips = sys.argv[1], Path(sys.argv[2])
    size = int(sys.argv[sys.argv.index("--size") + 1]) if "--size" in sys.argv else 640
    model = YOLO(weights)
    held = json.loads((HERE / "plates-2026-12-17-18.json").read_text())["frames"]
    days = {"2026-12-17 squat": range(240104, 240109), "2026-12-18 bench": range(241759, 241764)}
    for day, ids in days.items():
        ratios, total = [], 0
        for entry in (e for e in held if e["entryId"] in ids):
            result = model.predict(frame(clips / f"{entry['entryId']}.mp4", entry["frame"]), imgsz=size,
                                   conf=MIN_CONFIDENCE, verbose=False)[0]
            found = [[float(v) for v in b.xyxy[0]] for b in result.boxes if model.names[int(b.cls)] == "plate"]
            for truth in entry["plates"]:
                total += 1
                best = max(found, key=lambda p: iou(p, truth), default=None)
                if best is not None and iou(best, truth) >= MATCH_IOU:
                    ratios.append((best[3] - best[1]) / (truth[3] - truth[1]))
        r = np.array(ratios)
        med = float(np.median(r)) if len(r) else float("nan")
        mad = float(np.median(np.abs(r - med))) if len(r) else float("nan")
        print(f"{day}: found {len(r)}/{total}, box height / outline height median {med:.3f}, spread {mad:.3f}")


if __name__ == "__main__":
    main()
