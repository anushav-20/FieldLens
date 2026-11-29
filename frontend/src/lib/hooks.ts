import { useEffect, useState } from "react";
import { getCached } from "./offline";

/** Load a GET endpoint through the offline cache. Reloads after a background sync. */
export function useData<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const again = () => setTick((t) => t + 1);
    window.addEventListener("fieldlens:synced", again);
    window.addEventListener("online", again);
    return () => {
      window.removeEventListener("fieldlens:synced", again);
      window.removeEventListener("online", again);
    };
  }, []);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setError(null);
    getCached<T>(path)
      .then((r) => {
        if (cancelled) return;
        setData(r.data);
        setFromCache(r.fromCache);
        setSavedAt(r.savedAt);
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  return { data, setData, error, fromCache, savedAt, reload: () => setTick((t) => t + 1) };
}

export const label = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export const fmt = (v: number | null | undefined) =>
  v == null ? "—" : Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toLocaleString(undefined, { maximumFractionDigits: 1 });
