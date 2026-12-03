// ExtendScript builders. The Photoshop logic is ported 1:1 from
// poster-otomasyon (photoshop*Service.js) — same actions, resampling, sharpen
// and JPEG settings — with the shared helpers deduplicated into PRELUDE.
import { jsxString } from "./bridge.js";

const PRELUDE = (resultPath) => `
#target photoshop
app.displayDialogs = DialogModes.NO;

var RESULT_PATH = ${jsxString(resultPath)};

function esc(v) {
  if (v === null || v === undefined) return 'null';
  return '"' + String(v)
    .replace(/\\\\/g, '\\\\\\\\')
    .replace(/"/g, '\\\\"')
    .replace(/\\n/g, '\\\\n')
    .replace(/\\r/g, '\\\\r')
    .replace(/\\t/g, '\\\\t') + '"';
}

function writeResult(success, message) {
  var file = new File(RESULT_PATH);
  file.encoding = "UTF8";
  file.open("w");
  file.write('{"success":' + (success ? 'true' : 'false') + ',"error":' + esc(message || null) + '}');
  file.close();
}

function closeAllDocuments() {
  while (app.documents.length > 0) {
    app.activeDocument.close(SaveOptions.DONOTSAVECHANGES);
  }
}

function saveJpgQ12(doc, outputPath) {
  var options = new JPEGSaveOptions();
  // Quality 12 = Photoshop max; >=10 uses 4:4:4 chroma (no subsampling).
  options.quality = 12;
  options.embedColorProfile = true;
  options.formatOptions = FormatOptions.STANDARDBASELINE;
  options.matte = MatteType.NONE;
  doc.saveAs(new File(outputPath), options, true, Extension.LOWERCASE);
}

function findAllLayersByName(container, layerName, out) {
  out = out || [];
  for (var i = 0; i < container.layers.length; i++) {
    var layer = container.layers[i];
    if (layer.name === layerName) out.push(layer);
    if (layer.typename === "LayerSet") findAllLayersByName(layer, layerName, out);
  }
  return out;
}

function ensureUnlocked(layer, doc) {
  try { layer.allLocked = false; } catch (e) {}
  try { layer.pixelsLocked = false; } catch (e) {}
  try { layer.positionLocked = false; } catch (e) {}
  try { layer.transparentPixelsLocked = false; } catch (e) {}
  var node = layer.parent;
  while (node && node !== doc) {
    try { node.allLocked = false; } catch (e) {}
    node = node.parent;
  }
}

function px(value) { return value.as("px"); }

function fillLayerToCanvas(doc, layer) {
  app.activeDocument = doc;
  doc.activeLayer = layer;
  var b = layer.bounds;
  var w = px(b[2]) - px(b[0]);
  var h = px(b[3]) - px(b[1]);
  if (w <= 0 || h <= 0) throw new Error("Artwork layer has invalid bounds.");
  layer.resize((px(doc.width) / w) * 100, (px(doc.height) / h) * 100, AnchorPosition.TOPLEFT);
  b = layer.bounds;
  layer.translate(-px(b[0]), -px(b[1]));
}

function removeOtherLayers(doc, keepLayer) {
  for (var i = doc.layers.length - 1; i >= 0; i--) {
    var layer = doc.layers[i];
    if (layer !== keepLayer) {
      try { layer.remove(); } catch (e) { try { layer.visible = false; } catch (e2) {} }
    }
  }
}

function replaceSmartObjectContents(smartDoc, artworkPath) {
  var artDoc = app.open(new File(artworkPath));
  artDoc.selection.selectAll();
  artDoc.selection.copy();
  artDoc.close(SaveOptions.DONOTSAVECHANGES);
  app.activeDocument = smartDoc;
  var pasted = smartDoc.paste();
  fillLayerToCanvas(smartDoc, pasted);
  removeOtherLayers(smartDoc, pasted);
  smartDoc.flatten();
  smartDoc.save();
  smartDoc.close(SaveOptions.SAVECHANGES);
}

// Fills every layer named pair.layer with pair.artwork (duplicate names allowed).
function fillSmartObjects(doc, pairs) {
  for (var p = 0; p < pairs.length; p++) {
    var matches = findAllLayersByName(doc, pairs[p].layer, []);
    if (matches.length === 0) throw new Error("Smart object layer not found: " + pairs[p].layer);
    for (var m = 0; m < matches.length; m++) {
      app.activeDocument = doc;
      ensureUnlocked(matches[m], doc);
      doc.activeLayer = matches[m];
      executeAction(stringIDToTypeID("placedLayerEditContents"), undefined, DialogModes.NO);
      replaceSmartObjectContents(app.activeDocument, pairs[p].artwork);
    }
  }
}
`;

