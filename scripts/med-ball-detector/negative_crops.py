#!/usr/bin/env python3
"""Empty gym: pieces of our own training photos with no equipment in them (2026-12-17).

The detector's worst real mistakes were not missed plates, they were things boxed as plates and bars
that are neither: a rack upright, the pole of a plate tree, J-hooks, a bumper stack's edge. The
training photos hold all of those, but always beside a labelled object, so the model only ever saw
them as the background around something. A crop that holds the rack and NO labelled object says,
on its own, "this is nothing" -- an image with an empty label file.

What a negative is: a rectangle cut from a TRAIN photo (never val; the held-out videos stay unseen),
between 20% and 60% of the photo's short side wide and tall, that overlaps no labelled box (every
box grown by 8% on each side, so a crop never holds a sliver of a plate's rim either). Crops are
kept only if they are not flat (pixel spread over a floor; a bare wall teaches nothing) and are
written to dataset/images/train as neg_NNNN.jpg with an empty label file.

The labels are the outline-tight boxes, which were checked by eye photo by photo, so an unlabelled
object inside a crop would be a labelling miss in the photo itself. The cone tops in the ball rows
are deliberately unlabelled; their photos are cut like any other.

SCREENED WITH THE CURRENT MODEL, BECAUSE A LABELLING MISS IN A SOURCE PHOTO BECOMES A LIE HERE.
With --screen <weights> every crop is run through a trained model at 0.4 confidence, and a crop is
DROPPED when the model fires on a barbell (a bar stored upright in a rack may be a real bar), on a
ball class (the first run found a real yellow ball on the floor nobody had labelled), or with a box
touching the crop's edge (an object cut off there is not known to be nothing). Every other firing is
KEPT: a wall clock called a plate at 0.98, rack holes, foam rollers, a speaker, a shoe -- those are
the mistakes negatives exist to correct. The 2026-12-17 run's firings were checked by eye before this
rule was written, and the rule drops every one that looked uncertain.

Run after prepare_dataset.py, beside synth_plates.py, before train.py:
    python3 negative_crops.py --count 300 --screen runs/synth/weights/best.pt
    python3 negative_crops.py --count 48 --preview   # contact sheet only, touches nothing
"""

import argparse
import random
from pathlib import Path

import cv2
import numpy as np

DETECTOR_DIR = Path(__file__).resolve().parent
DATASET = DETECTOR_DIR / "dataset"
SEED = 20261217
GROW = 0.08
MIN_SIDE, MAX_SIDE = 0.20, 0.60
MIN_PIXEL_SPREAD = 18.0
TRIES_PER_CROP = 60


def is_generated(stem: str) -> bool:
    return stem.startswith(("synth_", "neg_")) or stem.endswith("_phone")


def boxes_px(label: Path, w: int, h: int) -> list[tuple[float, float, float, float]]:
    out = []
    if not label.exists():
        return out
    for line in label.read_text().splitlines():
        parts = line.split()
        if len(parts) != 5:
            continue
        cx, cy, bw, bh = (float(p) for p in parts[1:])
        gx, gy = bw * w * (0.5 + GROW), bh * h * (0.5 + GROW)
        out.append((cx * w - gx, cy * h - gy, cx * w + gx, cy * h + gy))
    return out


def overlaps(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def crops_from(image: np.ndarray, boxes, rng: random.Random, want: int):
    h, w = image.shape[:2]
    short = min(w, h)
    found = []
    for _ in range(want * TRIES_PER_CROP):
        if len(found) >= want:
            break
        cw = int(short * rng.uniform(MIN_SIDE, MAX_SIDE))
        ch = int(cw * rng.uniform(0.7, 1.4))
        if cw >= w or ch >= h:
            continue
        x0, y0 = rng.randrange(0, w - cw), rng.randrange(0, h - ch)
        rect = (x0, y0, x0 + cw, y0 + ch)
        if any(overlaps(rect, b) for b in boxes) or any(overlaps(rect, f) for f in found):
            continue
        crop = image[y0 : y0 + ch, x0 : x0 + cw]
        if float(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY).std()) < MIN_PIXEL_SPREAD:
            continue
        found.append(rect)
    return [image[r[1] : r[3], r[0] : r[2]] for r in found]


SCREEN_CONF = 0.4
SCREEN_DROP_CLASSES = {"barbell", "baseball", "golf_ball", "tennis_ball"}
EDGE_PX = 3


def screen(made, weights: str):
    from ultralytics import YOLO

    model = YOLO(weights)
    kept, dropped = [], 0
    for i in range(0, len(made), 32):
        batch = made[i : i + 32]
        for (stem, crop), result in zip(batch, model.predict([c for _, c in batch], conf=SCREEN_CONF, verbose=False)):
            h, w = crop.shape[:2]
            bad = False
            for box in result.boxes:
                x0, y0, x1, y1 = box.xyxy[0].tolist()
                if model.names[int(box.cls)] in SCREEN_DROP_CLASSES:
                    bad = True
                if x0 <= EDGE_PX or y0 <= EDGE_PX or x1 >= w - EDGE_PX or y1 >= h - EDGE_PX:
                    bad = True
            if bad:
                dropped += 1
            else:
                kept.append((stem, crop))
    return kept, dropped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=300)
    ap.add_argument("--preview", action="store_true", help="write a contact sheet only")
    ap.add_argument("--screen", help="weights to screen crops with (see the docstring)")
    args = ap.parse_args()
    rng = random.Random(SEED)

    images = sorted(p for p in (DATASET / "images" / "train").glob("*.jpg") if not is_generated(p.stem))
    if not images:
        raise SystemExit("No train photos: run prepare_dataset.py first.")
    per_image = max(1, -(-args.count // len(images)))
    made = []
    order = images[:]
    rng.shuffle(order)
    for path in order:
        if len(made) >= args.count:
            break
        image = cv2.imread(str(path))
        if image is None:
            continue
        h, w = image.shape[:2]
        boxes = boxes_px(DATASET / "labels" / "train" / f"{path.stem}.txt", w, h)
        for crop in crops_from(image, boxes, rng, per_image):
            made.append((path.stem, crop))

    made = made[: args.count]
    if args.screen:
        made, dropped = screen(made, args.screen)
        print(f"screening dropped {dropped} crop(s) the model saw a bar, a ball or a cut-off object in")
    if args.preview:
        tiles = [cv2.resize(c, (200, 200)) for _, c in made[:48]]
        while len(tiles) % 8:
            tiles.append(np.zeros((200, 200, 3), np.uint8))
        rows = [np.hstack(tiles[i : i + 8]) for i in range(0, len(tiles), 8)]
        out = DETECTOR_DIR / "negatives_preview.jpg"
        cv2.imwrite(str(out), np.vstack(rows))
        print(f"preview of {min(48, len(made))} crops: {out}")
        return
    out_img, out_lbl = DATASET / "images" / "train", DATASET / "labels" / "train"
    for i, (_, crop) in enumerate(made):
        cv2.imwrite(str(out_img / f"neg_{i:04d}.jpg"), crop, [cv2.IMWRITE_JPEG_QUALITY, 92])
        (out_lbl / f"neg_{i:04d}.txt").write_text("")
    print(f"wrote {len(made)} empty-gym crops from {len({s for s, _ in made})} train photos")


if __name__ == "__main__":
    main()
