# 📐 PDF2DXF — vector PDF to DXF, free & private

**Live:** https://suguobin.com/pdf2dxf/

Drop a vector PDF drawing (CAD export, mould/part drawing, floor plan) and get a **DXF that opens in AutoCAD, LibreCAD, DraftSight or QCAD** — converted entirely in your browser. No upload, no signup, no tracking.

## How to use
1. Open the live page and drop a PDF (or click **▶ Try a sample**).
2. Pick the page, units (mm / inch / PDF points) and drawing scale (e.g. `10` for a drawing plotted at 1:10).
3. Check the preview and entity counts, then **⬇ Download DXF**.

## What it converts
- Lines, polylines, rectangles, closed shapes (stroke and fill outlines)
- Bézier curves → polylines; round curves → true DXF `CIRCLE`s
- Text → DXF `TEXT` with position, height and rotation (non-ASCII as `\U+XXXX`, e.g. 中文 with a SimSun style; Ø ± ° as AutoCAD `%%c %%p %%d`)
- Dashed strokes → `DASHED` linetype
- Rotated pages (`/Rotate` 90/180/270) come out the way your PDF viewer shows them
- Nested transforms (save/restore, `cm`, Form XObjects) — rotated/scaled groups land in the right place
- One layer per stroke colour (`PDF_RRGGBB`), text on layer `TEXT`
- Output: ASCII DXF R12 (AC1009), the most widely compatible flavour

## Changelog
- **v3** — download works around preview-frame blocking (notice + open-in-new-tab; feedback from @zhiqing), pdf.js self-hosted (no CDN, faster in China), rotated pages, dashed lines, CJK text style, AutoCAD symbol codes, UI follows browser language.
- **v2** — side-by-side / overlay preview of original PDF vs extracted geometry (feedback from @duc-34).
- **v1** — first release.

## Known limits
- Scanned / raster PDFs are not supported (no vectorising / OCR) — images are skipped.
- Exact dash patterns, line widths, hatches and arcs-as-ARC are not preserved (curves become polylines unless they are full circles).
- Text uses the default STANDARD style; fonts are not mapped.
- Clipping paths are ignored, so geometry hidden by a clip can appear.

## Develop / test
```bash
npm install            # pdfjs-dist for the headless test
pip install ezdxf reportlab
python3 test/make_pdfs.py   # regenerates sample.pdf
npm test               # converts sample.pdf headless and validates the DXF with ezdxf
```
Core logic lives in `converter.js` (pure ES module, used by both the page and the Node test).

## Credits
Built with AI (**Hark**) during **Merry Shipmas 2026** by Guobin Su. Uses [pdf.js](https://mozilla.github.io/pdf.js/) 4.10.38 (Apache-2.0), self-hosted in `vendor/pdfjs/`.
Feedback → [GitHub issues](https://github.com/suguobin2021/pdf2dxf/issues).

MIT License.
