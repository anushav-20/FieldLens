import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getCached } from "../lib/offline";
import { useData } from "../lib/hooks";
import { LegislatorChip } from "./Home";
import { Card, Empty, inputClass } from "../components/ui";

interface Leg { id: number; name: string; party: string; district: string; state: string }
interface Results { legislators: Leg[]; districts: { id: number; code: string; name: string; state: string }[] }

export default function Search() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [state, setState] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The full list is cached, so browsing by state also works offline.
  const all = useData<Leg[]>("/api/legislators");

  useEffect(() => {
    const term = params.get("q");
    if (!term) {
      setResults(null);
      return;
    }
    getCached<Results>(`/api/search?q=${encodeURIComponent(term)}`)
      .then((r) => { setResults(r.data); setError(null); })
      .catch(() => {
        // Offline fallback: filter the cached legislator list locally.
        const t = term.toLowerCase();
        const local = (all.data ?? []).filter((l) => l.name.toLowerCase().includes(t) || l.district.toLowerCase().includes(t));
        setResults({ legislators: local, districts: [] });
        setError(all.data ? "Offline: searching saved data only." : "You're offline.");
      });
  }, [params, all.data]);

  const browse = (all.data ?? []).filter((l) => !state || l.state === state);
  return (
    <div className="space-y-3">
      <form role="search" onSubmit={(e) => { e.preventDefault(); setParams(q ? { q } : {}); }}>
        <label htmlFor="q" className="sr-only">Search legislators or districts</label>
        <input id="q" type="search" inputMode="search" enterKeyHint="search" autoComplete="off" className={`${inputClass} text-base`}
          placeholder="Name or district (e.g. CO-03)" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      {error && <p className="text-xs text-amber-800">{error}</p>}
      {results ? (
        <Card title={`${results.legislators.length + results.districts.length} results`}>
          <div className="grid gap-2">
            {results.legislators.map((l) => <LegislatorChip key={l.id} l={l} />)}
            {results.districts.map((d) => (
              <Link key={d.id} to={`/map?district=${d.id}`} className="flex min-h-12 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm">District · {d.name}</Link>
            ))}
          </div>
          {!results.legislators.length && !results.districts.length && <Empty>No matches.</Empty>}
        </Card>
      ) : (
        <Card title="Browse legislators" actions={
          <select aria-label="Filter by state" className={`${inputClass} w-32`} value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">All</option><option>CO</option><option>NM</option><option>WY</option>
          </select>
        }>
          <div className="grid gap-2">{browse.map((l) => <LegislatorChip key={l.id} l={l} />)}</div>
        </Card>
      )}
    </div>
  );
}
