# Med-ball detector pipeline

Trains a small, real, on-device CoreML object detector for medicine balls --
no Claude API call at runtime, nothing sent off-device once trained. Part of
the Master Blueprint's Section 2 (native object tracking), scoped to
med-ball throws first per the explicit decision to validate on one exercise
before expanding.

Claude does the *labeling* (one-time, offline, looking at each photo
directly and writing out where the ball is) -- never the shipped app, never
anything an athlete or coach's device calls live. See
`training-data/README.md` for why.

## Pipeline

```
training-data/med-ball/raw/*.jpg       (reference photos)
training-data/med-ball/labels/*.json   (Claude's labels, one per photo)
        |
        v  prepare_dataset.py
scripts/med-ball-detector/dataset/     (YOLO-format train/val split)
        |
        v  train.py
scripts/med-ball-detector/runs/.../weights/best.pt
        |
        v  validate_box_size.py  (box size vs ground truth -- read this
        |                         before shipping; mAP is not the headline)
        v  convert_to_coreml.py
scripts/med-ball-detector/MedBallDetector.mlpackage
        |
        v  cp -r (a plain in-place replace -- see step 6)
ios/App/App/MedBallDetector.mlpackage
```

### 1. Label format

One JSON file per raw photo, same basename (`raw/gym1.jpg` ->
`labels/gym1.json`):

```json
{
  "image": "gym1.jpg",
  "boxes": [
    { "class": "med_ball", "x_center": 0.53, "y_center": 0.61, "width": 0.18, "height": 0.24 }
  ]
}
```

`x_center`/`y_center`/`width`/`height` are all normalized 0-1 against the
image's own dimensions (standard YOLO convention) -- `x_center`/`y_center`
is the box's center point, not its corner. A photo with no med ball visible
(or where one genuinely can't be confidently located) gets `"boxes": []`
rather than being skipped -- it's a valid negative example that helps the
model learn what ISN'T a med ball just as much as a positive one does.

Every photo gets ONE label file, written by directly looking at the image
and estimating the box -- there is no auto-labeling script for this step by
design (see the project's own decision: Claude labels offline, never an
automated CV heuristic, never a live API call).

### 2. `prepare_dataset.py`

```
python3 prepare_dataset.py
```

Reads every `raw/*` + matching `labels/*.json` pair, builds a YOLO-format
dataset (`dataset/images/{train,val}/`, `dataset/labels/{train,val}/`,
`dataset/dataset.yaml`) with a deterministic 85/15 split (hashed by
filename, so re-running with more photos added doesn't reshuffle photos
that were already in train back into val or vice versa). Prints how many
raw photos still have no label file yet, so it's obvious how much labeling
work remains.

### 3. `train.py`

```
pip install -r requirements.txt
python3 train.py
```

Fine-tunes a YOLOv8-nano model (pretrained COCO weights as the starting
point, not trained from scratch -- far less data needed this way) on the
prepared dataset. CPU-trainable; slower than a GPU box but workable for a
dataset this size. Outputs to `runs/detect/train/weights/best.pt`.

**Honest expectation**: a first small batch of reference photos is a
starting point, not a finished detector -- real diversity (lighting, gyms,
angles, occlusion) matters more than raw count. This is meant to be re-run
as `training-data/med-ball/raw/` grows, not a one-time step.

**Trained 2026-10-09 on all 266 images / 1,611 boxes** (the previous model
had 43 boxes across 41 images). 100 epochs requested; the run was stopped
at epoch 84 by its time limit, and the best checkpoint is **epoch 59**
(mAP50 0.4755, mAP50-95 0.2387, P 0.516, R 0.549) -- the 25 epochs after it
never beat it, so `best.pt` is the right artifact and the extra 16 would
very likely have changed nothing. Validation numbers are in step 4.

**Retrained 2026-11-23 on outline-derived boxes: 266 images / 3,673 boxes.**
The labels are now the tight extent of each object's OUTLINE (instance
segmentation drawn by Roboflow's AI, then cleaned and checked by eye; the
outlines themselves are kept in `training-data/med-ball/outlines.coco.json`),
not hand-placed rectangles. Same split, same settings (YOLOv8n, 640, batch 8,
100 epochs, CPU, 1.1 h); best checkpoint epoch 84, mAP50 0.943 against the new
labels. Box size on the 41 val images, against the outline ground truth:

| class    | gt  | matched | recall | median | relMAD | p90  |
|----------|----:|--------:|-------:|-------:|-------:|-----:|
| plate    | 340 |     261 |    77% |  0.994 |  0.030 | 1.04 |
| barbell  |  44 |      39 |    89% |  1.013 |  0.022 | 1.10 |
| dumbbell | 120 |     113 |    94% |  1.002 |  0.012 | 1.03 |
| all      | 577 |     485 |    84% |  0.998 |  0.021 |      |

