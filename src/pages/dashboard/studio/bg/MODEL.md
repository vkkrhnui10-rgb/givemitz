# Background removal: model, licence, hosting

Status: **built, OFF unless the deployment sets `VITE_GM_BG_MODEL`**. Not to be switched on in a paid product until
the owner decides on the licence question below.

## What runs
- Model: **IS-Net "isnet-general-use"** (DIS, Qin et al., ECCV 2022), the ONNX export distributed by rembg
  (`https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx`, 178,648,008 bytes),
  **dynamically quantized to uint8** with onnxruntime.quantization (46,360,717 bytes,
  sha256 `f1b1c6f7656e532627697afc989d953be1e7ef8f55a718f3611e8c9fd50cdef7`).
- Runtime: onnxruntime-web 1.23.2 (MIT), WASM backend, in a Web Worker. Input 1×3×1024×1024, value/max − 0.5.
- Lazy: nothing is fetched until someone taps "remove background". The model is kept in Cache Storage
  (`gm-bg-model-v1`) and checked against the manifest's sha256 before it runs. Photos never leave the device.

## Hosting
`VITE_GM_BG_MODEL` = a folder (same origin) with `manifest.json` `{ parts: [...], sha256 }` and the model split
into parts (each under 25 MB, so ordinary static hosting and the preview can serve them). Weights are **not in
this repository**.

## Licence (open question for the owner)
- IS-Net code: Apache-2.0 (github.com/xuebinqin/DIS, README: "Our code and evaluation metric use Apache License 2.0").
- The **weights carry no licence of their own**. They were trained on DIS5K, whose terms say the dataset is for
  non-commercial research and education. Whether that reaches a model trained on it is a legal question, not a
  technical one. rembg's own code is MIT; its model files are the authors' weights.
- Compared: BiRefNet (MIT, stated for the project and its weights) passed on quality but is 224 MB and took
  ~17 s per photo natively on a 4-core server (minutes on a phone). U²-Net (Apache-2.0 repository) and U²-Netp
  were weaker on people (lost arms, mist kept around a person). RMBG-1.4/2.0 are non-commercial; the imgly
  wrapper is AGPL; neither was used.

## Measured (server, this branch's test harness)
- Quality, 6 test photos (girl with raised arms, hair from behind, three people side by side, tiger in leaves,
  car with a person, food): IS-Net kept arms, hair and both car and person; uint8 vs full model IoU 0.92–0.998.
- WASM, one thread, server core: model load 0.4–0.6 s, one photo ~12 s; peak memory ~1.2 GB.
  4 threads (needs a cross-origin isolated page): ~6 s. A mid-range phone: estimated 20–40 s, not measured.
- Download on first use: model 46 MB + runtime 11.9 MB (about 3 MB if the host compresses wasm).

Not checked: a real phone (speed, memory; older iPhones may run out of memory), real school group photos.
