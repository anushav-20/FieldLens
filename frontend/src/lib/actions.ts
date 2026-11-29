/** Optimistic, offline-capable changes to the user's saved data. */
import { enqueue, newId, removeProfileOffline, saveProfileOffline, track, updateCache } from "./offline";

export interface LegislatorRef { id: number; name: string; party: string; district: string; state?: string }
export interface Collection { id: number | string; name: string; client_id: string | null; legislators: LegislatorRef[] }

export async function setFavorite(leg: LegislatorRef, on: boolean, fullProfile?: unknown) {
  await updateCache<LegislatorRef[]>("/api/favorites", (list) =>
    on ? [...list.filter((l) => l.id !== leg.id), leg] : list.filter((l) => l.id !== leg.id));
  await updateCache<Record<string, unknown>>(`/api/legislators/${leg.id}`, (p) => ({ ...p, is_favorite: on }));
  if (on && fullProfile) await saveProfileOffline(leg.id, { ...(fullProfile as object), is_favorite: true });
  if (!on) await removeProfileOffline(leg.id);
  await enqueue({ type: on ? "favorite_add" : "favorite_remove", legislator_id: leg.id });
  track("feature_used", { feature: on ? "favorite_add" : "favorite_remove" });
}

export async function createCollection(name: string): Promise<string> {
  const clientId = `local-${newId().slice(0, 12)}`;
  await updateCache<Collection[]>("/api/collections", (list) => [...list, { id: clientId, name, client_id: clientId, legislators: [] }]);
  await enqueue({ type: "collection_create", collection: clientId, name });
  track("feature_used", { feature: "collection_create" });
  return clientId;
}

/** Collections created offline are addressed by their client id until the server assigns one. */
const ref = (c: Collection) => c.client_id ?? c.id;

export async function addToCollection(c: Collection, leg: LegislatorRef) {
  await updateCache<Collection[]>("/api/collections", (list) =>
    list.map((x) => (x.id === c.id && !x.legislators.some((l) => l.id === leg.id) ? { ...x, legislators: [...x.legislators, leg] } : x)));
  await enqueue({ type: "collection_add", collection: ref(c), legislator_id: leg.id });
  track("feature_used", { feature: "collection_add" });
}

export async function removeFromCollection(c: Collection, legislatorId: number) {
  await updateCache<Collection[]>("/api/collections", (list) =>
    list.map((x) => (x.id === c.id ? { ...x, legislators: x.legislators.filter((l) => l.id !== legislatorId) } : x)));
  await enqueue({ type: "collection_remove", collection: ref(c), legislator_id: legislatorId });
}

export async function deleteCollection(c: Collection) {
  await updateCache<Collection[]>("/api/collections", (list) => list.filter((x) => x.id !== c.id));
  await enqueue({ type: "collection_delete", collection: ref(c) });
}
