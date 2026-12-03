import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";
import { useToast } from "./toast.jsx";

export const studioKeys = {
  products: (view) => ["products", view],
  product: (code) => ["product", code],
  library: (filters) => ["library", filters],
  videoStyles: (setSize, orientation) => ["video-styles", setSize, orientation],
  shopMeta: ["shop-meta"],
  drive: ["drive-status"]
};

export const STAGE_META = {
  upscale: { label: "Upscale", short: "UP" },
  export: { label: "Export", short: "EX" },
  mockups: { label: "Mockup", short: "MK" },
  video: { label: "Video", short: "VD" },
  content: { label: "İçerik", short: "İÇ" },
  audit: { label: "İz denetimi", short: "DN" },
  drive: { label: "Drive", short: "DR" }
};
export const PIPELINE = Object.keys(STAGE_META);

export const ORIENTATION_LABELS = { vertical: "Dikey", horizontal: "Yatay", square: "Kare" };
export const SET_LABELS = { 1: "Tekli", 2: "2'li set", 3: "3'lü set" };

// One word for where a product stands (mirrors server/modules/studio/batches.js).
export const STATE_META = {
  setup: { label: "Seçim bekliyor", tone: "warn" },
  waiting: { label: "Başlatılmayı bekliyor", tone: "info" },
  running: { label: "Üretimde", tone: "accent" },
  failed: { label: "Hata", tone: "fail" },
  sent: { label: "Drive'da", tone: "ok" },
  archived: { label: "Arşivde", tone: undefined }
};

export function productState(product) {
  if (product.archivedAt) return "archived";
  const stages = Object.values(product.stages);
  if (["done", "skipped"].includes(product.stages.drive?.status)) return "sent";
  if (stages.some((s) => s.status === "failed")) return "failed";
  if (stages.some((s) => s.status === "running" || s.status === "queued")) return "running";
  if (!product.mockups.length || product.needsVideoStyle) return "setup";
  return product.autopilot ? "running" : "waiting";
}

export function useProducts(view, q = "") {
  const search = q.trim();
  return useQuery({
    queryKey: [...studioKeys.products(view), search],
    queryFn: () => api.get(`/api/studio/products?view=${view}${search ? `&q=${encodeURIComponent(search)}` : ""}`),
    placeholderData: (previous) => previous
  });
}

export function useProduct(code) {
  return useQuery({
    queryKey: studioKeys.product(code),
    queryFn: () => api.get(`/api/studio/products/${code}`).then((d) => d.product),
    enabled: Boolean(code)
  });
}

export function useLibrary(filters) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
  return useQuery({
    queryKey: studioKeys.library(filters),
    queryFn: () => api.get(`/api/studio/library?${params}`),
    staleTime: 60_000
  });
}

export function useVideoStyles(product) {
  const needs = product && (product.setSize > 1 || product.orientation === "square" || product.kind === "multi");
  return useQuery({
    queryKey: studioKeys.videoStyles(product?.setSize, product?.orientation),
    queryFn: () => api.get(`/api/studio/video-styles?setSize=${product.setSize}&orientation=${product.orientation}`).then((d) => d.styles),
    enabled: Boolean(needs),
    staleTime: 5 * 60_000
  });
}

export function useShopMeta() {
  return useQuery({ queryKey: studioKeys.shopMeta, queryFn: () => api.get("/api/studio/shop-meta"), staleTime: 5 * 60_000 });
}

// Every product mutation returns { product }; write it straight into the cache.
export function useProductMutation(fn, { successMessage } = {}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      if (data?.product) applyProduct(queryClient, data.product);
      if (successMessage) toast.show(successMessage);
    },
    onError: (error) => toast.error(error.message)
  });
}

export function applyProduct(queryClient, product) {
  queryClient.setQueryData(studioKeys.product(product.code), product);
  for (const [key, data] of queryClient.getQueriesData({ queryKey: ["products"] })) {
    if (!data?.products?.some((p) => p.code === product.code)) continue;
    queryClient.setQueryData(key, { ...data, products: data.products.map((p) => (p.code === product.code ? product : p)) });
  }
}

export const studioApi = {
  runStage: (code, stage, force = false) => api.post(`/api/studio/products/${code}/stages/${stage}/run`, { force }),
  skip: (code, stage, skip) => api.post(`/api/studio/products/${code}/skip/${stage}`, { skip }),
  patch: (code, body) => api.patch(`/api/studio/products/${code}`, body),
  autopilot: (code, on) => api.post(`/api/studio/products/${code}/autopilot`, { on }),
  setMockups: (code, mockupIds) => api.put(`/api/studio/products/${code}/mockups`, { mockupIds }),
  // Multi products: [{ target: "set:1" | "art:4" | "ready:7", mockupId }]
  setListingImages: (code, items) => api.put(`/api/studio/products/${code}/mockups`, { items }),
  setSets: (code, assignments) => api.put(`/api/studio/products/${code}/sets`, { assignments }),
  setVideos: (code, videos) => api.put(`/api/studio/products/${code}/videos`, { videos }),
  addImages: (code, { files = [], ready = [] }) => {
    const form = new FormData();
    for (const file of files) form.append("files", file);
    for (const file of ready) form.append("ready", file);
    return api.post(`/api/studio/products/${code}/images`, form);
  },
  removeSet: (code, index) => api.del(`/api/studio/products/${code}/sets/${index}`),
  randomMockups: (code, count) => api.post(`/api/studio/products/${code}/mockups/random`, { count }),
  saveContent: (code, content) => api.put(`/api/studio/products/${code}/content`, content),
  archive: (code) => api.post(`/api/studio/products/${code}/archive`),
  unarchive: (code) => api.post(`/api/studio/products/${code}/unarchive`),
  remove: (code) => api.del(`/api/studio/products/${code}`),
  bulk: (codes, action) => api.post("/api/studio/bulk", { codes, action }),
  bestSeller: (code, on) => api.post(`/api/studio/products/${code}/best-seller`, { on }),
  syncPublishStatus: (force = false) => api.post("/api/studio/publish-status/sync", { force }),
  libraryPref: (id, body) => api.patch(`/api/studio/library/${id}`, body)
};

// fetch() has no upload progress; XHR does. Files go up in the order given;
// consecutive groups of `setSize` become one product each, all in one batch.
export function uploadProducts(files, setSize, onProgress, { skipVideo = false, skipUpscale = false } = {}) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("setSize", String(setSize));
    if (skipVideo) form.append("skipVideo", "1");
    if (skipUpscale) form.append("skipUpscale", "1");
    for (const file of files) form.append("files", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/studio/products");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.message || `Yükleme başarısız (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Yükleme sırasında bağlantı koptu."));
    xhr.send(form);
  });
}

export function useAiSettings() {
  return useQuery({ queryKey: ["ai-settings"], queryFn: () => api.get("/api/studio/ai"), staleTime: 60_000 });
}

export function formatUsage(usage) {
  if (!usage) return "";
  const total = (usage.inputTokens || 0) + (usage.outputTokens || 0);
  const cached = usage.cachedTokens ? `, ${usage.cachedTokens.toLocaleString("tr")} önbellekten` : "";
  return `${total.toLocaleString("tr")} token${cached}`;
}
