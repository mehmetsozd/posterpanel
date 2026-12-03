// The publisher writes <root>/_shop/shop-meta.json (shop sections etc.) after
// it bootstraps the Etsy connection. Studio reads it from Drive so the content
// editor can offer real section names without the Mac ever touching Etsy.

import { SHOP_FOLDER, driveClient, driveStatus, findChild, rootFolderId } from "../shared/googleDrive.js";

const CACHE_MS = 5 * 60 * 1000;
let cache = { at: 0, value: null };

export async function readShopMeta({ force = false } = {}) {
  if (!force && cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  const empty = { sections: [], updatedAt: null };
  if (!driveStatus().configured) return { ...empty, error: "Drive bağlı değil." };
  try {
    const drive = driveClient();
    const shopFolder = await findChild(drive, rootFolderId(), SHOP_FOLDER, "application/vnd.google-apps.folder");
    const file = shopFolder && (await findChild(drive, shopFolder.id, "shop-meta.json"));
    if (!file) {
      cache = { at: Date.now(), value: { ...empty, error: "Yayın makinesi henüz mağaza bilgisini paylaşmadı." } };
      return cache.value;
    }
    const { data } = await drive.files.get({ fileId: file.id, alt: "media", supportsAllDrives: true }, { responseType: "json" });
    cache = { at: Date.now(), value: { sections: Array.isArray(data?.sections) ? data.sections : [], updatedAt: data?.updatedAt || null } };
    return cache.value;
  } catch (error) {
    return { ...empty, error: error.message };
  }
}
