/**
 * Offline layer.
 *
 * - Every successful GET is stored in IndexedDB, so screens open from cache without a connection.
 * - Profiles of favorited (or explicitly saved) legislators are kept permanently for offline use.
 * - Changes (favorites, collections) are written to the local cache immediately and appended to an
 *   outbox. The outbox is replayed through POST /api/sync when the device is online. Each operation
 *   has a unique id, so the server applies it at most once even if a retry happens.
 */
import { openDB, type IDBPDatabase } from "idb";

const BASE = import.meta.env.VITE_API_URL ?? "";
const TOKEN_KEY = "fieldlens.token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

interface Cached { path: string; data: unknown; savedAt: number }
export interface Op {
  op_id: string;
  type: "favorite_add" | "favorite_remove" | "collection_create" | "collection_add" | "collection_remove" | "collection_delete";
  legislator_id?: number;
  collection?: number | string;
  name?: string;
}

let dbPromise: Promise<IDBPDatabase> | null = null;
function db() {
  dbPromise ??= openDB("fieldlens", 1, {
    upgrade(d) {
      d.createObjectStore("cache", { keyPath: "path" });
      d.createObjectStore("profiles", { keyPath: "id" });
      d.createObjectStore("outbox", { keyPath: "op_id" });
    },
  });
  return dbPromise;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = tokenStore.get();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (res.status === 401 && token) {
    tokenStore.clear();
    window.dispatchEvent(new Event("fieldlens:logout"));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, typeof body.detail === "string" ? body.detail : `Request failed (${res.status})`);
  }
  return res.status === 204 || res.status === 202 ? (res.json().catch(() => undefined) as T) : res.json();
}

export const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });
export const put = <T>(path: string, body: unknown) => request<T>(path, { method: "PUT", body: JSON.stringify(body) });

export interface Result<T> { data: T; fromCache: boolean; savedAt: number }

/** Network first; fall back to the last cached copy when offline or the server is unreachable. */
export async function getCached<T>(path: string): Promise<Result<T>> {
  try {
    const data = await request<T>(path);
    (await db()).put("cache", { path, data, savedAt: Date.now() } satisfies Cached);
    return { data, fromCache: false, savedAt: Date.now() };
  } catch (err) {
    if (err instanceof ApiError && err.status !== 0 && navigator.onLine) throw err;
    const hit = (await (await db()).get("cache", path)) as Cached | undefined;
    const profileId = path.match(/^\/api\/legislators\/(\d+)$/)?.[1];
    const saved = profileId ? await (await db()).get("profiles", Number(profileId)) : undefined;
    const best = saved && (!hit || saved.savedAt > hit.savedAt) ? saved : hit;
    if (!best) throw new ApiError(0, "You're offline and this page hasn't been saved yet.");
    return { data: best.data as T, fromCache: true, savedAt: best.savedAt };
  }
}

export async function updateCache<T>(path: string, fn: (d: T) => T) {
  const store = await db();
  const hit = (await store.get("cache", path)) as Cached | undefined;
  if (hit) await store.put("cache", { ...hit, data: fn(hit.data as T) });
}

export async function saveProfileOffline(id: number, data: unknown) {
  await (await db()).put("profiles", { id, data, savedAt: Date.now() });
}
export async function removeProfileOffline(id: number) {
  await (await db()).delete("profiles", id);
}
export async function savedProfileIds(): Promise<number[]> {
  return (await (await db()).getAllKeys("profiles")) as number[];
}

// ------------------------------------------------------------------ outbox + sync
const listeners = new Set<(pending: number) => void>();
export function onPendingChange(fn: (pending: number) => void) {
  listeners.add(fn);
  pendingCount().then(fn);
  return () => listeners.delete(fn);
}
async function pendingCount() {
  return (await db()).count("outbox");
}
async function notify() {
  const n = await pendingCount();
  listeners.forEach((fn) => fn(n));
}

export const newId = () => crypto.randomUUID().replace(/-/g, "");

export async function enqueue(op: Omit<Op, "op_id">) {
  await (await db()).put("outbox", { ...op, op_id: newId(), queuedAt: Date.now() });
  await notify();
  if (navigator.onLine) void flush();
}

let flushing = false;
export async function flush(): Promise<void> {
  if (flushing || !tokenStore.get()) return;
  flushing = true;
  try {
    const store = await db();
    const all = ((await store.getAll("outbox")) as (Op & { queuedAt: number })[]).sort((a, b) => a.queuedAt - b.queuedAt);
    if (!all.length) return;
    const ops = all.map(({ queuedAt: _q, ...op }) => op);
    const { results } = await post<{ results: { op_id: string; status: string }[] }>("/api/sync", { ops });
    // applied, duplicate and rejected ops are all finished; anything else stays queued.
    const tx = store.transaction("outbox", "readwrite");
    await Promise.all(results.map((r) => tx.store.delete(r.op_id)));
    await tx.done;
    window.dispatchEvent(new Event("fieldlens:synced"));
  } catch {
    /* still offline or server unavailable: keep ops for the next attempt */
  } finally {
    flushing = false;
    await notify();
  }
}

export function startSync() {
  window.addEventListener("online", () => void flush());
  setInterval(() => navigator.onLine && void flush(), 30_000);
  void flush();
}

export async function clearAll() {
  const store = await db();
  await Promise.all(["cache", "profiles", "outbox"].map((s) => store.clear(s)));
}

// ------------------------------------------------------------------ analytics (batched)
let queue: { event: string; properties: Record<string, unknown> }[] = [];
export function track(event: string, properties: Record<string, unknown> = {}) {
  queue.push({ event, properties });
  if (queue.length >= 10) void sendAnalytics();
}
async function sendAnalytics() {
  if (!queue.length || !navigator.onLine || !tokenStore.get()) return;
  const batch = queue.splice(0, 50);
  try {
    await fetch(`${BASE}/api/analytics/events`, {
      method: "POST", keepalive: true, body: JSON.stringify(batch),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenStore.get()}` },
    });
  } catch {
    queue = [...batch, ...queue].slice(0, 200);
  }
}
setInterval(() => void sendAnalytics(), 15_000);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && void sendAnalytics());
