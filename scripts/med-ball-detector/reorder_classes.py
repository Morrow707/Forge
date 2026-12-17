#!/usr/bin/env python3
"""Puts a trained model's classes in the app's order (2026-12-17).

    python3 reorder_classes.py weights.pt out.pt

Roboflow numbers classes alphabetically (barbell 0, baseball 1, ...). The app, the dataset and the
shipped-model test (shared/the-shipped-detector-knows-every-class-we-ask-for.test.ts) use the order in
prepare_dataset.CLASS_NAMES (med_ball 0, plate 1, ...). This rearranges the last layer of each
classification branch in the detection head -- one output channel per class -- into that order and
rewrites the names. It is an exact permutation: every prediction is the same number on a renamed
channel, nothing is retrained. It refuses a model whose class names are not exactly CLASS_NAMES.
"""

import sys

import torch
from ultralytics import YOLO

from prepare_dataset import CLASS_NAMES


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    yolo = YOLO(src)
    names = yolo.model.names
    current = [names[i] for i in range(len(names))]
    if sorted(current) != sorted(CLASS_NAMES):
        raise SystemExit(f"class names {current} are not {CLASS_NAMES}")
    order = [current.index(n) for n in CLASS_NAMES]  # new channel k reads old channel order[k]
    detect = yolo.model.model[-1]
    idx = torch.tensor(order)
    with torch.no_grad():
        for branch in detect.cv3:
            last = branch[-1]
            last.weight.copy_(last.weight[idx].clone())
            if last.bias is not None:
                last.bias.copy_(last.bias[idx].clone())
    yolo.model.names = {i: n for i, n in enumerate(CLASS_NAMES)}
    yolo.save(dst)
    print(f"{src} -> {dst}: {current} -> {CLASS_NAMES}")


if __name__ == "__main__":
    main()
