// Reads pixel dimensions from image headers without decoding (JPEG, PNG, WebP).

export function readImageInfo(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return { format: "jpg", ...jpegSize(buffer) };
  if (buffer.readUInt32BE(0) === 0x89504e47) {
    return { format: "png", width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return { format: "webp", ...webpSize(buffer) };
  }
  throw new Error("Desteklenmeyen görsel türü (JPG, PNG ya da WebP olmalı).");
}

export function orientationOf(width, height) {
  const ratio = width / height;
  if (ratio >= 0.95 && ratio <= 1.05) return "square";
  return ratio > 1 ? "horizontal" : "vertical";
}

function jpegSize(buffer) {
  let i = 2;
  while (i < buffer.length) {
    while (buffer[i] === 0xff) i++;
    const marker = buffer[i++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = buffer.readUInt16BE(i);
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSof) return { height: buffer.readUInt16BE(i + 3), width: buffer.readUInt16BE(i + 5) };
    i += length;
  }
  throw new Error("JPEG boyutu okunamadı.");
}

function webpSize(buffer) {
  const chunk = buffer.toString("ascii", 12, 16);
  if (chunk === "VP8X") {
    return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
  }
  if (chunk === "VP8 ") {
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  throw new Error("WebP boyutu okunamadı.");
}