function wrap(resultPath, body) {
  return `${PRELUDE(resultPath)}
try {
${body}
  closeAllDocuments();
  writeResult(true, null);
} catch (error) {
  try { closeAllDocuments(); } catch (closeError) {}
  writeResult(false, String(error));
}
`;
}

function pairsJs(pairs) {
  return `[${pairs.map((p) => `{artwork:${jsxString(p.artwork)},layer:${jsxString(p.layer)}}`).join(",")}]`;
}

export function upscaleJsx({ inputPath, outputPath, actionSet, actionName }) {
  return (resultPath) =>
    wrap(
      resultPath,
      `
  var doc = app.open(new File(${jsxString(inputPath)}));
  app.doAction(${jsxString(actionName)}, ${jsxString(actionSet)});
  saveJpgQ12(app.activeDocument, ${jsxString(outputPath)});`
    );
}

export function exportJsx({ sourcePath, targets }) {
  const list = `[${targets
    .map((t) => `{key:${jsxString(t.key)},width:${t.width},height:${t.height},jpgPath:${jsxString(t.jpgPath)}}`)
    .join(",")}]`;
  return (resultPath) =>
    wrap(
      resultPath,
      `
  // Smart Sharpen (Lens Blur) — edge preserving, tuned for 300 DPI posters.
  function smartSharpenLensBlur(amount, radius, noiseReduction) {
    var d = new ActionDescriptor();
    d.putUnitDouble(stringIDToTypeID("amount"), charIDToTypeID("#Prc"), amount);
    d.putUnitDouble(stringIDToTypeID("radius"), charIDToTypeID("#Pxl"), radius);
    d.putUnitDouble(stringIDToTypeID("noiseReduction"), charIDToTypeID("#Prc"), noiseReduction);
    d.putEnumerated(stringIDToTypeID("blur"), stringIDToTypeID("blurType"), stringIDToTypeID("lensBlur"));
    executeAction(stringIDToTypeID("smartSharpen"), d, DialogModes.NO);
  }
  var sourceDoc = app.open(new File(${jsxString(sourcePath)}));
  var targets = ${list};
  for (var i = 0; i < targets.length; i++) {
    var t = targets[i];
    app.activeDocument = sourceDoc;
    var doc = sourceDoc.duplicate("jpg_" + t.key, false);
    app.activeDocument = doc;
    doc.flatten();
    doc.resizeImage(UnitValue(t.width, "px"), UnitValue(t.height, "px"), 300, ResampleMethod.BICUBICSMOOTHER);
    try {
      smartSharpenLensBlur(65, 0.8, 10);
    } catch (sharpError) {
      try { doc.activeLayer.applySmartSharpen(65, 0.8, 10); } catch (e) { try { doc.activeLayer.applySharpen(); } catch (e2) {} }
    }
    saveJpgQ12(doc, t.jpgPath);
    doc.close(SaveOptions.DONOTSAVECHANGES);
  }`
    );
}

export function mockupJsx({ psdPath, outputPath, pairs }) {
  return (resultPath) =>
    wrap(
      resultPath,
      `
  var mockupDoc = app.open(new File(${jsxString(psdPath)}));
  fillSmartObjects(mockupDoc, ${pairsJs(pairs)});
  app.activeDocument = mockupDoc;
  try { mockupDoc.convertProfile("sRGB IEC61966-2.1", Intent.RELATIVECOLORIMETRIC, true, true); } catch (profileError) {}
  mockupDoc.flatten();
  saveJpgQ12(mockupDoc, ${jsxString(outputPath)});`
    );
}

export function videoJsx({ psdPath, pairs, actionSet, actionName }) {
  return (resultPath) =>
    wrap(
      resultPath,
      `
  var mockupDoc = app.open(new File(${jsxString(psdPath)}));
  fillSmartObjects(mockupDoc, ${pairsJs(pairs)});
  app.activeDocument = mockupDoc;
  app.doAction(${jsxString(actionName)}, ${jsxString(actionSet)});`
    );
}
