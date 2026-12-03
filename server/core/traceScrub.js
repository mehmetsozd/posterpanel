// Trace scrubbing + auditing for every file that leaves the Mac.
//
// Photoshop output carries C2PA content credentials (APP11/JUMBF), EXIF with
// "Adobe Photoshop (Macintosh)", Photoshop IRB (APP13, printer settings), XMP
// with DocumentIDs that are identical for every render of the same PSD (=
// links both shops), and MP4 XMP history with local timezone. This module:
//
//   scrubJpeg   lossless: drops every APPn/COM segment, keeps the entropy-coded
//               image untouched, writes a fresh neutral JFIF header and keeps
//               the ICC profile only if it is a well-known standard profile.
//   scrubMp4    stream-copy remux via ffmpeg: no container metadata, no XMP,
//               no SEI NAL units, neutral handler names, zeroed timestamps.
//   auditFile   independent verification; used by studio before Drive upload
//               and again by publisher before Etsy upload.
//
// Lives in core/ (no Mac dependencies) so the publisher can run auditFile().

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Byte patterns that must never appear outside allowed segments. Matched
// case-insensitively on latin1 text.
const BASE_FORBIDDEN = [
  "adobe",
  "photoshop",
  "macintosh",
  "mac os",
  "xmpmeta",
  "xmp.did",
  "xmp.iid",
  "c2pa",
  "jumbf",
  "mainconcept",
  "amecommand",
  "exif\u0000",
  "8bim",
  "/users/",
  "lavf",
  "lavc"
];

// Well-known ICC profiles that are byte-identical across millions of files and
// therefore carry no identifying information.
const ALLOWED_ICC_DESCRIPTIONS = ["sRGB IEC61966-2.1", "Display P3", "Adobe RGB (1998)"];

const JFIF_300_DPI = Buffer.from([
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x01, 0x01, 0x2c, 0x01, 0x2c, 0x00, 0x00
]);

export function forbiddenPatterns(extra = []) {
  const local = [];
  // On the Mac the account and machine names are traces too.
  try {
    const user = os.userInfo().username;
    if (user && user.length >= 4) local.push(user.toLowerCase());
  } catch {}
  const host = os.hostname().split(".")[0];
  if (host && host.length >= 4) local.push(host.toLowerCase());
  return [...new Set([...BASE_FORBIDDEN, ...local, ...extra.map((p) => String(p).toLowerCase())])];
}

// ── JPEG ────────────────────────────────────────────────────────────────────

