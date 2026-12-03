import fs from "node:fs/promises";

// Minimal PDF 1.4 generator that embeds JPEG byte streams via the DCTDecode filter.
// This is byte-for-byte: the JPEG is dropped straight into the PDF as an image XObject,
// with no decode/re-encode, so quality is identical to the source JPG.
//
// Page size is derived from the JPEG pixel dimensions: pixels / 300 DPI * 72 pt/in.
// Each input JPEG becomes one page.
//
// Only what's needed for our pipeline. No fonts, no metadata, no extra dictionaries.

const PDF_DPI = 300;
const POINTS_PER_INCH = 72;

export async function buildPrintPdf(jpgPaths, outputPath) {
  if (!Array.isArray(jpgPaths) || jpgPaths.length === 0) {
    throw new Error("buildPrintPdf needs at least one JPG path.");
  }

  const pages = [];
  for (const p of jpgPaths) {
    const bytes = await fs.readFile(p);
    const info = readJpegInfo(bytes);
    pages.push({ bytes, ...info });
  }

  const chunks = [];
  const offsets = []; // offsets[objectId] = byte offset in the PDF
  let cursor = 0;

  function pushRaw(buf) {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, "binary");
    chunks.push(b);
    cursor += b.length;
  }

  function pushObj(id, body) {
    offsets[id] = cursor;
    pushRaw(`${id} 0 obj\n${body}\nendobj\n`);
  }

  function pushStreamObj(id, dictBody, streamBytes) {
    offsets[id] = cursor;
    pushRaw(`${id} 0 obj\n${dictBody}\nstream\n`);
    pushRaw(streamBytes);
    pushRaw("\nendstream\nendobj\n");
  }

  // Header. The binary marker (4 high bytes) signals to readers that this PDF
  // contains binary data and should not be treated as ASCII.
  pushRaw("%PDF-1.4\n%");
  pushRaw(Buffer.from([0xff, 0xff, 0xff, 0xff]));
  pushRaw("\n");

  // Allocate object IDs:
  //   1 = Catalog, 2 = Pages tree, then per page: imageXObject, contentStream, pageObject
  const imageIds = [];
  const contentIds = [];
  const pageIds = [];
  let nextId = 3;
  for (let i = 0; i < pages.length; i++) {
    imageIds.push(nextId++);
    contentIds.push(nextId++);
    pageIds.push(nextId++);
  }
  const lastId = nextId - 1;

  pushObj(1, "<< /Type /Catalog /Pages 2 0 R >>");

  const kidsRefs = pageIds.map((id) => `${id} 0 R`).join(" ");
  pushObj(2, `<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>`);

  for (let i = 0; i < pages.length; i++) {
    const { bytes, width: pxW, height: pxH, components } = pages[i];
    const colorSpace =
      components === 4 ? "/DeviceCMYK" : components === 1 ? "/DeviceGray" : "/DeviceRGB";

    // Page dimensions in PDF points (1 inch = 72 pt). Reader will lay out at correct
    // physical size when the input is exported at 300 DPI.
    const pageW = round((pxW / PDF_DPI) * POINTS_PER_INCH);
    const pageH = round((pxH / PDF_DPI) * POINTS_PER_INCH);

    // Image XObject: embed JPEG via DCTDecode — no recompression.
    const imageDict =
      `<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} ` +
      `/ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`;
    pushStreamObj(imageIds[i], imageDict, bytes);

    // Content stream: draw the image at full page size. The image is treated as a
    // 1×1 unit square; the cm matrix scales it to page dimensions.
    const contentText = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBuf = Buffer.from(contentText, "binary");
    pushStreamObj(
      contentIds[i],
      `<< /Length ${contentBuf.length} >>`,
      contentBuf
    );

    // Page object referencing the image XObject and content stream.
    pushObj(
      pageIds[i],
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << /Im0 ${imageIds[i]} 0 R >> >> ` +
        `/Contents ${contentIds[i]} 0 R >>`
    );
  }

  // Cross-reference table. Each entry must be exactly 20 bytes.
  const xrefOffset = cursor;
  pushRaw(`xref\n0 ${lastId + 1}\n`);
  pushRaw("0000000000 65535 f \n"); // Object 0 (free)
  for (let id = 1; id <= lastId; id++) {
    pushRaw(String(offsets[id]).padStart(10, "0") + " 00000 n \n");
  }

  // Trailer + startxref + EOF.
  pushRaw(`trailer\n<< /Size ${lastId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  await fs.writeFile(outputPath, Buffer.concat(chunks));
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}

// Walk JPEG markers to locate the first SOFn segment and read width/height/components.
// Reference: https://www.w3.org/Graphics/JPEG/itu-t81.pdf (Annex B)
export function readJpegInfo(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error("Not a JPEG (missing SOI).");
  }
  let i = 2;
  while (i < buffer.length) {
    if (buffer[i] !== 0xff) {
      throw new Error(`Invalid JPEG marker prefix at offset ${i}.`);
    }
    // Fill bytes (0xFF) before the marker — skip them.
    while (i < buffer.length && buffer[i] === 0xff) i++;
    if (i >= buffer.length) throw new Error("Truncated JPEG: marker byte missing.");
    const marker = buffer[i++];

    // Markers without a length: SOI (D8), EOI (D9), RST0-7 (D0-D7), TEM (01).
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
    if (marker >= 0xd0 && marker <= 0xd7) continue;

    // All other markers have a 2-byte length (includes the length field itself).
    if (i + 2 > buffer.length) throw new Error("Truncated JPEG: missing segment length.");
    const segmentLength = buffer.readUInt16BE(i);

    // SOFn markers carry frame dimensions. C0-CF except C4 (DHT), C8 (JPG reserved), CC (DAC).
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof) {
      // Segment layout: length(2) + precision(1) + height(2) + width(2) + components(1) + ...
      if (i + segmentLength > buffer.length) throw new Error("Truncated SOF segment.");
      const precision = buffer[i + 2];
      const height = buffer.readUInt16BE(i + 3);
      const width = buffer.readUInt16BE(i + 5);
      const components = buffer[i + 7];
      return { width, height, precision, components };
    }

    i += segmentLength;
  }
  throw new Error("JPEG SOF marker not found.");
}
