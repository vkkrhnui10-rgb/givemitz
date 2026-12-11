# Rewrites the fixed 1024x1024 BEN3 ONNX graph to run at another size S (multiple of 16).
import sys, onnx, numpy as np
from onnx import numpy_helper
src, dst, S = sys.argv[1], sys.argv[2], int(sys.argv[3])
g0 = 64; g = S // 16; T0 = g0 * g0; T = g * g
m = onnx.load(src); G = m.graph
def setv(name, arr):
    for i, init in enumerate(G.initializer):
        if init.name == name:
            G.initializer[i].CopyFrom(numpy_helper.from_array(np.array(arr, dtype=numpy_helper.to_array(init).dtype), name)); return
    raise KeyError(name)
setv('val_4', [1, 768, T]); setv('val_57', [T, 32])
for n in ['val_71']: setv(n, [1, T + 5, 12, 64])
setv('val_140', [-1, T + 5, 64]); setv('val_143', [1, 12, 64, T + 5]); setv('val_157', [1, -1, T + 5, 64]); setv('val_162', [1, T + 5, -1])
setv('val_84', [5, T]); setv('val_1334', [1, 768, g, g])
setv('val_1390', [1, 256, g, g]); setv('val_1418', [1, 256, 2 * g, 2 * g]); setv('val_1446', [1, 256, 4 * g, 4 * g])
setv('val_1482', [1, 64, S, S]); setv('val_1494', [1, 1, S, S])
# RoPE coordinates: rebuild the 64x64 grid table for a g x g grid
mul2 = numpy_helper.to_array([i for i in G.initializer if i.name == 'mul_2'][0])
c0 = (np.arange(g0) + 0.5) / g0 * 2 - 1
freq = mul2[0, 0, :] / c0[0]
assert np.allclose(mul2[T0 - 1, 1, :], c0[-1] * freq, atol=1e-4)
c = (np.arange(g) + 0.5) / g * 2 - 1
yy, xx = np.meshgrid(c, c, indexing='ij')
new = np.stack([yy.ravel()[:, None] * freq, xx.ravel()[:, None] * freq], 1).astype(mul2.dtype)
assert np.allclose(new[:g, :, :] if g == g0 else mul2[:1], mul2[:g] if g == g0 else mul2[:1], atol=1e-4)
setv('mul_2', new)
for v in list(G.input) + list(G.output):
    d = v.type.tensor_type.shape.dim; d[2].dim_value = S; d[3].dim_value = S
del G.value_info[:]
onnx.save(m, dst); print('ok', dst, S, T)
