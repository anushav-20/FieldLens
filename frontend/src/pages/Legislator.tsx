import { useState } from "react";
import { useParams } from "react-router-dom";
import { addToCollection, createCollection, setFavorite, type Collection } from "../lib/actions";
import { label, useData } from "../lib/hooks";
import { track } from "../lib/offline";
import { CacheNotice, PartyTag } from "../components/Layout";
import { Button, Card, Empty, Spinner, inputClass } from "../components/ui";

interface Vote { number: string; title: string; topic: string; position: string; vote_date: string; source_url: string }
interface Profile {
  id: number; name: string; party: string; chamber: string; district: string; district_name: string; district_id: number; state: string;
  first_elected: number; committees: string[]; email: string; phone: string; is_favorite: boolean;
  terms: { start_year: number; end_year: number | null; chamber: string }[];
  elections: { year: number; winner_party: string; margin_pct: number; turnout_pct: number }[];
  sponsored_bills: { id: number; state: string; number: string; title: string; status: string; source_url: string }[];
  voting_record: Vote[];
  climate: {
    summary: string; pro_climate_share: number | null; votes_counted: number; votes_aligned: number; absences: number; method: string;
    evidence: (Vote & { bill_id: number; climate_stance: string; aligned: boolean | null; state: string })[];
    sponsored_climate_bills: { bill_id: number; number: string; title: string; climate_stance: string; source_url: string }[];
  };
}

const TABS = ["Overview", "Climate record", "Votes", "Bills", "History"] as const;

