# Stores large float weights as fp16 and casts them back to fp32 at load (compute stays fp32).
import sys, onnx, numpy as np
from onnx import numpy_helper, helper, TensorProto
m = onnx.load(sys.argv[1]); g = m.graph; casts = []
for init in list(g.initializer):
    if init.data_type == TensorProto.FLOAT and np.prod(init.dims) >= 1024:
        h = numpy_helper.from_array(numpy_helper.to_array(init).astype(np.float16), init.name + '__f16')
        casts.append(helper.make_node('Cast', [h.name], [init.name], to=TensorProto.FLOAT, name=init.name + '__cast'))
        g.initializer.remove(init); g.initializer.append(h)
for c in reversed(casts): g.node.insert(0, c)
onnx.save(m, sys.argv[2]); print(sys.argv[2])