function* jpegSegments(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new Error("JPEG değil (SOI yok).");
  let i = 2;
  while (i < buffer.length) {
    if (buffer[i] !== 0xff) throw new Error(`Geçersiz JPEG marker (offset ${i}).`);
    while (buffer[i] === 0xff) i++;
    const marker = buffer[i++];
    if (marker === 0xd9) return;
    if (marker === 0xda) {
      // SOS: header + entropy-coded data until EOI — yield the rest verbatim.
      yield { marker, start: i - 2, end: buffer.length, isScan: true };
      return;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    const length = buffer.readUInt16BE(i);
    yield { marker, start: i - 2, end: i + length, dataStart: i + 2 };
    i += length;
  }
}

function sofComponents(buffer) {
  for (const seg of jpegSegments(buffer)) {
    const m = seg.marker;
    const isSof = (m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (isSof) return { components: buffer[seg.dataStart + 5], width: buffer.readUInt16BE(seg.dataStart + 3), height: buffer.readUInt16BE(seg.dataStart + 1) };
  }
  throw new Error("JPEG SOF bulunamadı.");
}

function iccDescription(segmentBytes) {
  const text = segmentBytes.toString("latin1");
  return ALLOWED_ICC_DESCRIPTIONS.find((desc) => text.includes(desc)) || null;
}

function isIccSegment(buffer, seg) {
  return seg.marker === 0xe2 && buffer.toString("latin1", seg.dataStart, seg.dataStart + 11) === "ICC_PROFILE";
}

export function scrubJpeg(buffer) {
  const { components } = sofComponents(buffer);
  const out = [Buffer.from([0xff, 0xd8])];
  const iccSegments = [];
  let adobeSegment = null;
  let iccDropped = false;

  for (const seg of jpegSegments(buffer)) {
    const bytes = buffer.subarray(seg.start, seg.end);
    if (seg.isScan) {
      out.push(bytes);
      continue;
    }
    if (isIccSegment(buffer, seg)) {
      iccSegments.push(bytes);
      continue;
    }
    if (seg.marker === 0xee) {
      adobeSegment = bytes;
      continue;
    }
    if ((seg.marker >= 0xe0 && seg.marker <= 0xef) || seg.marker === 0xfe) continue;
    out.push(bytes);
  }

  // APP14 "Adobe" carries the colour transform. For 3-component YCbCr it is
  // redundant with JFIF and can go; for CMYK/YCCK it is required, so we keep
  // it (the audit allows exactly this case).
  const header = [];
  if (components === 3) {
    if (adobeSegment) {
      const transform = adobeSegment[adobeSegment.length - 1];
      if (transform !== 1) throw new Error("Bu JPEG RGB (dönüşümsüz) kodlanmış; kayıpsız temizlenemiyor.");
    }
    header.push(JFIF_300_DPI);
  } else if (adobeSegment) {
    header.push(adobeSegment);
  }

  if (iccSegments.length) {
    const allBytes = Buffer.concat(iccSegments);
    if (iccDescription(allBytes)) header.push(...iccSegments);
    else iccDropped = true;
  }

  out.splice(1, 0, ...header);
  return { buffer: Buffer.concat(out), iccDropped };
}

function auditJpeg(buffer, patterns) {
  const findings = [];
  const { components } = sofComponents(buffer);
  for (const seg of jpegSegments(buffer)) {
    if (seg.isScan) break;
    const m = seg.marker;
    if (isIccSegment(buffer, seg)) {
      // Multi-chunk ICC: only the first chunk has the description; check the
      // combined profile once.
      continue;
    }
    if (m === 0xe0) {
      const id = buffer.toString("latin1", seg.dataStart, seg.dataStart + 5);
      if (id !== "JFIF\u0000") findings.push({ issue: `Beklenmeyen APP0 bloğu (${id.trim()})` });
      continue;
    }
    if (m === 0xee && components === 4) continue;
    if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) {
      findings.push({ issue: `Metadata bloğu: ${markerName(m)}` });
      continue;
    }
    const hit = findPattern(buffer.subarray(seg.start, seg.end), patterns);
    if (hit) findings.push({ issue: `"${hit}" izi (${markerName(m)})` });
  }

  const icc = [];
  for (const seg of jpegSegments(buffer)) {
    if (seg.isScan) break;
    if (isIccSegment(buffer, seg)) icc.push(buffer.subarray(seg.start, seg.end));
  }
  if (icc.length && !iccDescription(Buffer.concat(icc))) {
    findings.push({ issue: "Standart dışı ICC renk profili" });
  }
  return findings;
}

function markerName(m) {
  if (m >= 0xe0 && m <= 0xef) return `APP${m - 0xe0}`;
  if (m === 0xfe) return "COM";
  return `0x${m.toString(16)}`;
}

// ── PNG ─────────────────────────────────────────────────────────────────────

// Image-defining chunks only. Dropped: tEXt/zTXt/iTXt (XMP, "Software"),
// eXIf, tIME, iCCP (custom profiles can carry device names), caBX (C2PA) and
// any other ancillary/private chunk.
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "pHYs", "sBIT", "bKGD", "acTL", "fcTL", "fdAT"]);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function* pngChunks(buffer) {
  let i = 8;
  while (i + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(i);
    const type = buffer.toString("latin1", i + 4, i + 8);
    yield { type, start: i, end: i + 12 + length };
    i += 12 + length;
    if (type === "IEND") return;
  }
}

export function scrubPng(buffer) {
  const kept = [PNG_SIGNATURE];
  let iccDropped = false;
  for (const chunk of pngChunks(buffer)) {
    if (chunk.type === "iCCP") iccDropped = true;
    if (PNG_KEEP.has(chunk.type)) kept.push(buffer.subarray(chunk.start, chunk.end));
  }
  return { buffer: Buffer.concat(kept), iccDropped };
}