export default function Legislator() {
  const { id } = useParams();
  const { data: p, setData, fromCache, savedAt, error } = useData<Profile>(`/api/legislators/${id}`);
  const { data: collections, setData: setCollections } = useData<Collection[]>("/api/collections");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [newName, setNewName] = useState("");
  const [added, setAdded] = useState<string | null>(null);

  if (error) return <Card><Empty>{error}</Empty></Card>;
  if (!p) return <Spinner />;
  const ref = { id: p.id, name: p.name, party: p.party, district: p.district, state: p.state };

  async function toggleFavorite() {
    await setFavorite(ref, !p!.is_favorite, p);
    setData({ ...p!, is_favorite: !p!.is_favorite });
  }

  async function addTo(c: Collection) {
    await addToCollection(c, ref);
    setCollections((collections ?? []).map((x) => (x.id === c.id ? { ...x, legislators: [...x.legislators, ref] } : x)));
    setAdded(c.name);
  }

  async function addToNew() {
    const clientId = await createCollection(newName);
    const c: Collection = { id: clientId, client_id: clientId, name: newName, legislators: [] };
    setCollections([...(collections ?? []), c]);
    setNewName("");
    await addTo(c);
  }

  const share = p.climate.pro_climate_share;
  return (
    <div className="space-y-3">
      <CacheNotice fromCache={fromCache} savedAt={savedAt} />
      <Card>
        <div className="flex items-start gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-100 text-lg font-bold text-sky-900" aria-hidden>
            {p.name.split(" ").map((s) => s[0]).join("")}
          </div>
          <div className="flex-1">
            <h1 className="text-lg font-semibold">{p.name}</h1>
            <p className="text-sm text-slate-600"><PartyTag party={p.party} /> {p.party} · {p.chamber} · {p.district_name}</p>
            <p className="text-xs text-slate-500">Serving since {p.first_elected + 1}</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={toggleFavorite} aria-pressed={p.is_favorite} variant={p.is_favorite ? "secondary" : "primary"}>
            {p.is_favorite ? "★ Saved offline" : "☆ Save to favorites"}
          </Button>
          <a href={`tel:${p.phone}`} onClick={() => track("feature_used", { feature: "call" })}
            className="flex min-h-11 items-center justify-center rounded-lg border border-slate-300 text-sm font-medium">Call office</a>
        </div>
      </Card>

      <div role="tablist" aria-label="Profile sections" className="flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); track("feature_used", { feature: `profile_tab_${t}` }); }}
            className={`min-h-11 whitespace-nowrap rounded-full px-4 text-sm font-medium ${tab === t ? "bg-sky-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>{t}</button>
        ))}
      </div>

      {tab === "Overview" && (
        <>
          <Card title="Climate record at a glance">
            <p className="text-base font-semibold">{p.climate.summary}</p>
            {share != null && (
              <>
                <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`${Math.round(share * 100)}% of climate votes on the pro-climate side`}>
                  <div className="h-full bg-emerald-700" style={{ width: `${share * 100}%` }} />
                </div>
                <p className="mt-1 text-sm text-slate-700">{p.climate.votes_aligned} of {p.climate.votes_counted} recorded climate votes on the pro-climate side{p.climate.absences ? `, ${p.climate.absences} absent` : ""}.</p>
              </>
            )}
            <button className="mt-2 text-sm text-sky-800 underline" onClick={() => setTab("Climate record")}>See every vote and source</button>
          </Card>
          <Card title="Contact & committees">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-slate-600">Email</dt><dd><a className="text-sky-800 underline" href={`mailto:${p.email}`}>{p.email}</a></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Phone</dt><dd>{p.phone}</dd></div>
            </dl>
            <ul className="mt-2 flex flex-wrap gap-1">{p.committees.map((c) => <li key={c} className="rounded-full bg-slate-100 px-2 py-1 text-xs">{c}</li>)}</ul>
          </Card>
          <Card title="Add to a collection">
            {added && <p role="status" className="mb-2 text-sm text-emerald-800">Added to {added}.</p>}
            <div className="flex flex-wrap gap-2">
              {collections?.map((c) => (
                <Button key={String(c.id)} variant="secondary" disabled={c.legislators.some((l) => l.id === p.id)} onClick={() => addTo(c)}>{c.name}</Button>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input className={inputClass} placeholder="New collection name" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New collection name" />
              <Button disabled={!newName.trim()} onClick={addToNew}>Create</Button>
            </div>
          </Card>
        </>
      )}

      {tab === "Climate record" && (
        <Card title="Climate policy positions">
          <p className="mb-3 text-xs text-slate-600">{p.climate.method}</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {p.climate.evidence.map((v, i) => (
              <li key={i} className="py-2">
                <p className="font-medium">{v.state} {v.number} · {v.title}</p>
                <p className="text-xs text-slate-600">
                  {label(v.climate_stance)} bill · voted <strong>{v.position}</strong> on {v.vote_date} ·{" "}
                  {v.aligned == null ? "absent" : v.aligned ? "pro-climate vote" : "against the pro-climate side"} ·{" "}
                  <a className="text-sky-800 underline" href={v.source_url} target="_blank" rel="noreferrer">source record</a>
                </p>
              </li>
            ))}
            {!p.climate.evidence.length && <Empty>No recorded votes on climate-related bills.</Empty>}
          </ul>
          {p.climate.sponsored_climate_bills.length > 0 && (
            <>
              <h3 className="mt-3 text-sm font-semibold">Sponsored climate-related bills</h3>
              <ul className="text-sm">{p.climate.sponsored_climate_bills.map((b) => (
                <li key={b.bill_id}>{b.number} {b.title} ({label(b.climate_stance)}) · <a className="text-sky-800 underline" href={b.source_url} target="_blank" rel="noreferrer">source</a></li>
              ))}</ul>
            </>
          )}
        </Card>
      )}

      {tab === "Votes" && (
        <Card title="Voting record">
          <ul className="divide-y divide-slate-100 text-sm">
            {p.voting_record.map((v, i) => (
              <li key={i} className="flex items-center justify-between gap-2 py-2">
                <span>{v.number} · {v.title}<span className="block text-xs text-slate-500">{v.vote_date} · {v.topic}</span></span>
                <span className={`rounded px-2 py-1 text-xs font-semibold ${v.position === "yes" ? "bg-emerald-100 text-emerald-900" : v.position === "no" ? "bg-red-100 text-red-900" : "bg-slate-100"}`}>{v.position}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {tab === "Bills" && (
        <Card title="Sponsored bills">
          <ul className="space-y-2 text-sm">
            {p.sponsored_bills.map((b) => <li key={b.id}>{b.state} {b.number} · {b.title} <span className="text-xs text-slate-500">({b.status})</span></li>)}
            {!p.sponsored_bills.length && <Empty>No sponsored bills.</Empty>}
          </ul>
        </Card>
      )}

      {tab === "History" && (
        <Card title="Legislative history">
          <ul className="mb-3 text-sm">{p.terms.map((t, i) => <li key={i}>{t.chamber}: {t.start_year}–{t.end_year ?? "present"}</li>)}</ul>
          <table className="w-full text-sm">
            <caption className="text-left text-xs font-semibold uppercase text-slate-500">District elections</caption>
            <thead><tr className="text-left text-slate-500"><th>Year</th><th>Winner</th><th>Margin</th><th>Turnout</th></tr></thead>
            <tbody>{p.elections.map((e) => <tr key={e.year} className="border-t border-slate-100"><td className="py-1">{e.year}</td><td>{e.winner_party}</td><td>{e.margin_pct}%</td><td>{e.turnout_pct}%</td></tr>)}</tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
