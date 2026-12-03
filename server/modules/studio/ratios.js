// Export targets — identical to poster-otomasyon (photoshopExportService.js):
// 300 DPI, long edge 7500 px for ratio sizes, true ISO A-series pixel sizes.

export const VERTICAL = [
  { key: "2:3", folder: "2x3", width: 5000, height: 7500 },
  { key: "3:4", folder: "3x4", width: 5625, height: 7500 },
  { key: "4:5", folder: "4x5", width: 6000, height: 7500 },
  { key: "5:7", folder: "5x7", width: 5357, height: 7500 },
  { key: "11:14", folder: "11x14", width: 5893, height: 7500 },
  { key: "11:17", folder: "11x17", width: 4853, height: 7500 },
  { key: "7:10", folder: "7x10", width: 5250, height: 7500 },
  { key: "A4", folder: "A4", width: 2480, height: 3508 },
  { key: "A3", folder: "A3", width: 3508, height: 4961 },
  { key: "A2", folder: "A2", width: 4961, height: 7016 },
  { key: "A1", folder: "A1", width: 7016, height: 9933 },
  { key: "A0", folder: "A0", width: 9933, height: 14043 }
];

export const HORIZONTAL = [
  { key: "3:2", folder: "3x2", width: 7500, height: 5000 },
  { key: "4:3", folder: "4x3", width: 7500, height: 5625 },
  { key: "5:4", folder: "5x4", width: 7500, height: 6000 },
  { key: "7:5", folder: "7x5", width: 7500, height: 5357 },
  { key: "14:11", folder: "14x11", width: 7500, height: 5893 },
  { key: "17:11", folder: "17x11", width: 7500, height: 4853 },
  { key: "10:7", folder: "10x7", width: 7500, height: 5250 },
  { key: "A4", folder: "A4", width: 3508, height: 2480 },
  { key: "A3", folder: "A3", width: 4961, height: 3508 },
  { key: "A2", folder: "A2", width: 7016, height: 4961 },
  { key: "A1", folder: "A1", width: 9933, height: 7016 },
  { key: "A0", folder: "A0", width: 14043, height: 9933 }
];

export const SQUARE = [{ key: "1:1", folder: "1x1", width: 7500, height: 7500 }];

export function ratiosFor(orientation) {
  if (orientation === "horizontal") return HORIZONTAL;
  if (orientation === "square") return SQUARE;
  return VERTICAL;
}

export function exportFileNames(position) {
  const suffix = position === 1 ? "" : `-${position}`;
  return { jpg: `artwork${suffix}.jpg`, pdf: `print${suffix}.pdf` };
}
