import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { keys, upsertJob } from "./queries.js";
import { applyProduct } from "./studio.js";

const LiveContext = createContext({ connected: false });

// One EventSource for the whole app. Server events are folded straight into
// the React Query cache, so any component reading jobs/products re-renders live.
export function LiveEventsProvider({ children }) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const listTimer = useRef(null);
  const remixTimer = useRef(null);

  useEffect(() => {
    // Product changes can move a product between list views (e.g. sent to
    // Drive), so lists are re-fetched — debounced, because a running job emits
    // many updates per second.
    const refreshLists = () => {
      clearTimeout(listTimer.current);
      listTimer.current = setTimeout(() => {
        for (const key of ["products", "overview", "batches", "batch"]) queryClient.invalidateQueries({ queryKey: [key] });
      }, 600);
    };

    const source = new EventSource("/api/events");
    source.onopen = () => {
      setConnected(true);
      queryClient.invalidateQueries({ queryKey: keys.jobs });
    };
    source.onerror = () => setConnected(false);
    source.addEventListener("job", (message) => {
      const { data: job } = JSON.parse(message.data);
      upsertJob(queryClient, job);
      if (job.kind === "system.diagnostics" && job.status === "done") {
        queryClient.invalidateQueries({ queryKey: keys.system });
      }
    });
    // Publisher: a publish finished or a record changed.
    source.addEventListener("catalog", () => {
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    });
    source.addEventListener("batch", refreshLists);
    // Remix progress: patch the open list in place, refresh counts lazily.
    source.addEventListener("remix", (message) => {
      const remix = JSON.parse(message.data).data;
      for (const [key, data] of queryClient.getQueriesData({ queryKey: ["remixes"] })) {
        if (!data?.remixes) continue;
        const known = data.remixes.some((r) => r.id === remix.id);
        queryClient.setQueryData(key, { ...data, remixes: known ? data.remixes.map((r) => (r.id === remix.id ? remix : r)) : data.remixes });
        if (!known) queryClient.invalidateQueries({ queryKey: key });
      }
      clearTimeout(remixTimer.current);
      remixTimer.current = setTimeout(() => {
        for (const key of ["remixes", "remix-sources", "overview"]) queryClient.invalidateQueries({ queryKey: [key] });
      }, 1500);
    });
    source.addEventListener("remix.deleted", () => {
      for (const key of ["remixes", "remix-sources", "overview"]) queryClient.invalidateQueries({ queryKey: [key] });
    });
    source.addEventListener("product", (message) => {
      applyProduct(queryClient, JSON.parse(message.data).data);
      refreshLists();
    });
    source.addEventListener("product.deleted", (message) => {
      queryClient.removeQueries({ queryKey: ["product", JSON.parse(message.data).data.code] });
      refreshLists();
    });
    return () => {
      clearTimeout(listTimer.current);
      clearTimeout(remixTimer.current);
      source.close();
    };
  }, [queryClient]);

  return <LiveContext.Provider value={{ connected }}>{children}</LiveContext.Provider>;
}

export function useLive() {
  return useContext(LiveContext);
}
