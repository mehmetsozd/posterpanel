import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";

export const keys = {
  system: ["system"],
  jobs: ["jobs"]
};

export function useSystem() {
  return useQuery({ queryKey: keys.system, queryFn: () => api.get("/api/system"), staleTime: 30_000 });
}

export function useJobs() {
  return useQuery({
    queryKey: keys.jobs,
    queryFn: () => api.get("/api/jobs?limit=60").then((d) => d.jobs),
    staleTime: Infinity
  });
}

export function useRunDiagnostics() {
  return useMutation({ mutationFn: () => api.post("/api/system/diagnostics") });
}

export function useJobAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }) => api.post(`/api/jobs/${id}/${action}`),
    onSuccess: ({ job }) => upsertJob(queryClient, job)
  });
}

export function upsertJob(queryClient, job) {
  queryClient.setQueryData(keys.jobs, (prev = []) => {
    const next = prev.filter((j) => j.id !== job.id);
    next.push(job);
    next.sort((a, b) => b.id - a.id);
    return next.slice(0, 60);
  });
}