Against the OLD hand boxes (the ground truth of the table in step 4) it finds
81% of plates (old model 80%) at median 1.008. The hand-box barbell recall
reads 40% against 63%, and that was read box by box: the "misses" are the
plate tree's bar-holder arm the hand labels called a barbell, partial boxes
on the hex bar and the stored bar, and drifted frame-copy boxes. Two real
misses: a bar lying on top of the rack, half out of frame.

**Two things this retrain found in the labels, both fixed before it shipped:**
the plate tree's pole was labelled `barbell` in 43 outlines (a first training
run learned to box the tree, and that run was thrown away), and the yellow
cone tops behind the plates in IMG_0043/0044 were labelled `med_ball`.

**Leakage, stated:** every val image is a frame of a video that also has
frames in train, so these numbers flatter the model -- the 2026-10-09 numbers
were measured the same way, so the comparison is fair and neither is an
unseen-video read. That is why `COREML_BOX_LONG_EDGE_RELATIVE_MAD` stays 0.056
(see its comment) rather than dropping to 0.030.

### 4. `validate_box_size.py` -- the number that actually matters

```
python3 validate_box_size.py
```

**mAP is the wrong headline for this model and will mislead you.** The
scale pipeline divides a plate's nominal diameter by the detected box's
long edge in pixels, so a box 2x too large reports a scale 2x too small and
halves the set's range of motion. A detector can post a respectable mAP
with systematically oversized boxes, because a 0.5 IoU threshold tolerates
a lot of slack -- and that is exactly what the old model did: measured
against the OVR on 2026-10-07, `plateScaleIfAdmitted` was 3.9x / 4.7x /
1.9x too small on three paired takes, so every gate in the pipeline
correctly refused the object witness and the scale fell back to body rulers
alone.

So this script IoU-matches each prediction to its ground truth and reports
the ratio of LONG EDGES, which is the one quantity the pipeline reads. On
the 41 held-out val images, at the pipeline's own `minDetectionConfidence`
of 0.25:

| class       | gt boxes | matched | recall |      median |  relMAD |  p90 |  max |
|-------------|---------:|--------:|-------:|------------:|--------:|-----:|-----:|
| plate       |       96 |      77 |    80% | **1.011**   | **0.056** | 1.16 | 1.50 |
| dumbbell    |       53 |      23 |    43% |     1.005   |   0.051 | 1.08 | 1.33 |
| barbell     |       30 |      19 |    63% | **1.031**   | **0.049** | 1.25 | 1.43 |
| baseball    |       20 |      10 |    50% |     1.084   |   0.079 | 1.25 | 1.26 |
| golf_ball   |       11 |       4 |    36% |     1.103   |   0.029 | 1.13 | 1.14 |
| kettlebell  |        6 |       5 |    83% |     1.134   |   0.106 | 1.21 | 1.40 |
| tennis_ball |        6 |       5 |    83% |     1.121   |   0.019 | 1.14 | 1.16 |
| med_ball    |        5 |       2 |    40% |     1.184   |   0.011 | 1.17 | 1.20 |
| **all**     |      227 |     145 |    64% |     1.031   |   0.066 |      |      |

**`relMAD` on the plate row is where `COREML_BOX_LONG_EDGE_UNCERTAINTY` comes from.** Until
2026-10-09 the plate ruler stated the disc's casting tolerance (6mm on 450mm, **1.3%**) as the
whole of its uncertainty and treated the CoreML box as exact -- so it claimed to be four times
more precise than the detector it reads, and because the blend weights by 1/sigma^2 that bought
it ~18x the weight it had earned. **Re-measure and re-state that constant on every retrain**; it
describes one specific set of weights.

Read it with three caveats, none of them optional:

- **`med_ball` (n=2) and `golf_ball` (n=4) medians mean nothing**, and
  neither do their suspiciously tight relMADs -- two matched boxes is not a
  measurement and the script says so in its own output. The val split is 41
  images chosen before anybody knew which classes were thin; the three rows
  with a real sample are `plate`, `dumbbell` and `barbell`, and the first and
  last carry the barbell lifts.
- **The TAIL is not covered by anything yet and is the thing to watch.** 6% of
  plates box past 1.25x, and a plate 25% wrong still agrees with a body ruler
  inside the blend's tolerance, so it is not stepped out and carries ~92% of
  the vote. On the 2026-10-09 Pendlay Row that projects to -20% where the body
  rulers alone give -14%. The guards catch a GROSSLY wrong plate (2.4x+) and
  nothing in the 1.1-2.0x band. No gate was invented for it: that band has
  never been observed on a real take, `plateBoxToExpectedRatio` is already
  shipping and reports it directly, and a gate fitted to a projection is how
  the refusals this repo has had to unship got written.
