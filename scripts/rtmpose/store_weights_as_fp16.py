"""
Stores an ONNX model's float32 weights as float16 and casts them back to float32 when the model
loads, so the file is half the size and every operation still runs in float32 (onnxruntime-web's
WASM backend has no float16 kernels for most operations, and does have Cast).

Used once, 2026-12-18, on RTMPose-m body7 (client/public/models/README-rtmpose.md):
  python -I store_weights_as_fp16.py end2end.onnx rtmpose-m-body7.onnx
54.3MB -> 27.2MB. On 1,228 Penn Action frames the wrists within 0.2 torso were 70.6% against the
original's 70.4%, median error identical; an int8 dynamic quantization of the same model was tried
and broke it (2.0%), so it is not used.
"""
import onnx, numpy as np, sys
from onnx import numpy_helper, helper, TensorProto
src, dst = sys.argv[1], sys.argv[2]
m = onnx.load(src)
g = m.graph
casts = []; newinits = []
for init in list(g.initializer):
    if init.data_type == TensorProto.FLOAT and np.prod(init.dims) >= 16:
        arr = numpy_helper.to_array(init).astype(np.float16)
        name = init.name
        h = numpy_helper.from_array(arr, name + "__fp16")
        newinits.append(h)
        casts.append(helper.make_node("Cast", [name + "__fp16"], [name], to=TensorProto.FLOAT, name=name + "__cast"))
        g.initializer.remove(init)
g.initializer.extend(newinits)
nodes = casts + list(g.node)
del g.node[:]
g.node.extend(nodes)
onnx.checker.check_model(m)
onnx.save(m, dst)
print("cast", len(casts))
