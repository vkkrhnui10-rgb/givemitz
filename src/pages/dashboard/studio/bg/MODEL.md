# Background removal: model, licence, hosting

## First, without any model: logos and graphics on a plain background (`flat.ts`)
The owner's main use is logos. A logo on white, on one colour, on paper or on a soft gradient is handled with no
model and no download, on every device, in about 0.1–0.4 s: the background is read from the picture's edges (a
smooth guess across the picture), every pixel is measured against it, and only the logo's own colours are kept:
edge pixels take the colour of the logo beside them with an opacity measured along the line between that colour
and the background (no halo, no stray tint), tiny islands of noise are dropped, and a logo drawn in up to six flat
colours is snapped to exactly those colours (JPEG noise and paper grain go). A logo with gradients or photo
content keeps its own shades. Pictures whose edges
are not plain return null and go to the model below, if the deployment has one.
Enclosed areas in the background's colour are the one real ambiguity (the inside of an "O" is background, white
text in a red badge is logo). `auto` removes areas shaped like letter insides; the editor then offers
automatic / remove / keep, recomputed from the original picture.
Measured on 10 test logos with known answers (white JPEG, white text in a badge, letter holes on grey, blue
background, photographed paper with vignette, thin lines, gradient on black, low resolution, white-filled shield,
logo over a photo): with the right inside-areas choice, IoU 0.979–1.000 on the nine plain ones (BEN3: 0.23–1.00,
mean 0.84; IS-Net mean 0.87). On automatic it misses the inside of outlined circles (the user picks "remove").
This part is always on; it needs nothing from the integrator.


Status: **chosen by the owner (2026-12-11): BEN3.** Built, OFF unless the deployment sets `VITE_GM_BG_MODEL`.
Weights are not in this repository.

## To turn it on (integrator, in a release the owner approves)
1. Merge the dependency request `5915675` (onnxruntime-web 1.23.2, exact).
2. Build the model files: download rembg's `ben3.onnx` (link below, check its size 434,057,333 bytes), run
   `python3 tools/ben3_resize.py ben3.onnx ben3-384.onnx 384` then `python3 tools/w16.py ben3-384.onnx ben3-384-w16.onnx`,
   and check the sha256 below. Split it into 24 MB parts (`split -b 24000000 -d -a 2 ben3-384-w16.onnx part`, add `.bin`).
3. Host the parts, `manifest.json` (fields below) and both licence files in one folder on the app's own origin,
   with long cache headers. Set `VITE_GM_BG_MODEL` to that folder at build time.
4. Optional, faster: serve the app cross-origin isolated (COOP `same-origin`, COEP `require-corp`) so the worker
   can use up to 4 threads (about 3x faster).
5. Check on a real iPhone and Android phone before the release: speed, memory, and a few real photos.

## What runs
- Model: **BEN3** by Prama LLC (github.com/PramaLLC/BEN3), the public "hypothesis generator": a DINOv3 ViT-B/16
  encoder with a DPT-style decoder. Source file: the FP32 ONNX export mirrored by rembg
  (`https://github.com/danielgatis/rembg/releases/download/v0.0.0/ben3.onnx`, 434,057,333 bytes, 1024×1024).
- Two changes, both made with the scripts in `tools/` (Python, `onnx` + `numpy`):
  1. `ben3_resize.py ben3.onnx ben3-384.onnx 384` rewrites the graph's fixed shapes and its rotary position table
     to run at **384×384** (the network works at any multiple of 16; the authors' own tools accept 256–2048).
     Rewriting at 1024 reproduces the original output exactly (checked).
  2. `w16.py ben3-384.onnx ben3-384-w16.onnx` stores the weights as fp16 and casts them back to fp32 when the
     model loads, so the file is half the size and the maths is unchanged (masks identical to fp32, IoU 1.000).
- Result: **218,070,208 bytes**, sha256 `2d33d23e74ae36b2ee5a78365829085491afe9159405e481e2ca9fd34c1a4924`.
- Runtime: onnxruntime-web 1.23.2 (MIT), WASM backend, in a Web Worker. Input 1×3×384×384, ImageNet mean/std;
  output is already 0..1. All of this comes from `manifest.json`, so another model can be swapped in by hosting.
- Lazy: nothing is fetched until someone taps "remove background". Parts are kept in Cache Storage
  (`gm-bg-<sha>`) and checked against the manifest's sha256 before the model runs. Photos never leave the device.

## Hosting
`VITE_GM_BG_MODEL` = a folder (same origin) with `manifest.json`
`{ parts, sha256, bytes, size, mean, std, output }` and the model split into parts of 24 MB. `bytes` is what a
first tap downloads (model + runtime wasm, 229975749); the editor shows it, with a Wi-Fi hint, before the first download
and skips the notice once the model is on the device. Host
`LICENSE-BEN3.txt` and `LICENSE-DINOv3.md` beside it (the DINOv3 licence must travel with the weights).

## Licence
- BEN3: "The BEN3 implementation and publicly released hypothesis generator are released under the MIT License,
  subject to applicable third-party licensing terms." Trained on Prama LLC's own dataset (~38,000 images), not on
  research-only datasets.
- The encoder is DINOv3 (Meta), under the DINOv3 License: free, worldwide, allows use and redistribution
  including in products; bars military, weapons, nuclear and espionage use and ITAR uses; anyone who distributes
  the weights must include the licence text.
- Rejected on licence: IS-Net (weights carry no licence, trained on DIS5K, which is non-commercial), RMBG-1.4/2.0
  (non-commercial), the imgly wrapper (AGPL), withoutBG Open (own licence, 1.5 GB), MODNet (portraits only).

## Measured (server, 2026-12-11; 14 test photos incl. a close group of four with a known answer)
| model | file | group of 4, IoU vs answer | WASM 1 thread | WASM 4 threads | native 4 threads |
|---|---|---|---|---|---|
| **BEN3 384 (chosen)** | 218 MB | 0.963 | 11.3 s | 3.4 s | 0.8 s |
| BEN3 512 | 218 MB | 0.970 | 22.0 s | 7.8 s | 1.5 s |
| BEN3 1024 (original) | 434 MB | 0.973 | 143 s | 83 s | 9 s |
| IS-Net 1024 (previous) | 90 MB fp16 / 46 MB 8-bit | 0.914 | 15.5 s | 4.2 s | 0.8 s |
| BiRefNet lite | 224 MB | 0.968 | – | – | 8 s, 12 GB memory |
- BEN3 kept every person in every group photo; IS-Net left a smear on a raised arm; BiRefNet lite dropped a person
  in the side-by-side photo and needs 12 GB of memory, too much for a browser.
- 8-bit versions were tried and rejected: IS-Net 8-bit kept sea and rocks around one person; BEN3 8-bit (117 MB)
  dropped a person in a group photo.
- Browser runtime vs server on the same photo: masks agree (IoU 0.996–0.997). Peak memory in the WASM runtime
  ~1.4–1.7 GB.

Not checked: a real phone (speed, memory; older iPhones may run out of memory), WebGPU (should be much faster on
phones that have it, not wired yet), real school photos.