function auditPng(buffer, patterns) {
  const findings = [];
  for (const chunk of pngChunks(buffer)) {
    if (!PNG_KEEP.has(chunk.type)) {
      findings.push({ issue: `Metadata bloğu: ${chunk.type}` });
      continue;
    }
    if (chunk.type === "IDAT" || chunk.type === "fdAT") continue;
    const hit = findPattern(buffer.subarray(chunk.start, chunk.end), patterns);
    if (hit) findings.push({ issue: `"${hit}" izi (${chunk.type})` });
  }
  return findings;
}

// ── MP4 ─────────────────────────────────────────────────────────────────────

let ffmpegPathPromise = null;
async function resolveFfmpeg() {
  ffmpegPathPromise ||= import("ffmpeg-static")
    .then((m) => m.default)
    .catch(() => {
      throw new Error("ffmpeg-static kurulu değil (npm install).");
    });
  return ffmpegPathPromise;
}

export async function scrubMp4(inputPath, outputPath) {
  const ffmpeg = await resolveFfmpeg();
  await execFileAsync(
    ffmpeg,
    [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", inputPath,
      "-map", "0:v:0", "-map", "0:a?",
      "-c", "copy",
      // SEI NAL units can carry encoder strings; they are not needed to decode.
      "-bsf:v", "filter_units=remove_types=6",
      "-map_metadata", "-1",
      "-map_chapters", "-1",
      "-metadata:s:v", "handler_name=VideoHandler",
      "-metadata:s:a", "handler_name=SoundHandler",
      "-metadata:s", "language=und",
      "-fflags", "+bitexact",
      "-flags:v", "+bitexact",
      "-flags:a", "+bitexact",
      "-movflags", "+faststart",
      outputPath
    ],
    { maxBuffer: 16 * 1024 * 1024 }
  );
}

// Walk top-level and container boxes; collect everything except media data.
function* mp4Boxes(buffer, start = 0, end = buffer.length, depth = 0) {
  const containers = new Set(["moov", "trak", "mdia", "minf", "stbl", "udta", "edts", "dinf", "meta"]);
  let i = start;
  while (i + 8 <= end) {
    let size = buffer.readUInt32BE(i);
    const type = buffer.toString("latin1", i + 4, i + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(i + 8));
      header = 16;
    } else if (size === 0) {
      size = end - i;
    }
    if (size < header || i + size > end) break;
    yield { type, start: i, end: i + size, header, depth };
    if (containers.has(type)) {
      const childStart = type === "meta" ? i + header + 4 : i + header;
      yield* mp4Boxes(buffer, childStart, i + size, depth + 1);
    }
    i += size;
  }
}

// ffmpeg always writes udta › meta › (hdlr "mdir" + empty ilst): a generic,
// empty iTunes metadata shell. Anything beyond that is real metadata.
function isEmptyMetadataShell(buffer, box) {
  const allowed = box.type === "udta" ? ["meta"] : ["hdlr", "ilst"];
  const childStart = box.type === "meta" ? box.start + box.header + 4 : box.start + box.header;
  for (const child of mp4Boxes(buffer, childStart, box.end, 99)) {
    if (child.depth !== 99) continue;
    if (!allowed.includes(child.type)) return false;
    if (child.type === "ilst" && child.end - child.start > 8) return false;
  }
  return true;
}

function auditMp4(buffer, patterns) {
  const findings = [];
  for (const box of mp4Boxes(buffer)) {
    if (box.type === "mdat") continue;
    if (box.type === "uuid") findings.push({ issue: "uuid kutusu (XMP olabilir)" });
    if ((box.type === "udta" || box.type === "meta") && !isEmptyMetadataShell(buffer, box)) {
      findings.push({ issue: `${box.type} metadata kutusu dolu` });
    }
    if (box.type === "mvhd" || box.type === "tkhd" || box.type === "mdhd") {
      const version = buffer[box.start + box.header];
      const created = version === 1
        ? Number(buffer.readBigUInt64BE(box.start + box.header + 4))
        : buffer.readUInt32BE(box.start + box.header + 4);
      if (created !== 0) findings.push({ issue: `${box.type} gerçek oluşturma zamanı taşıyor` });
    }
    const isContainer = ["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf"].includes(box.type);
    if (!isContainer) {
      const hit = findPattern(buffer.subarray(box.start, box.end), patterns);
      if (hit) findings.push({ issue: `"${hit}" izi (${box.type})` });
    }
  }
  return findings;
}

// ── PDF ─────────────────────────────────────────────────────────────────────

