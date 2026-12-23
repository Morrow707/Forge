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
