import { useEffect, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { flush, getCached, put, savedProfileIds } from "../lib/offline";
import { useData } from "../lib/hooks";
import { useSession } from "../lib/session";
import { Alert, Button, Card, Empty } from "../components/ui";

interface Prefs { notify_policy_updates: boolean; notify_favorite_votes: boolean; high_importance_only: boolean; states: string[] }
interface Summary {
  total_staff: number;
  top_profiles: { id: number; name: string; views: number }[];
  popular_searches: { query: string; searches: number; avg_results: number }[];
  feature_adoption: { feature: string; users: number; uses: number }[];
  daily_active_users: { day: string; users: number }[];
}

export default function Settings() {
  const { user, signOut, online, pending } = useSession();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [offlineCount, setOfflineCount] = useState(0);

  useEffect(() => {
    getCached<Prefs>("/api/preferences").then((r) => setPrefs(r.data)).catch(() => undefined);
    savedProfileIds().then((ids) => setOfflineCount(ids.length));
  }, []);

  async function save() {
    try {
      await put("/api/preferences", prefs);
      setSaved("Preferences saved.");
    } catch {
      setSaved("Couldn't save while offline. Try again when connected.");
    }
  }

  const toggle = (k: keyof Omit<Prefs, "states">) => setPrefs({ ...prefs!, [k]: !prefs![k] });
  return (
    <div className="space-y-4">
      <Card title="Account">
        <p className="text-sm">{user?.full_name} · {user?.email}</p>
        <Button variant="secondary" className="mt-2" onClick={signOut}>Sign out and clear this device</Button>
      </Card>

      <Card title="Offline">
        <p className="text-sm">{online ? "Online" : "Offline"} · {offlineCount} profiles saved on this device · {pending} change(s) waiting to sync</p>
        <Button variant="secondary" className="mt-2" disabled={!online || !pending} onClick={() => flush()}>Sync now</Button>
      </Card>

      {prefs && (
        <Card title="Notifications & updates">
          <fieldset className="space-y-2">
            <legend className="sr-only">Notification preferences</legend>
            {([["notify_policy_updates", "Policy updates"], ["notify_favorite_votes", "Votes by my favorites"], ["high_importance_only", "Only important updates"]] as const).map(([k, t]) => (
              <label key={k} className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-slate-200 px-3">
                <span className="text-sm">{t}</span>
                <input type="checkbox" role="switch" className="h-6 w-6 accent-sky-800" checked={prefs[k]} onChange={() => toggle(k)} />
              </label>
            ))}
          </fieldset>
          <fieldset className="mt-3">
            <legend className="mb-1 text-sm font-medium">States to follow (none = all)</legend>
            <div className="flex gap-2">
              {["CO", "NM", "WY"].map((s) => (
                <button key={s} type="button" aria-pressed={prefs.states.includes(s)}
                  onClick={() => setPrefs({ ...prefs, states: prefs.states.includes(s) ? prefs.states.filter((x) => x !== s) : [...prefs.states, s] })}
                  className={`min-h-11 min-w-14 rounded-full border text-sm font-medium ${prefs.states.includes(s) ? "border-sky-800 bg-sky-800 text-white" : "border-slate-300 bg-white"}`}>{s}</button>
              ))}
            </div>
          </fieldset>
          <Button className="mt-3" onClick={save}>Save</Button>
          {saved && <div className="mt-2"><Alert kind="info">{saved}</Alert></div>}
        </Card>
      )}

      {user?.role === "admin" && <AdminAnalytics />}
    </div>
  );
}

function AdminAnalytics() {
  const { data } = useData<Summary>("/api/analytics/summary?days=30");
  if (!data) return null;
  return (
    <Card title="Product analytics · last 30 days">
      <h3 className="text-sm font-semibold">Daily active users (of {data.total_staff} staff)</h3>
      <ResponsiveContainer width="100%" height={160}>
        <BarChart data={data.daily_active_users}><XAxis dataKey="day" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} width={24} /><Tooltip /><Bar dataKey="users" fill="#075985" /></BarChart>
      </ResponsiveContainer>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Most viewed profiles</h3>
          <ol className="list-decimal pl-5 text-sm">{data.top_profiles.map((p) => <li key={p.id}>{p.name} · {p.views}</li>)}</ol>
          {!data.top_profiles.length && <Empty>No views yet.</Empty>}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Popular searches</h3>
          <ul className="text-sm">{data.popular_searches.map((s) => <li key={s.query}>“{s.query}” · {s.searches}{s.avg_results === 0 ? " · no results" : ""}</li>)}</ul>
        </div>
      </div>
      <h3 className="mt-3 text-sm font-semibold">Feature adoption</h3>
      <ul className="text-sm">{data.feature_adoption.slice(0, 10).map((f) => <li key={f.feature} className="flex justify-between"><span>{f.feature}</span><span>{f.users} users · {f.uses} uses</span></li>)}</ul>
    </Card>
  );
}
