# Receipt reader models

What the phone's own receipt reader runs (`src/app/features/shopping/receipt-ocr.ts`): PaddleOCR's **PP-OCRv6 tiny**
models, as converted to ONNX and published by RapidOCR 3.10. They read Chinese, English, Vietnamese and other Latin
languages. Kept in `packages/frontend/ocr-models/ppocr-v6-tiny/` and served with the app under `ocr/ppocr-v6-tiny/` (angular.json) and fetched only when a receipt is first read.

| File | What | From | SHA-256 |
|---|---|---|---|
| `det.onnx` | Finds the lines of text (1.8 MB) | `onnx/PP-OCRv6/det/PP-OCRv6_det_tiny.onnx` | `f42c0fbd294d95eac1a550e131b277dac97462c8025fa4b6c3cec1b7894bd3d5` |
| `rec.onnx` | Reads each line (4.4 MB) | `onnx/PP-OCRv6/rec/PP-OCRv6_rec_tiny.onnx` | `e16e242de5937ad92609223f19bc2aff3727ee40b095f996907c24749bad251b` |
| `keys.txt` | The 6,904 characters `rec.onnx` reads, one per line, taken from its own `character` metadata | `rec.onnx` | |

Downloaded from `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/` on 2026-12-22; the hashes are the
ones RapidOCR 3.10.1 lists in its `default_models.yaml`.

**Licence:** Apache License 2.0 (`LICENSE`, here). The model weights are © Baidu and the PaddleOCR authors (PaddleOCR,
https://github.com/PaddlePaddle/PaddleOCR); the ONNX conversion is by the RapidOCR authors
(https://github.com/RapidAI/RapidOCR). Not changed by HomeHub.

To change models: put the new files here under a new folder name (the service worker keeps `ocr/` files for good, by
name), point `MODELS` in `receipt-ocr.ts` and angular.json at it, and check them on real receipts first.
