import { Link } from "react-router-dom";
import { useData } from "../lib/hooks";
import { CacheNotice, PartyTag } from "../components/Layout";
import { Card, Empty, Spinner } from "../components/ui";

interface Leg { id: number; name: string; party: string; district: string }
interface Dashboard {
  user: string;
  updates: { id: number; state: string; headline: string; body: string; importance: string; published_at: string }[];
  recently_viewed: Leg[];
  favorites: Leg[];
  favorite_votes: { name: string; number: string; state: string; title: string; position: string; vote_date: string; source_url: string }[];
}

const SHORTCUTS = [
  { to: "/search", label: "Find a legislator" },
  { to: "/map?nearby=1", label: "Districts near me" },
  { to: "/map", label: "Compare districts" },
  { to: "/saved", label: "My collections" },
];

export function LegislatorChip({ l }: { l: Leg }) {
  return (
    <Link to={`/legislators/${l.id}`} className="flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm hover:border-sky-400">
      <PartyTag party={l.party} /><span className="flex-1 font-medium">{l.name}</span><span className="text-xs text-slate-500">{l.district}</span>
    </Link>
  );
}

export default function Home() {
  const { data, fromCache, savedAt, error } = useData<Dashboard>("/api/dashboard");
  if (error) return <Card><Empty>{error}</Empty></Card>;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <CacheNotice fromCache={fromCache} savedAt={savedAt} />
      <h1 className="text-xl font-semibold">Hello, {data.user.split(" ")[0]}</h1>
      <nav aria-label="Shortcuts" className="grid grid-cols-2 gap-2">
        {SHORTCUTS.map((s) => (
          <Link key={s.to} to={s.to} className="flex min-h-14 items-center justify-center rounded-xl bg-sky-800 px-3 text-center text-sm font-semibold text-white hover:bg-sky-900">{s.label}</Link>
        ))}
      </nav>

      <Card title="Recently viewed">
        {data.recently_viewed.length ? <div className="grid gap-2">{data.recently_viewed.map((l) => <LegislatorChip key={l.id} l={l} />)}</div>
          : <Empty>Profiles you open appear here.</Empty>}
      </Card>

      <Card title="Policy updates">
        {data.updates.length ? (
          <ul className="space-y-3">
            {data.updates.map((u) => (
              <li key={u.id} className="border-l-4 pl-3" style={{ borderColor: u.importance === "high" ? "#b45309" : "#cbd5e1" }}>
                <p className="text-sm font-medium">{u.importance === "high" && <span className="mr-1 text-xs font-bold uppercase text-amber-800">Important</span>}{u.headline}</p>
                <p className="text-xs text-slate-600">{u.body}</p>
                <time className="text-xs text-slate-500">{new Date(u.published_at).toLocaleDateString()}</time>
              </li>
            ))}
          </ul>
        ) : <Empty>No updates for your selected states.</Empty>}
      </Card>

      {data.favorite_votes.length > 0 && (
        <Card title="Latest votes by your favorites">
          <ul className="space-y-2 text-sm">
            {data.favorite_votes.map((v, i) => (
              <li key={i}><strong>{v.name}</strong> voted <span className={v.position === "yes" ? "text-emerald-800" : "text-red-800"}>{v.position}</span> on {v.state} {v.number} {v.title}{" "}
                <a className="text-xs text-sky-800 underline" href={v.source_url} target="_blank" rel="noreferrer">source</a></li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
