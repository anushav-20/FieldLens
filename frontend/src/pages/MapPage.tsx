import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { GeoJSON, MapContainer, TileLayer } from "react-leaflet";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Layer } from "leaflet";
import "leaflet/dist/leaflet.css";
import { fmt, label, useData } from "../lib/hooks";
import { getCached, track } from "../lib/offline";
import { CacheNotice, PartyTag } from "../components/Layout";
import { Alert, Button, Card, Spinner, inputClass } from "../components/ui";

interface Props { id: number; code: string; name: string; state: string; value: number | null; unit: string | null; legislator: string; party: string }
interface Stat { metric: string; category: string; value: number; unit: string }
interface District { id: number; code: string; name: string; legislator_id: number; legislator: string; party: string; stats: Stat[] }
interface Near { id: number; code: string; name: string; legislator_id: number; legislator: string; party: string; contains_location: boolean; distance_km: number }

const METRICS = ["population", "median_income", "poverty_rate", "renewable_share", "pm25", "extreme_heat_days", "wildfire_risk"];
// Colour-blind-safe sequential palette (light to dark).
const PALETTE = ["#eff6ff", "#bfdbfe", "#60a5fa", "#2563eb", "#1e3a8a"];

export default function MapPage() {
  const [params] = useSearchParams();
  const [metric, setMetric] = useState("population");
  const { data: geo, fromCache, savedAt } = useData<FeatureCollection<Geometry, Props>>(`/api/districts/geojson?metric=${metric}`);
  const [selected, setSelected] = useState<number | null>(params.get("district") ? Number(params.get("district")) : null);
  const [compare, setCompare] = useState<number[]>([]);
  const [near, setNear] = useState<Near[] | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  const scale = useMemo(() => {
    const vals = (geo?.features ?? []).map((f) => f.properties.value ?? 0);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    return (v: number | null) => (v == null ? "#e2e8f0" : PALETTE[Math.min(4, Math.floor(((v - lo) / (hi - lo || 1)) * 5))]);
  }, [geo]);

  function findNearby() {
    setGeoError(null);
    if (!navigator.geolocation) return setGeoError("Location is not available on this device.");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        track("feature_used", { feature: "nearby" });
        try {
          setNear((await getCached<Near[]>(`/api/districts-nearby?lat=${pos.coords.latitude.toFixed(3)}&lng=${pos.coords.longitude.toFixed(3)}`)).data);
        } catch (e) {
          setGeoError((e as Error).message);
        }
      },
      () => setGeoError("Location permission was denied. You can still pick a district on the map."),
      { timeout: 10_000, maximumAge: 300_000 },
    );
  }

  useEffect(() => {
    if (params.get("nearby")) findNearby();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onEach = (f: Feature<Geometry, Props>, layer: Layer) => {
    layer.bindTooltip(`${f.properties.code}: ${fmt(f.properties.value)} ${f.properties.unit ?? ""}`);
    layer.on("click", () => { setSelected(f.properties.id); track("map_interaction", { action: "select" }); });
  };

  return (
    <div className="space-y-3">
      <CacheNotice fromCache={fromCache} savedAt={savedAt} />
      <div className="flex gap-2">
        <select aria-label="Map statistic" className={inputClass} value={metric} onChange={(e) => setMetric(e.target.value)}>
          {METRICS.map((m) => <option key={m} value={m}>{label(m)}</option>)}
        </select>
        <Button onClick={findNearby} className="whitespace-nowrap">Near me</Button>
      </div>
      {geoError && <Alert kind="info">{geoError}</Alert>}
      {near && (
        <Card title="Nearby districts">
          <ul className="space-y-2 text-sm">
            {near.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-2">
                <button className="text-left text-sky-800 underline" onClick={() => setSelected(n.id)}>{n.name}</button>
                <span className="text-xs text-slate-600">{n.contains_location ? "You are here" : `${n.distance_km} km`}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="h-[45vh] min-h-72 overflow-hidden rounded-xl border border-slate-200" aria-label="District map">
        <MapContainer center={[38, -106.5]} zoom={5} className="h-full w-full" touchZoom>
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {geo && <GeoJSON key={`${metric}-${selected}`} data={geo} onEachFeature={onEach}
            style={(f) => ({ fillColor: scale(f?.properties.value ?? null), fillOpacity: 0.85, weight: f?.properties.id === selected ? 3 : 1, color: f?.properties.id === selected ? "#0f172a" : "#475569" })} />}
        </MapContainer>
      </div>
      {selected && <DistrictSheet id={selected} compare={compare} setCompare={setCompare} />}
      {compare.length >= 2 && <CompareTable ids={compare} />}
    </div>
  );
}

function DistrictSheet({ id, compare, setCompare }: { id: number; compare: number[]; setCompare: (v: number[]) => void }) {
  const { data } = useData<District>(`/api/districts/${id}`);
  if (!data) return <Spinner />;
  const inCompare = compare.includes(id);
  return (
    <Card title={data.name} actions={
      <Button variant="secondary" disabled={!inCompare && compare.length >= 4}
        onClick={() => setCompare(inCompare ? compare.filter((x) => x !== id) : [...compare, id])}>{inCompare ? "Remove from compare" : "Compare"}</Button>
    }>
      <Link to={`/legislators/${data.legislator_id}`} className="mb-3 flex min-h-11 items-center gap-2 rounded-lg bg-sky-50 px-3 text-sm font-medium text-sky-900">
        <PartyTag party={data.party} /> Rep. {data.legislator} →
      </Link>
      {["demographic", "environmental"].map((cat) => (
        <div key={cat} className="mb-2">
          <h3 className="text-xs font-semibold uppercase text-slate-500">{cat}</h3>
          <dl className="grid grid-cols-2 gap-x-4 text-sm">
            {data.stats.filter((s) => s.category === cat).map((s) => (
              <div key={s.metric} className="flex justify-between border-b border-slate-100 py-1"><dt className="text-slate-600">{label(s.metric)}</dt><dd className="font-medium tabular-nums">{fmt(s.value)}</dd></div>
            ))}
          </dl>
        </div>
      ))}
    </Card>
  );
}

function CompareTable({ ids }: { ids: number[] }) {
  const { data } = useData<{ id: number; code: string; metric: string; value: number; unit: string }[]>(`/api/districts-compare?ids=${ids.join(",")}`);
  if (!data) return <Spinner />;
  const codes = [...new Set(data.map((r) => r.code))];
  const metrics = [...new Set(data.map((r) => r.metric))];
  return (
    <Card title="Compare districts">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className="text-left">Statistic</th>{codes.map((c) => <th key={c} className="text-right">{c}</th>)}</tr></thead>
          <tbody>{metrics.map((m) => (
            <tr key={m} className="border-t border-slate-100">
              <th scope="row" className="py-1 text-left font-normal">{label(m)}</th>
              {codes.map((c) => <td key={c} className="text-right tabular-nums">{fmt(data.find((r) => r.code === c && r.metric === m)?.value)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  );
}
