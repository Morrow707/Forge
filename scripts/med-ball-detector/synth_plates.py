#!/usr/bin/env python3
"""Synthetic plates: real plates cut from our own photos, pasted into our own gym photos (2026-12-16).

Scott, after the public gym datasets turned out to hold 15 plate boxes and stretched product shots:
"Build the synthetic plates."

Why this and not more internet photos: Forge reads a take's scale from the size of a plate's box,
so a box that is a few percent too big is a scale that is a few percent wrong. A pasted plate's box
is computed from the pixels the program itself drew, so it is exactly tight by construction, at
any size, angle, blur or brightness. That is the one way to add thousands of plate examples
without adding a single loose box.

What a synthetic image is:
  * the PLATE is a real plate cut from one of our photos along its cleaned outline
    (training-data/med-ball/outlines.coco.json). Only plates that are nearly whole are used: the
    outline fills most of its box, it does not touch the photo's edge, and no other plate outline
    covers its centre. So the cut-out is a whole disc, not a sliver behind a rack upright.
  * the BACKGROUND is one of our own gym photos, with every object it already holds kept and
    still labelled. A pasted plate never covers an existing object (box overlap kept under 5%).
  * each pasted plate is scaled (its long edge 4%-45% of the frame), turned about the vertical
    (squashed horizontally to cos 0-70 degrees, the ellipse a plate makes when the camera is off
    to the side), rotated in the image plane, recoloured slightly, and blurred along a random
    direction (a moving bar). Its box is the tight box of the drawn pixels.

HELD-OUT DATA STAYS HELD OUT. The val split leaks frames of one video into train (prepare_dataset.py
splits by filename hash; CLAUDE.md records it), so a plate cut from a training frame could be the
same physical plate, in the same light, as a val frame. Plates are therefore cut only from VIDEOS
with no frame in val, and synthetic images go to train only, so the val numbers measure the
detector on plates it never saw pasted.

Run after prepare_dataset.py (and degrade_for_phones.py, if used) and before train.py:
    python3 synth_plates.py --count 600            # writes into dataset/images/train
    python3 synth_plates.py --count 48 --preview   # writes a contact sheet only, touches nothing
"""

import argparse
import json
import random
import re
from pathlib import Path

import cv2
import numpy as np

from prepare_dataset import CLASS_NAMES, val_split_for

DETECTOR_DIR = Path(__file__).resolve().parent
REPO_ROOT = DETECTOR_DIR.parent.parent
RAW_DIR = REPO_ROOT / "training-data" / "med-ball" / "raw"
OUTLINES = REPO_ROOT / "training-data" / "med-ball" / "outlines.coco.json"
DATASET = DETECTOR_DIR / "dataset"
SEED = 20261216

PLATE = CLASS_NAMES.index("plate")
# A whole plate's outline fills about pi/4 = 0.785 of its box; a sliver or a stack edge fills less.
MIN_FILL = 0.62
MIN_SOLIDITY = 0.96
MAX_ELLIPSE_MISMATCH = 0.06
MAX_LONG_EDGE_MISMATCH = 0.03
# The plate-measuring photos (a tape measure laid across the plate) would paste the tape too.
CLIPS_WITH_A_TAPE_ACROSS_THE_PLATES = {"IMG_0005"}
# Smallest source plate worth cutting, by its box's long edge in source pixels.
MIN_SOURCE_PX = 140
# Pasted size, as a fraction of the background's long edge.
PASTE_MIN, PASTE_MAX = 0.04, 0.45
MAX_TURN_DEG = 70
MAX_OVERLAP = 0.05
BACKGROUND_LONG_EDGE = 1440


def clip_of(filename: str) -> str:
    """IMG_0031_frame2.jpg and IMG_0031.jpg are one video: IMG_0031."""
    return re.match(r"(IMG_\d+)", filename).group(1)


def polygon_area(seg):
    pts = np.array(seg, dtype=np.float64).reshape(-1, 2)
    x, y = pts[:, 0], pts[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1)))


def point_in(seg, x, y):
    pts = np.array(seg, dtype=np.float32).reshape(-1, 1, 2)
    return cv2.pointPolygonTest(pts, (float(x), float(y)), False) >= 0


def raw_path(stem):
    for ext in (".jpg", ".jpeg", ".png", ".JPG"):
        p = RAW_DIR / f"{stem}{ext}"
        if p.exists():
            return p
    return None


