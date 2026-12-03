import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";
import { useToast } from "./toast.jsx";
import { upsertJob } from "./queries.js";

export const publisherKeys = {
  etsy: ["etsy-status"],
  options: ["etsy-options"],
  egress: ["egress"]
};

export function useEtsyStatus() {
  return useQuery({ queryKey: publisherKeys.etsy, queryFn: () => api.get("/api/etsy/status") });
}

export function useEtsyOptions(enabled) {
  return useQuery({ queryKey: publisherKeys.options, queryFn: () => api.get("/api/etsy/options"), enabled, staleTime: 60_000 });
}

export function useEgress() {
  return useQuery({ queryKey: publisherKeys.egress, queryFn: () => api.get("/api/publisher/egress"), staleTime: 5 * 60_000 });
}

// Mutations that return the Etsy status object write it into the cache.
export function useEtsyMutation(fn, { successMessage, invalidateOptions = false } = {}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      const status = data?.status || (data?.app ? data : null);
      if (status) queryClient.setQueryData(publisherKeys.etsy, status);
      if (invalidateOptions) queryClient.invalidateQueries({ queryKey: publisherKeys.options });
      if (successMessage) toast.show(successMessage);
    },
    onError: (error) => toast.error(error.message)
  });
}

export const etsyApi = {
  saveApp: (body) => api.put("/api/etsy/app", body),
  disconnect: () => api.post("/api/etsy/disconnect"),
  refreshShop: () => api.post("/api/etsy/refresh-shop"),
  saveConfig: (body) => api.put("/api/etsy/config", body),
  taxonomy: (id) => api.get(`/api/etsy/taxonomy/${id}`),
  createSection: (title) => api.post("/api/etsy/sections", { title }),
  shareMeta: () => api.post("/api/etsy/share-meta")
};

export function startEtsyOAuth() {
  window.location.href = `/api/etsy/oauth/start?return=${encodeURIComponent(window.location.origin)}`;
}

export function useCatalog(q) {
  const search = q.trim();
  return useQuery({
    queryKey: ["catalog", search],
    queryFn: () => api.get(`/api/catalog${search ? `?q=${encodeURIComponent(search)}` : ""}`),
    placeholderData: (previous) => previous
  });
}

export function useCatalogSync() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post("/api/catalog/sync"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["catalog"] })
  });
}

export const PRICE_KEY_LABELS = { 1: "Tekli", 2: "2'li set", 3: "3'lü set", square: "Kare" };

export function usePublishOptions() {
  return useQuery({ queryKey: ["publish-options"], queryFn: () => api.get("/api/publish/options") });
}

export function usePricing() {
  return useQuery({ queryKey: ["pricing"], queryFn: () => api.get("/api/listing-settings/pricing") });
}

export function useStaticImages() {
  return useQuery({ queryKey: ["static-images"], queryFn: () => api.get("/api/listing-settings/static-images").then((d) => d.images) });
}

export function usePublishReadiness() {
  return useQuery({ queryKey: ["publish-readiness"], queryFn: () => api.get("/api/publish/readiness") });
}

export function usePublish() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ code, force = false }) => api.post(`/api/publish/${code}`, { force }),
    onSuccess: ({ job }) => upsertJob(queryClient, job),
    onError: (error) => toast.error(error.message)
  });
}

export function useBulkPublish() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (codes) => api.post("/api/publish/bulk", { codes }),
    onSuccess: ({ jobs, skipped }) => {
      for (const job of jobs) upsertJob(queryClient, job);
      toast.show(`${jobs.length} ürün sıraya alındı${skipped.length ? ` · ${skipped.length} atlandı` : ""}.`);
    },
    onError: (error) => toast.error(error.message)
  });
}

export function useListingDetails() {
  return useQuery({ queryKey: ["listing-details"], queryFn: () => api.get("/api/listing-settings/details") });
}
