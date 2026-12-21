# plate-reader.onnx

The equipment detector, read on the saved copy of a take by `client/src/lib/plate-reader.ts` so the
plate on the bar can be followed on every frame and measured by its own height
(`client/src/lib/plate-ruler.ts`, `plate-reader-runner.ts`).

- **Source:** Forge's own Roboflow project `forge-equipment-detector-v3`, model
  `forge-equipment-detector-v3-2-yolov8n-t1` (YOLOv8n), trained on Forge's own labelled photos.
  The weights were downloaded from that project on 2026-12-20 and exported to ONNX with
  Ultralytics (dynamic input size, no built-in box suppression). It is a different training run
  from the CoreML model the phone's live tracker ships (`ios/App/App/MedBallDetector.mlpackage`).
- **Licence:** YOLOv8 is Ultralytics' architecture and training code, published under AGPL-3.0;
  the CoreML detector the app already ships is the same architecture. The training photos are Forge's own.
- **Changed by Forge:** the float32 weights are stored as float16 and cast back to float32 on load
  (`scripts/rtmpose/store_weights_as_fp16.py`), 11.7MB to 6.3MB. sha256 of this file:
  `e9aa5200dee0b7618457904ec033c8d6e4903107392dc93d9536e2e3a1c4c652`. Checked 2026-12-20 on one
  320x320 crop of a bench clip in onnxruntime (Python): plate confidence 0.8879 against the
  original's 0.8879, the box within 0.003px.
- **Classes, in output order:** barbell, baseball, dumbbell, golf_ball, kettlebell, med_ball,
  plate, tennis_ball.
- **Input:** `images` [1, 3, N, N], RGB, pixel / 255, N a multiple of 32 (the app uses 320).
  **Output:** [1, 12, anchors]: rows 0-3 are the box centre x, centre y, width, height in input
  pixels, rows 4-11 the class confidences. Overlapping boxes are thinned in
  `decodePlateBoxes` (plate-ruler.ts).