def load_sources():
    coco = json.loads(OUTLINES.read_text())
    cats = {c["id"]: c["name"] for c in coco["categories"]}
    images = {i["id"]: i for i in coco["images"]}
    by_image = {}
    for a in coco["annotations"]:
        by_image.setdefault(a["image_id"], []).append(a)
    val_clips = {clip_of(i["file_name"]) for i in coco["images"] if val_split_for(Path(i["file_name"]).name)}

    plates, backgrounds = [], []
    for iid, info in images.items():
        name = Path(info["file_name"]).name
        if val_split_for(name):
            continue
        anns = by_image.get(iid, [])
        backgrounds.append((info, anns))
        if clip_of(name) in val_clips:
            continue
        W, H = info["width"], info["height"]
        for a in anns:
            if cats[a["category_id"]] != "plate":
                continue
            x, y, w, h = a["bbox"]
            if max(w, h) < MIN_SOURCE_PX or x <= 2 or y <= 2 or x + w >= W - 2 or y + h >= H - 2:
                continue
            fill = sum(polygon_area(s) for s in a["segmentation"]) / max(w * h, 1)
            if fill < MIN_FILL or len(a["segmentation"]) != 1:
                continue
            # A whole plate seen at any angle is an ellipse: its outline is convex and matches the
            # ellipse fitted to it. A plate with a bite out of it (another plate in front) or a half
            # disc fails one of the two, which the fill ratio alone let through (the 2026-12-16 preview).
            pts = np.array(a["segmentation"][0], np.float32).reshape(-1, 2)
            area = polygon_area(a["segmentation"][0])
            if area / max(cv2.contourArea(cv2.convexHull(pts)), 1) < MIN_SOLIDITY:
                continue
            (_, _), (ea, eb), _ = cv2.fitEllipse(pts)
            ellipse_area = np.pi * ea * eb / 4
            if not (1 - MAX_ELLIPSE_MISMATCH) <= area / max(ellipse_area, 1) <= (1 + MAX_ELLIPSE_MISMATCH):
                continue
            # The pasted box is the cut-out's box, so the cut-out's long edge must BE the plate's
            # diameter: a bar sleeve poking past the rim or a bite out of it moves the long edge
            # while barely moving the area. Hold the outline's box against the fitted ellipse's box.
            (ecx, ecy), (ew, eh), eang = cv2.fitEllipse(pts)
            ring = cv2.ellipse2Poly((int(ecx), int(ecy)), (max(1, int(ew / 2)), max(1, int(eh / 2))), int(eang), 0, 360, 4)
            ex, ey, eww, ehh = cv2.boundingRect(ring)
            ox, oy, ow, oh = cv2.boundingRect(pts.astype(np.int32))
            if abs(max(ow, oh) / max(eww, ehh, 1) - 1) > MAX_LONG_EDGE_MISMATCH:
                continue
            if clip_of(name) in CLIPS_WITH_A_TAPE_ACROSS_THE_PLATES:
                continue
            cx, cy = x + w / 2, y + h / 2
            covered = any(
                o is not a and cats[o["category_id"]] == "plate"
                and o["area"] > a["area"] * 0.2 and any(point_in(s, cx, cy) for s in o["segmentation"])
                and (o["bbox"][1] + o["bbox"][3] / 2) != cy
                for o in anns
            )
            if covered:
                continue
            plates.append((info, a))
    return cats, plates, backgrounds, val_clips


def cut_plate(info, ann):
    img = cv2.imread(str(raw_path(Path(info["file_name"]).stem)))
    sy, sx = img.shape[0] / info["height"], img.shape[1] / info["width"]
    mask = np.zeros(img.shape[:2], np.uint8)
    for s in ann["segmentation"]:
        pts = (np.array(s, np.float32).reshape(-1, 2) * [sx, sy]).astype(np.int32)
        cv2.fillPoly(mask, [pts], 255)
    x, y, w, h = cv2.boundingRect(mask)
    rgba = np.dstack([img[y:y + h, x:x + w], mask[y:y + h, x:x + w]])
    return rgba


def transform(rgba, target_px, rng):
    h, w = rgba.shape[:2]
    s = target_px / max(h, w)
    turn = abs(np.cos(np.radians(rng.uniform(0, MAX_TURN_DEG))))
    out = cv2.resize(rgba, (max(2, int(w * s * turn)), max(2, int(h * s))), interpolation=cv2.INTER_AREA)
    angle = rng.uniform(-180, 180)
    h, w = out.shape[:2]
    M = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    cos, sin = abs(M[0, 0]), abs(M[0, 1])
    nw, nh = int(h * sin + w * cos) + 2, int(h * cos + w * sin) + 2
    M[0, 2] += nw / 2 - w / 2
    M[1, 2] += nh / 2 - h / 2
    out = cv2.warpAffine(out, M, (nw, nh), flags=cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0))
    rgb = out[..., :3].astype(np.float32) * rng.uniform(0.7, 1.25) + rng.uniform(-18, 18)
    out[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    k = int(rng.choice([1, 1, 3, 5, 7, 9]))
    if k > 1:
        kernel = np.zeros((k, k), np.float32)
        theta = rng.uniform(0, np.pi)
        c = k // 2
        cv2.line(kernel, (int(c - np.cos(theta) * c), int(c - np.sin(theta) * c)),
                 (int(c + np.cos(theta) * c), int(c + np.sin(theta) * c)), 1.0, 1)
        kernel /= kernel.sum()
        out = cv2.filter2D(out, -1, kernel)
    return out


def overlap(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / max(1e-6, min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])))


