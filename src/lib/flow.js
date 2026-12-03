// Data hooks for the new flows: dashboard overview, automation batches, remix,
// best sellers and updates. (Product-level hooks stay in studio.js.)
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";
import { useToast } from "./toast.jsx";

export const flowKeys = {
  overview: ["overview"],
  batches: ["batches"],
  batch: (id) => ["batch", id],
  remixes: (view) => ["remixes", view],
  remixSources: (filters) => ["remix-sources", filters],
  remixSettings: ["remix-settings"],
  update: ["update"],
  deliveryMessage: ["delivery-message"]
};

export function useOverview(mode) {
  return useQuery({
    queryKey: flowKeys.overview,
    queryFn: () => api.get(mode === "publisher" ? "/api/publisher/overview" : "/api/studio/overview"),
    enabled: Boolean(mode),
    refetchInterval: 60_000
  });
}

// ── Batches ─────────────────────────────────────────────────────────────────

export function useBatches() {
  return useQuery({ queryKey: flowKeys.batches, queryFn: () => api.get("/api/studio/batches?limit=20").then((d) => d.batches) });
}

export function useBatch(id) {
  return useQuery({ queryKey: flowKeys.batch(id), queryFn: () => api.get(`/api/studio/batches/${id}`), enabled: Boolean(id) });
}

export const batchApi = {
  fromSelection: (codes) => api.post("/api/studio/batches", { codes }),
  start: (id) => api.post(`/api/studio/batches/${id}/start`),
  pause: (id) => api.post(`/api/studio/batches/${id}/pause`),
  setup: (code, body) => api.put(`/api/studio/products/${code}/setup`, body)
};

// ── Remix ───────────────────────────────────────────────────────────────────

export function useRemixSources(filters) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v !== "" && v != null && v !== false) params.set(k, v === true ? "1" : v);
  return useQuery({
    queryKey: flowKeys.remixSources(filters),
    queryFn: () => api.get(`/api/studio/remix/sources?${params}`),
    placeholderData: (previous) => previous
  });
}

export function useRemixes(view = "open") {
  return useQuery({ queryKey: flowKeys.remixes(view), queryFn: () => api.get(`/api/studio/remix?view=${view}`) });
}

export function useRemixSettings() {
  return useQuery({ queryKey: flowKeys.remixSettings, queryFn: () => api.get("/api/studio/remix/settings"), staleTime: 60_000 });
}

export const remixApi = {
  create: (sourceIds, options) => api.post("/api/studio/remix", { sourceIds, ...options }),
  regenerate: (id, body) => api.post(`/api/studio/remix/${id}/regenerate`, body),
  remove: (id) => api.del(`/api/studio/remix/${id}`),
  approve: (ids) => api.post("/api/studio/remix/approve", { ids }),
  saveSettings: (body) => api.put("/api/studio/remix/settings", body)
};

// ── Update ──────────────────────────────────────────────────────────────────

export function useUpdateCheck({ enabled = true } = {}) {
  return useQuery({
    queryKey: flowKeys.update,
    queryFn: () => api.get("/api/system/update"),
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: 30 * 60_000,
    retry: false
  });
}

// ── Generic mutation with toasts ────────────────────────────────────────────

export function useAction(fn, { success, invalidate = [], onDone } = {}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data, variables) => {
      for (const key of invalidate) queryClient.invalidateQueries({ queryKey: key });
      const message = typeof success === "function" ? success(data, variables) : success;
      if (message) toast.show(message);
      onDone?.(data, variables);
    },
    onError: (error) => toast.error(error.message)
  });
}
