import { useState } from "react";
import { createCollection, deleteCollection, removeFromCollection, type Collection, type LegislatorRef } from "../lib/actions";
import { useData } from "../lib/hooks";
import { LegislatorChip } from "./Home";
import { CacheNotice } from "../components/Layout";
import { Button, Card, Empty, inputClass } from "../components/ui";

export default function Saved() {
  const favorites = useData<LegislatorRef[]>("/api/favorites");
  const collections = useData<Collection[]>("/api/collections");
  const [name, setName] = useState("");

  async function create() {
    const clientId = await createCollection(name);
    collections.setData([...(collections.data ?? []), { id: clientId, client_id: clientId, name, legislators: [] }]);
    setName("");
  }

  return (
    <div className="space-y-4">
      <CacheNotice fromCache={favorites.fromCache} savedAt={favorites.savedAt} />
      <Card title="Favorites">
        <p className="mb-2 text-xs text-slate-500">Favorite profiles are stored on this device and open without a connection.</p>
        {favorites.data?.length ? <div className="grid gap-2">{favorites.data.map((l) => <LegislatorChip key={l.id} l={l} />)}</div>
          : <Empty>Tap ☆ on a profile to save it here.</Empty>}
      </Card>

      <Card title="Collections">
        <div className="mb-3 flex gap-2">
          <input className={inputClass} placeholder="e.g. Energy committee, Santa Fe trip" value={name} onChange={(e) => setName(e.target.value)} aria-label="Collection name" />
          <Button disabled={!name.trim()} onClick={create}>Create</Button>
        </div>
        {collections.data?.length ? (
          <div className="space-y-3">
            {collections.data.map((c) => (
              <details key={String(c.id)} className="rounded-xl border border-slate-200 bg-white p-3" open>
                <summary className="flex min-h-10 cursor-pointer items-center justify-between font-medium">
                  {c.name} <span className="text-xs font-normal text-slate-500">{c.legislators.length} people{String(c.id).startsWith("local-") ? " · not yet synced" : ""}</span>
                </summary>
                <ul className="mt-2 space-y-2">
                  {c.legislators.map((l) => (
                    <li key={l.id} className="flex items-center gap-2">
                      <div className="flex-1"><LegislatorChip l={l} /></div>
                      <button aria-label={`Remove ${l.name} from ${c.name}`} className="min-h-11 min-w-11 rounded-lg text-slate-500 hover:bg-slate-100"
                        onClick={async () => { await removeFromCollection(c, l.id); collections.setData(collections.data!.map((x) => x.id === c.id ? { ...x, legislators: x.legislators.filter((y) => y.id !== l.id) } : x)); }}>✕</button>
                    </li>
                  ))}
                  {!c.legislators.length && <li className="text-sm text-slate-500">Add people from their profile page.</li>}
                </ul>
                <Button variant="secondary" className="mt-2" onClick={async () => { await deleteCollection(c); collections.setData(collections.data!.filter((x) => x.id !== c.id)); }}>Delete collection</Button>
              </details>
            ))}
          </div>
        ) : <Empty>No collections yet.</Empty>}
      </Card>
    </div>
  );
}