def make_one(bg_info, bg_anns, plates, cats, rng):
    bg = cv2.imread(str(raw_path(Path(bg_info["file_name"]).stem)))
    s = BACKGROUND_LONG_EDGE / max(bg.shape[:2])
    if s < 1:
        bg = cv2.resize(bg, (int(bg.shape[1] * s), int(bg.shape[0] * s)), interpolation=cv2.INTER_AREA)
    H, W = bg.shape[:2]
    fx, fy = W / bg_info["width"], H / bg_info["height"]
    boxes = []
    for a in bg_anns:
        x, y, w, h = a["bbox"]
        boxes.append((CLASS_NAMES.index(cats[a["category_id"]]), [x * fx, y * fy, (x + w) * fx, (y + h) * fy]))
    pasted = 0
    for _ in range(int(rng.integers(1, 4))):
        info, ann = plates[int(rng.integers(len(plates)))]
        patch = transform(cut_plate(info, ann), rng.uniform(PASTE_MIN, PASTE_MAX) * max(W, H), rng)
        alpha = patch[..., 3]
        ys, xs = np.nonzero(alpha > 127)
        if len(xs) < 20:
            continue
        ph, pw = patch.shape[:2]
        if pw >= W or ph >= H:
            continue
        for _try in range(30):
            ox, oy = int(rng.integers(0, W - pw)), int(rng.integers(0, H - ph))
            box = [ox + xs.min(), oy + ys.min(), ox + xs.max() + 1, oy + ys.max() + 1]
            if all(overlap(box, b) < MAX_OVERLAP for _, b in boxes):
                a = (alpha.astype(np.float32) / 255.0)[..., None]
                region = bg[oy:oy + ph, ox:ox + pw].astype(np.float32)
                bg[oy:oy + ph, ox:ox + pw] = (patch[..., :3] * a + region * (1 - a)).astype(np.uint8)
                boxes.append((PLATE, box))
                pasted += 1
                break
    if pasted == 0:
        return None
    noise = rng.normal(0, rng.uniform(0, 5), bg.shape)
    bg = np.clip(bg.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    lines = [
        f"{c} {(b[0] + b[2]) / 2 / W:.6f} {(b[1] + b[3]) / 2 / H:.6f} {(b[2] - b[0]) / W:.6f} {(b[3] - b[1]) / H:.6f}"
        for c, b in boxes
    ]
    return bg, lines, pasted


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=600)
    ap.add_argument("--preview", action="store_true", help="write a contact sheet only")
    args = ap.parse_args()
    rng = np.random.default_rng(SEED)
    cats, plates, backgrounds, val_clips = load_sources()
    print(f"{len(plates)} whole plates cut from videos with no val frame; {len(backgrounds)} train backgrounds; "
          f"{len(val_clips)} videos held out entirely")
    if not plates:
        raise SystemExit("no source plates")
    out_img = DATASET / "images" / "train"
    out_lbl = DATASET / "labels" / "train"
    if not args.preview and not out_img.exists():
        raise SystemExit("run prepare_dataset.py first")
    tiles, made, total = [], 0, 0
    while made < args.count:
        info, anns = backgrounds[int(rng.integers(len(backgrounds)))]
        r = make_one(info, anns, plates, cats, rng)
        if r is None:
            continue
        img, lines, n = r
        total += n
        if args.preview:
            show = img.copy()
            for line in lines:
                c, x, y, w, h = line.split()
                if int(c) != PLATE:
                    continue
                H, W = show.shape[:2]
                x, y, w, h = float(x) * W, float(y) * H, float(w) * W, float(h) * H
                cv2.rectangle(show, (int(x - w / 2), int(y - h / 2)), (int(x + w / 2), int(y + h / 2)), (0, 0, 255), 3)
            tiles.append(cv2.resize(show, (240, 320)))
        else:
            name = f"synth_{made:04d}"
            cv2.imwrite(str(out_img / f"{name}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 90])
            (out_lbl / f"{name}.txt").write_text("\n".join(lines) + "\n")
        made += 1
    if args.preview:
        rows = [np.hstack(tiles[i:i + 8]) for i in range(0, len(tiles) - len(tiles) % 8, 8)]
        cv2.imwrite(str(DETECTOR_DIR / "synth_preview.jpg"), np.vstack(rows))
        print(f"preview: {made} images, {total} pasted plates -> synth_preview.jpg")
    else:
        print(f"wrote {made} synthetic train images holding {total} pasted plates")


if __name__ == "__main__":
    main()
