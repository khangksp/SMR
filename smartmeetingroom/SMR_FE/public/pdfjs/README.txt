Static assets copied from node_modules/pdfjs-dist (matching the pdfjs-dist version pinned in
package.json). Needed by DocumentAnnotationViewer.tsx (PDF viewer) for embedded-image decoding
(JBIG2/JPEG2000, common in scanned PDFs) and font rendering when a PDF doesn't embed its fonts.

If pdfjs-dist is upgraded, regenerate with (from SMR_FE/):

  rm -rf public/pdfjs/cmaps public/pdfjs/standard_fonts public/pdfjs/wasm
  cp -r node_modules/pdfjs-dist/cmaps public/pdfjs/cmaps
  cp -r node_modules/pdfjs-dist/standard_fonts public/pdfjs/standard_fonts
  mkdir -p public/pdfjs/wasm
  cp node_modules/pdfjs-dist/wasm/jbig2.wasm node_modules/pdfjs-dist/wasm/openjpeg.wasm node_modules/pdfjs-dist/wasm/qcms_bg.wasm public/pdfjs/wasm/
