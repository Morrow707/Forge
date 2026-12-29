# plate-reader.onnx

The equipment detector, read on the saved copy of a take by `client/src/lib/plate-reader.ts` so the
plate on the bar can be followed on every frame and measured by its own height
(`client/src/lib/plate-ruler.ts`, `plate-reader-runner.ts`).

- **Source:** Forge's own Roboflow project `forge-equipment-detector-v3`, model
  `forge-equipment-detector-v3-5-yolov8n-t1` (YOLOv8n), trained 2026-12-22 on Forge's own labelled photos
  plus 811 images cut from them the way this reader looks at a clip (tag `app-crops-2026-12-22`). It replaced
  `v3-2-yolov8n-t1` (2026-12-20). The weights were downloaded from that project on 2026-12-22 and exported to ONNX with
  Ultralytics (dynamic input size, no built-in box suppression). It is a different training run
  from the CoreML model the phone's live tracker ships (`ios/App/App/MedBallDetector.mlpackage`).
- **Licence:** YOLOv8 is Ultralytics' architecture and training code, published under AGPL-3.0;
  the CoreML detector the app already ships is the same architecture. The training photos are Forge's own.
- **Changed by Forge:** the float32 weights are stored as float16 and cast back to float32 on load
  (`scripts/rtmpose/store_weights_as_fp16.py`), 11.7MB to 6.3MB. sha256 of this file:
  `a74c8c24742192bff95d213ad75a714b4e253ad104ea73fc9412017d937c78bf`. Checked 2026-12-22 against the float32 export on 936 boxes above 0.1
  confidence from held-back frames at 320 and 480: the largest box difference 0.95px, the largest confidence
  difference 0.003. On the 34 held-back squat plates (scripts/med-ball-detector/heldout) it finds 9, 25 and 32
  with the whole picture at 320, 480 and 640 (the file it replaced: 0, 9, 14); on the 16 bench plates 15, 16, 16.
  Through plate-ruler.ts on the five 2026-12-18 bench clips: eight reps on all five, range +0.5, -0.6, +1.3,
  -1.6, +1.6% of the OVR (the file it replaced: +0.5, +0.7, +1.8, -0.3, +0.8).
- **Classes, in output order:** barbell, baseball, dumbbell, golf_ball, kettlebell, med_ball,
  plate, tennis_ball.
- **Input:** `images` [1, 3, N, N], RGB, pixel / 255, N a multiple of 32 (the app uses 320, and a lift's
  own `plateFirstLookInput` for the first look).
  **Output:** [1, 12, anchors]: rows 0-3 are the box centre x, centre y, width, height in input
  pixels, rows 4-11 the class confidences. Overlapping boxes are thinned in
  `decodePlateBoxes` (plate-ruler.ts).

# plate-reader-bench.onnx

The same detector, trained on from `plate-reader.onnx`'s weights on 2026-12-29, read by the bench only
(`plateReaderModel` 1 in `shared/camera-tunables-by-lift.ts`; `PLATE_READER_MODELS` in `client/src/lib/plate-reader.ts`).

- **Why:** five bench sets of 2026-12-29 were filmed from the foot of the bench into low sun through an open door:
  a black plate at an angle against the rack, a knee in front of it, an even grey over the picture. The shared
  detector found no usable plate on any of the five saved clips (sure of it on 0 of 66 sampled frames of set 4),
  and the sets were saved from the hands 37 to 65% from the OVR.
- **Training:** the shared detector's training photos (2,239) plus 476 squares cut from sets 1, 2, 3 and 5 of that
  day, each with one plate box. Those boxes were not drawn by hand: they are the shared detector's own boxes on a
  haze-corrected copy of each frame, followed frame to frame from its surest frame by position and size, and checked
  by eye on fifty frames (the box was on the plate on all fifty; some run a little wide). Set 4 was held out.
  Six epochs at 640 from the shared weights, AdamW, learning rate 0.0005; the copy kept is the one after epoch 2,
  which scored best on the held-out photos. No picture of that day is in the repository (they show a person):
  `scripts/med-ball-detector/heldout/bench-plates-2026-12-29.json` holds the boxes as numbers and
  `bench-plates-2026-12-29.pt` the weights.
- **Changed by Forge:** float32 weights stored as float16 as above. sha256
  `03fcd2d24cdd54924d7fc8411d26077360652d0952e15bd2dba6d72363e2e219`. Against the float32 export on 416 boxes above
  0.1 at 320 and 480: the largest box difference 0.13px, the largest confidence difference 0.005.
- **Measured, through the app's own reader and plate-ruler.ts, range against the OVR** (the bench's `plateRulerBias`
  0.975 applied):
  - 2026-12-29, five sets: -7.3, +0.1, -1.5, +4.6, -2.8%, eight reps of eight on all five (as saved: -46.0, +57.5,
    -64.9, -58.0, -36.6%, two sets with 3 reps). Set 4, held out of training: +4.6%, mean speed +3.7%, peak +9.6%.
  - 2026-12-22, five sets (two in a jacket, one with a second person): 2.58% average against the shared detector's 2.90%.
  - 2026-12-18, five sets: 1.03% average against 0.97%.
  - Held-back plate photos (`heldout/plates-2026-12-17-18.json`), the square around the plate at 320: bench 16 of 16
    (shared 16), box height 1.000 of the label (shared 0.999); squat 32 of 34 (shared 33).
- **Why the squat and the RDL do not use it:** on sets 1 and 3 of each from 2026-12-28 the plate's own reading sat
  3.6% from the OVR on average with one rep lost, against the shared detector's 2.8% (squat set 3 -7.6% against +0.9%).
- **What it is not:** proven on a different gym, plate or day of haze. The held-out set is the same room and the
  same afternoon as the four it was trained on. Not run on a phone.