- **Recall is modest and that is the acceptable half of the trade.** A box
  the pipeline refuses is worth nothing, and the old model's boxes were
  refused on every take, so 80% of plates at the right size beats 100% at
  2x. Rule #1 is unaffected either way: a take with no object still writes
  its numbers from the body rulers, with a caveat.
- **This measures `best.pt`, not the shipped `.mlpackage`.** `coremltools`
  can convert on Linux but cannot `predict()` -- that needs macOS. The
  export is the same graph at fp16, which is a real if small difference.
  **The shipped proof is `plateBoxToExpectedRatio` near 1.0** in the next
  filmed set's `trackingDiagnostics.objectGate`; that diagnostic has been
  in the export since build 652 and exists for exactly this question.

### 5. `convert_to_coreml.py`

```
python3 convert_to_coreml.py
```

Converts the trained `.pt` weights to `MedBallDetector.mlpackage` via
ultralytics' built-in CoreML export (uses `coremltools` internally). This
is the file that actually ships in the app.

### 6. Bundling into the app

```
rm -rf ../../ios/App/App/MedBallDetector.mlpackage
cp -r MedBallDetector.mlpackage ../../ios/App/App/
```

**That is the whole step now, and no Xcode is involved.** The one-time
Xcode work is done: `project.pbxproj` holds it as a PATH reference
(`path = MedBallDetector.mlpackage`, `sourceTree = "<group>"`) already in
the App target's Resources phase, so replacing the directory in place keeps
target membership and the next build picks the new weights up. All three
files inside it are tracked in git.

**A retrain is a NATIVE change**: run `verify_build`, then `beta`.

