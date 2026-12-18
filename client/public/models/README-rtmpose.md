# rtmpose-m-body7.onnx

RTMPose-m, body7, 256x192 input, SimCC head, 17 COCO keypoints. Read by
`client/src/lib/rtmpose-reader.ts` as Forge's third skeleton on every native tracker's saved clip
(see `client/src/lib/third-skeleton.ts`). Recorded only: nothing it reads moves a number the app shows.

- **Source:** OpenMMLab MMPose, RTMPose (`projects/rtmpose`), the ONNX SDK export
  `rtmpose-m_simcc-body7_pt-body7_420e-256x192-e48f03d0_20230504.zip` from
  `download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/` (its `end2end.onnx`, sha256
  `5c0a4bf67953e6d2ac43ce15e77dc9d5d354ae18430a47d2c5963a7bc5683e3c`).
- **Licence:** MMPose and its released RTMPose models are Apache License 2.0
  (https://github.com/open-mmlab/mmpose/blob/main/LICENSE). The body7 weights were trained by
  OpenMMLab on seven public human-pose datasets (COCO, AI Challenger, CrowdPose, MPII, sub-JHMDB,
  Halpe, PoseTrack18); no Forge footage and no person from Forge was used.
- **Changed by Forge:** the float32 weights are stored as float16 and cast back to float32 on load
  (`scripts/rtmpose/store_weights_as_fp16.py`), 54.3MB to 27.2MB. sha256 of this file:
  `b2f60220fb0fe978b44d0d9865fdaa68d33ea0368a57d46b842c517091ed61b4`. Checked 2026-12-18: on 1,228
  public Penn Action frames the wrists within 0.2 torso were 70.6% (original 70.4%); on one crop,
  onnxruntime-web (WASM) on this file and onnxruntime (Python) on the same crop gave the same
  keypoint bins and scores within 5e-7.
- **Input:** `input` [1, 3, 256, 192], RGB, (pixel - [123.675, 116.28, 103.53]) / [58.395, 57.12, 57.375].
  **Outputs:** `simcc_x` [1, 17, 384], `simcc_y` [1, 17, 512]; argmax / 2 is the input pixel, the
  mean of the two maxima is the score.
