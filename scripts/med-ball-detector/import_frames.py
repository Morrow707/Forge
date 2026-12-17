#!/usr/bin/env python3
"""Brings a "Detector training frames" download (More -> Detector training) into the training data.

    python3 import_frames.py forge-detector-frames-set3.zip [more.zip ...]

THE FRAMES SHOW A PERSON, SO THEY NEVER GO INTO THIS PUBLIC REPOSITORY. They land in
training-data/med-ball/own-frames/ (git-ignored): own-frames/raw/<name>.jpg and
own-frames/labels/<name>.json, the same label format as training-data/med-ball/labels/.
Only Scott's own filmed sets are imported (the training page lists research-consenting adults only,
and nothing of an athlete's or a minor's goes to Roboflow).

EVERY IMPORTED FRAME STARTS "reviewed": false AND prepare_dataset.py LEAVES IT OUT UNTIL A PERSON
MARKS IT TRUE. A "sure frame" carries ONE box -- the object the detector was 90% sure of -- and the
other plates, bars and dumbbells in the picture are unlabelled. Training on that as it stands would
teach the model that every other plate in the frame is background, which is the opposite of the
point. So a person draws the rest (Roboflow, the "Forge Equipment Detector" project), then sets
"reviewed": true. A plain "Pull frames" frame has no box at all and needs every box drawn.

ONE CLIP IS ONE VIDEO FOR THE HELD-OUT SPLIT. Frames are named CLIP_<8 hex>_<n> where the hex is a
hash of the clip's own prefix (exercise-date-setN), so every frame of a clip lands on the same side
of prepare_dataset.py's per-video split (video_of reads the CLIP_ prefix).
"""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

DETECTOR_DIR = Path(__file__).resolve().parent
REPO_ROOT = DETECTOR_DIR.parent.parent
OWN_DIR = REPO_ROOT / "training-data" / "med-ball" / "own-frames"
CLASS_NAMES = ["med_ball", "plate", "baseball", "golf_ball", "tennis_ball", "kettlebell", "dumbbell", "barbell"]


def clip_key(frame_name: str) -> str:
    """The clip prefix the page wrote before `_t<ms>.jpg`: exercise-date-setN, with -sure dropped so a
    clip's sure frames and its plain frames are one video."""
    stem = Path(frame_name).stem
    prefix = stem.rsplit("_t", 1)[0]
    return prefix[: -len("-sure")] if prefix.endswith("-sure") else prefix


def boxes_from_yolo(text: str) -> list[dict]:
    boxes = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) != 5:
            continue
        idx = int(parts[0])
        if not 0 <= idx < len(CLASS_NAMES):
            continue
        cx, cy, w, h = (float(p) for p in parts[1:])
        boxes.append({"class": CLASS_NAMES[idx], "x_center": cx, "y_center": cy, "width": w, "height": h})
    return boxes


def import_zip(path: Path) -> tuple[int, int]:
    (OWN_DIR / "raw").mkdir(parents=True, exist_ok=True)
    (OWN_DIR / "labels").mkdir(parents=True, exist_ok=True)
    added = skipped = 0
    with zipfile.ZipFile(path) as zf:
        names = set(zf.namelist())
        manifest = json.loads(zf.read("frames.json")) if "frames.json" in names else {}
        at_by_name = {f.get("name"): f.get("atSeconds") for f in manifest.get("frames", [])}
        for name in sorted(n for n in names if n.lower().endswith(".jpg")):
            # A zip entry name is data: keep only its last part, never a path.
            base = Path(name).name
            key = clip_key(base)
            clip_hex = hashlib.sha256(key.encode("utf-8")).hexdigest()[:8]
            ms = Path(base).stem.rsplit("_t", 1)[-1]
            out_stem = f"CLIP_{clip_hex}_{ms if ms.isdigit() else hashlib.sha256(base.encode()).hexdigest()[:6]}"
            dest_img = OWN_DIR / "raw" / f"{out_stem}.jpg"
            dest_label = OWN_DIR / "labels" / f"{out_stem}.json"
            if dest_label.exists():
                skipped += 1
                continue
            dest_img.write_bytes(zf.read(name))
            txt_name = name[: -len(".jpg")] + ".txt"
            boxes = boxes_from_yolo(zf.read(txt_name).decode("utf-8")) if txt_name in names else []
            dest_label.write_text(
                json.dumps(
                    {
                        "image": dest_img.name,
                        "boxes": boxes,
                        "reviewed": False,
                        "source": {
                            "clip": key,
                            "atSeconds": at_by_name.get(base),
                            "sureFrame": base.rsplit("_t", 1)[0].endswith("-sure"),
                            "exerciseName": manifest.get("exerciseName"),
                            "date": manifest.get("date"),
                            "setNumber": manifest.get("setNumber"),
                        },
                    },
                    indent=1,
                )
                + "\n",
                encoding="utf-8",
            )
            added += 1
    return added, skipped


def main() -> None:
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    total_added = 0
    for arg in sys.argv[1:]:
        added, skipped = import_zip(Path(arg))
        total_added += added
        print(f"{arg}: {added} frame(s) added, {skipped} already there")
    print(
        f"{total_added} new frame(s) in {OWN_DIR}. None is used for training until its label file says "
        '"reviewed": true -- draw every object in the frame first.'
    )


if __name__ == "__main__":
    main()