`shared/the-shipped-detector-knows-every-class-we-ask-for.test.ts` is the
ratchet over this step. It reads the trackingModes out of the Swift
allow-list and the class labels out of the shipped model's own protobuf,
and fails when a mode has no class behind it -- which is the failure this
step can produce silently, because Vision matching nothing looks exactly
like a mode that never asked for an object (Rule #5). It also pins the
class ORDER and the 640x640 input, so a retrain that moves either has to
say so.

## Runtime behavior (Swift side)

`AvBodyTrackingPlugin.swift`'s med-ball detection path checks whether
`MedBallDetector.mlpackage` is actually present in the bundle before doing
anything with it. No bundled model -- it silently falls through to the existing
`AvImplementTracker` motion-diff tracker, completely unchanged. A bundled
model never blocks, delays, or fails a recording or its analysis; it's a
strictly additive signal to seed `VNTrackObjectRequest` more reliably than
motion-diff can. See that file's own comments for the exact fallback logic.

### Synthetic plates (`synth_plates.py`, 2026-12-16)

Real plates cut from our own photos along their cleaned outlines, pasted into our own training
photos at random size, turn, rotation, brightness and motion blur, with the box computed from
the pasted pixels, so it is exactly tight by construction. Added because the public gym datasets
on Roboflow Universe held 15 plate boxes in 22,685 photos, all boxing whole stacks on machines,
on images stretched to a square.

* **Only whole plates are cut:** one outline, convex (solidity 0.96 or more), within 6% of the
  area of its fitted ellipse, and with its box's long edge within 3% of the ellipse's. The first
  preview without the last two rules pasted half-discs and plates with a bite out of the rim;
  the long-edge rule also drops plates whose outline includes a bar sleeve poking past the rim.
  31 plates pass, from about ten videos.
* **Held-out data stays held out:** plates are cut only from videos with no frame in val, and
  synthetic images go to train only.
* Run after `prepare_dataset.py` and `degrade_for_phones.py`, before `train.py`:
  `python3 synth_plates.py --count 600`, then `python3 train.py --name synth`.
  `--preview` writes a contact sheet and touches nothing.
* **It ships only if it wins** on box size on the real val photos (`validate_box_size.py`),
  against a model trained the same way without it.

### The 2026-12-16 comparison, and what shipped

Three models, 100 epochs each, scored with `validate_box_size.py` on the cleaned val split and
`val_phone` (41 images; 302 plates, 38 barbells). Long-edge ratio median / relMAD / recall:

| model | plate (val) | plate (phone) | barbell (val) | barbell (phone) |
|---|---|---|---|---|
| old labels (as shipped in 827) | 0.993 / 0.030 / 83% | 0.995 / 0.027 / 83% | 1.007 / 0.023 / 92% | 1.005 / 0.020 / 92% |
| cleaned labels | 0.993 / 0.025 / 83% | 0.995 / 0.027 / 84% | 1.012 / 0.017 / 92% | 1.015 / 0.015 / 92% |
| cleaned + 600 synthetic | 0.991 / 0.028 / 87% | 0.992 / 0.026 / 87% | 1.010 / 0.018 / 95% | 1.013 / 0.020 / 92% |

Box size is the same within the noise of 41 images; the synthetic model finds about four more
plates in a hundred. Its worst single plate box is 2.10x (phone) against the old model's 1.93x.
**The synthetic model shipped** on Scott's word ("yes ship it", 2026-12-17), converted with
coremltools 8.3 in a Python 3.12 environment with torch 2.5.0 (the system Python 3.13 has no
native coremltools library and cannot write the weights). `COREML_BOX_LONG_EDGE_RELATIVE_MAD`
is **not** changed: the val split shares videos with train, so a filmed take's
`objectGate.plateBoxToExpectedRatio` is what earns a lower number.

### The 2026-12-17 comparison on held-out videos: nothing beat what shipped

`prepare_dataset.py` now holds out whole videos (14 videos, 56 photos, every class present), so no
model is scored on frames of a video it trained on. Four YOLOv8n models were trained on Roboflow's
GPUs (project "Forge Equipment Detector v3", COCO start, Roboflow's default ultralytics
augmentation: flip, mosaic, scale 0.5, translate 0.1, hue/saturation/brightness), each class order
fixed with `reorder_classes.py`, scored on `val` (56) and `val_phone` (56). Plate: long-edge median
/ relMAD / recall.

| model | plate (val) | plate (phone) | barbell recall (val, 29 boxes) |
|---|---|---|---|
| real photos, 100 epochs | 1.007 / 0.031 / 76% | 1.007 / 0.031 / 76% | 72% |
| real photos, 300 epochs | 1.003 / 0.027 / 77% | 1.005 / 0.030 / 75% | 59% |
| + 600 synthetic + 271 empty gym, 100 epochs | 1.013 / 0.031 / 76% | 1.012 / 0.033 / 76% | 86% |
| + 600 synthetic + 271 empty gym, 300 epochs | 0.998 / 0.036 / 75% | 1.002 / 0.031 / 73% | 66% |
| shipped (976), NOT comparable: trained on frames of these videos | 0.998 / 0.018 / 87% | | 90% |

What it says:
* **On videos it has never seen, the detector finds about three plates in four, boxed the right size
  on average (within 1%), with a spread of about 3%.** The shipped model's 87% was flattered by the
  old split; its recipe is the one in the table, so about 75% is its honest number too.
* **The synthetic plates and empty-gym crops do not move plate detection on new videos.** Every
  difference in the table is inside the run-to-run scatter (barbell recall swings 59-86% between two
  runs of one recipe, on 29 boxes).
* **Baseball 29% and tennis ball 0%** on the held-out videos for every model: those classes do not
  carry over to a new scene from the handful of videos they have.
* **Nothing shipped.** No candidate beat the current model. What adds information is new SCENES:
  frames from Scott's own filmed sets (`import_frames.py`, reviewed first) and the takes where the
  plate was boxed the wrong size (the training page lists them first), not more of the same photos.

## 2026-12-29: a dumbbell candidate, kept for dumbbell lifts only (not in the app yet)

`heldout/dumbbell-candidate-2026-12-29.pt` is `forge-equipment-detector-v3-5` fine-tuned here (CPU, 8 epochs,
AdamW, lr 0.001, every image of Roboflow version 5 plus 91 new dumbbell press and single-arm row frames, each
four times). The new frames' boxes came from Grounding DINO (`IDEA-Research/grounding-dino-base`, prompt
"a dumbbell.") after a size and shape filter and a check by eye. `heldout/dumbbells-2026-12-29.json` holds the 48
held-back frames' boxes (clips the training never saw).

| Test, held-back clips | v3-5 (in the app) | this candidate |
|---|---|---|
| Press dumbbells found, 640 / 480 / 320 | 9, 4, 0 of 26 | 26, 22, 14 of 26 |
| Row dumbbell found, 640 / 480 / 320 | 34, 32, 23 of 35 | 34, 34, 24 of 35 |
| Squat plates found (2026-12-17), 640 / 480 / 320 | 32, 28, 8 of 34 | 25, 9, 0 of 34 |
| Bench plates found (2026-12-18), 640 / 480 / 320 | 16, 16, 14 of 16 | 16, 15, 6 of 16 |

It finds held dumbbells far more often and finds squat plates far less often, so it must NOT replace
`client/public/models/plate-reader.onnx` or the phone's CoreML model. It is a candidate for a separate dumbbell
read on dumbbell lifts. A first run on a 985-image subset with the early layers frozen lost plates the same way.
Tried and not usable for labelling: YOLO-World (6 dumbbells on 40 press frames) and Grounding DINO on plates
(it boxes the OVR sensor on the floor; a real plate on 1 of 8 frames).