// Scanning a whole PDF as text would hit short patterns by chance inside
// compressed image data. Instead: the PDF structure (everything outside
// stream…endstream) is pattern-scanned, and each embedded JPEG stream is
// audited as a JPEG.
function auditPdf(buffer, patterns) {
  const findings = [];
  const structure = [];
  let cursor = 0;
  while (cursor < buffer.length) {
    const start = buffer.indexOf("stream\n", cursor, "latin1");
    if (start === -1) {
      structure.push(buffer.subarray(cursor));
      break;
    }
    const dataStart = start + 7;
    const end = buffer.indexOf("\nendstream", dataStart, "latin1");
    if (end === -1) {
      findings.push({ issue: "Bozuk PDF stream" });
      break;
    }
    structure.push(buffer.subarray(cursor, dataStart));
    const data = buffer.subarray(dataStart, end);
    if (data[0] === 0xff && data[1] === 0xd8) {
      for (const f of auditJpeg(data, patterns)) findings.push({ issue: `Gömülü JPEG: ${f.issue}` });
    } else if (data.length < 4096) {
      structure.push(data); // small content streams (drawing operators) are text
    }
    cursor = end + 10;
  }
  const hit = findPattern(Buffer.concat(structure), patterns);
  if (hit) findings.push({ issue: `"${hit}" izi (PDF yapısı)` });
  if (/\/(Producer|Creator|Author|CreationDate|ModDate)\b/.test(Buffer.concat(structure).toString("latin1"))) {
    findings.push({ issue: "PDF bilgi sözlüğü (Producer/Creator/tarih)" });
  }
  return findings;
}

// ── Generic ─────────────────────────────────────────────────────────────────

function findPattern(bytes, patterns) {
  const text = bytes.toString("latin1").toLowerCase();
  return patterns.find((p) => text.includes(p)) || null;
}

export function detectKind(buffer, filePath = "") {
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "jpeg";
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return "png";
  if (buffer.toString("latin1", 4, 8) === "ftyp") return "mp4";
  if (buffer.toString("latin1", 0, 5) === "%PDF-") return "pdf";
  if (buffer.toString("latin1", 0, 1) === "{" || filePath.endsWith(".json")) return "json";
  return "unknown";
}

// Returns { ok, kind, findings: [{ issue }] }. Never modifies the file.
export async function auditFile(filePath, { extraPatterns = [] } = {}) {
  const buffer = await fs.readFile(filePath);
  const kind = detectKind(buffer, filePath);
  const patterns = forbiddenPatterns(extraPatterns);
  let findings;
  if (kind === "jpeg") findings = auditJpeg(buffer, patterns);
  else if (kind === "png") findings = auditPng(buffer, patterns);
  else if (kind === "mp4") findings = auditMp4(buffer, patterns);
  else if (kind === "pdf") findings = auditPdf(buffer, patterns);
  else if (kind === "json") {
    const hit = findPattern(buffer, patterns);
    findings = hit ? [{ issue: `"${hit}" izi` }] : [];
  } else findings = [{ issue: "Tanınmayan dosya türü" }];
  return { ok: findings.length === 0, kind, file: path.basename(filePath), findings };
}

// Scrubs src into dst (may be the same path). Returns notes for the UI.
export async function scrubFile(srcPath, dstPath) {
  const buffer = await fs.readFile(srcPath);
  const kind = detectKind(buffer, srcPath);
  await fs.mkdir(path.dirname(dstPath), { recursive: true });
  if (kind === "jpeg") {
    const { buffer: clean, iccDropped } = scrubJpeg(buffer);
    await fs.writeFile(dstPath, clean);
    return { kind, iccDropped };
  }
  if (kind === "png") {
    const { buffer: clean, iccDropped } = scrubPng(buffer);
    await fs.writeFile(dstPath, clean);
    return { kind, iccDropped };
  }
  if (kind === "mp4") {
    const tmp = `${dstPath}.scrub-${process.pid}.mp4`;
    try {
      await scrubMp4(srcPath, tmp);
      await fs.rename(tmp, dstPath);
    } finally {
      await fs.rm(tmp, { force: true });
    }
    return { kind };
  }
  throw new Error(`Temizlenemeyen dosya türü: ${path.basename(srcPath)}`);
}
