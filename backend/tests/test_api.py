import uuid


def op(type_, **kw):
    return {"op_id": uuid.uuid4().hex, "type": type_, **kw}


def test_requires_login(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/api/dashboard").status_code == 401
    assert client.get("/api/legislators/1").status_code == 401


def test_legislator_profile_with_sourced_climate_record(client, staff):
    leg = client.get("/api/legislators", params={"state": "CO"}, headers=staff).json()[0]
    p = client.get(f"/api/legislators/{leg['id']}", headers=staff).json()
    assert p["name"] == leg["name"] and p["terms"] and p["elections"] and p["voting_record"]
    climate = p["climate"]
    assert climate["votes_counted"] == len([v for v in climate["evidence"] if v["position"] != "absent"])
    assert all(v["source_url"].startswith("https://") for v in climate["evidence"])
    if climate["votes_counted"] >= 3:
        assert climate["summary"] in {"Generally supportive", "Mixed record", "Generally opposed"}
        assert climate["pro_climate_share"] == round(climate["votes_aligned"] / climate["votes_counted"], 2)
    else:
        assert climate["summary"] == "Insufficient record" and climate["pro_climate_share"] is None


def test_recently_viewed_appears_on_dashboard(client, staff):
    ids = [l["id"] for l in client.get("/api/legislators", headers=staff).json()[:2]]
    for i in ids:
        client.get(f"/api/legislators/{i}", headers=staff)
    dash = client.get("/api/dashboard", headers=staff).json()
    assert [r["id"] for r in dash["recently_viewed"][:2]] == list(reversed(ids))
    assert dash["updates"]


def test_search_and_nearby(client, staff):
    leg = client.get("/api/legislators", headers=staff).json()[5]
    found = client.get("/api/search", params={"q": leg["name"].split()[1]}, headers=staff).json()
    assert any(l["id"] == leg["id"] for l in found["legislators"])

    # Denver is inside Colorado; the first result must be the district containing it.
    near = client.get("/api/districts-nearby", params={"lat": 39.74, "lng": -104.99}, headers=staff).json()
    assert near[0]["contains_location"] and near[0]["state"] == "CO"
    assert [n["distance_km"] for n in near[1:]] == sorted(n["distance_km"] for n in near[1:])


def test_district_detail_and_compare(client, staff):
    geo = client.get("/api/districts/geojson", headers=staff).json()
    assert len(geo["features"]) == 24
    a, b = geo["features"][0]["id"], geo["features"][1]["id"]
    detail = client.get(f"/api/districts/{a}", headers=staff).json()
    assert {s["category"] for s in detail["stats"]} == {"demographic", "environmental"}
    rows = client.get("/api/districts-compare", params={"ids": f"{a},{b}"}, headers=staff).json()
    assert {r["id"] for r in rows} == {a, b}
    assert client.get("/api/districts-compare", params={"ids": str(a)}, headers=staff).status_code == 422


def test_favorites_and_collections_are_private(client, staff, staff2):
    lid = client.get("/api/legislators", headers=staff).json()[3]["id"]
    assert client.put(f"/api/favorites/{lid}", headers=staff).status_code == 204
    assert any(f["id"] == lid for f in client.get("/api/favorites", headers=staff).json())
    assert client.get("/api/favorites", headers=staff2).json() == []

    cid = client.post("/api/collections", json={"name": "Energy committee"}, headers=staff).json()["id"]
    assert client.put(f"/api/collections/{cid}/items/{lid}", headers=staff).status_code == 204
    assert client.get("/api/collections", headers=staff2).json() == []
    # Another user cannot add to, or delete, this collection: RLS hides it, so it looks like 404.
    assert client.put(f"/api/collections/{cid}/items/{lid}", headers=staff2).status_code == 404
    assert client.delete(f"/api/collections/{cid}", headers=staff2).status_code == 404


def test_offline_sync_is_ordered_and_idempotent(client, staff2):
    leg = client.get("/api/legislators", headers=staff2).json()
    ops = [op("collection_create", collection="local-abc123", name="Trip to Santa Fe"),
           op("collection_add", collection="local-abc123", legislator_id=leg[0]["id"]),
           op("favorite_add", legislator_id=leg[1]["id"]),
           op("favorite_add", legislator_id=999999)]
    first = client.post("/api/sync", json={"ops": ops}, headers=staff2).json()["results"]
    assert [r["status"] for r in first] == ["applied", "applied", "applied", "rejected"]
    again = client.post("/api/sync", json={"ops": ops}, headers=staff2).json()["results"]
    assert {r["status"] for r in again} == {"duplicate"}

    cols = client.get("/api/collections", headers=staff2).json()
    trip = next(c for c in cols if c["client_id"] == "local-abc123")
    assert [l["id"] for l in trip["legislators"]] == [leg[0]["id"]]
    assert [f["id"] for f in client.get("/api/favorites", headers=staff2).json()] == [leg[1]["id"]]


def test_preferences_filter_dashboard(client, staff):
    client.put("/api/preferences", json={"states": ["WY"], "high_importance_only": False}, headers=staff)
    updates = client.get("/api/dashboard", headers=staff).json()["updates"]
    assert updates and all(u["state"] == "WY" for u in updates)
    assert client.put("/api/preferences", json={"states": ["TX"]}, headers=staff).status_code == 422
    client.put("/api/preferences", json={"states": []}, headers=staff)


def test_analytics_admin_only(client, staff, admin):
    assert client.post("/api/analytics/events", json=[{"event": "feature_used", "properties": {"feature": "map"}}],
                       headers=staff).status_code == 202
    assert client.post("/api/analytics/events", json=[{"event": "hacked"}], headers=staff).status_code == 422
    assert client.get("/api/analytics/summary", headers=staff).status_code == 403
    s = client.get("/api/analytics/summary", headers=admin).json()
    assert s["top_profiles"] and s["popular_searches"] and any(f["feature"] == "map" for f in s["feature_adoption"])
    assert s["daily_active_users"][0]["users"] >= 1
