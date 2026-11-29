"""Legislators, districts, search, geographic lookups and the home dashboard."""
import json
import math

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import Viewer, require_role
from app.services.positions import climate_record

router = APIRouter(prefix="/api", tags=["reference"])
staff = require_role("staff")


def _event(db: Session, user_id: int, event: str, props: dict) -> None:
    db.execute(text("INSERT INTO analytics_events (user_id, event, properties) VALUES (:u, :e, CAST(:p AS jsonb))"),
               {"u": user_id, "e": event, "p": json.dumps(props)})


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    prefs = db.execute(text("SELECT * FROM preferences")).mappings().first()
    states = list(prefs["states"]) if prefs and prefs["states"] else None
    high_only = bool(prefs and prefs["high_importance_only"])
    updates = db.execute(text("""
        SELECT id, state, bill_id, headline, body, importance, published_at FROM policy_updates
        WHERE (CAST(:states AS text[]) IS NULL OR state = ANY(:states)) AND (NOT :high OR importance = 'high')
        ORDER BY published_at DESC LIMIT 10"""), {"states": states, "high": high_only}).mappings().all()
    recent = db.execute(text("""
        SELECT l.id, l.name, l.party, d.code AS district FROM recently_viewed r
        JOIN legislators l ON l.id = r.legislator_id JOIN districts d ON d.id = l.district_id
        ORDER BY r.viewed_at DESC LIMIT 6""")).mappings().all()
    favorites = db.execute(text("""
        SELECT l.id, l.name, l.party, d.code AS district FROM favorites f
        JOIN legislators l ON l.id = f.legislator_id JOIN districts d ON d.id = l.district_id
        ORDER BY f.created_at DESC LIMIT 6""")).mappings().all()
    fav_votes = db.execute(text("""
        SELECT l.name, b.number, b.state, b.title, v.position, v.vote_date, v.source_url FROM votes v
        JOIN favorites f ON f.legislator_id = v.legislator_id
        JOIN legislators l ON l.id = v.legislator_id JOIN bills b ON b.id = v.bill_id
        ORDER BY v.vote_date DESC LIMIT 5""")).mappings().all()
    return {"user": user.full_name, "updates": [dict(u) for u in updates], "recently_viewed": [dict(r) for r in recent],
            "favorites": [dict(f) for f in favorites], "favorite_votes": [dict(v) for v in fav_votes]}


@router.get("/search")
def search(q: str = Query(min_length=1, max_length=80), db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    like = f"%{q.strip()}%"
    legislators = db.execute(text("""
        SELECT l.id, l.name, l.party, d.code AS district, d.state FROM legislators l JOIN districts d ON d.id = l.district_id
        WHERE l.name ILIKE :q OR d.code ILIKE :q OR d.name ILIKE :q ORDER BY l.name LIMIT 20"""), {"q": like}).mappings().all()
    districts = db.execute(text("SELECT id, code, name, state FROM districts WHERE code ILIKE :q OR name ILIKE :q LIMIT 10"),
                           {"q": like}).mappings().all()
    _event(db, user.id, "search", {"q": q.strip().lower()[:80], "results": len(legislators) + len(districts)})
    return {"legislators": [dict(r) for r in legislators], "districts": [dict(r) for r in districts]}


@router.get("/legislators")
def legislators(state: str | None = None, party: str | None = None, db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    return [dict(r) for r in db.execute(text("""
        SELECT l.id, l.name, l.party, l.chamber, d.code AS district, d.state FROM legislators l JOIN districts d ON d.id = l.district_id
        WHERE (CAST(:s AS text) IS NULL OR d.state = :s) AND (CAST(:p AS text) IS NULL OR l.party = :p)
        ORDER BY d.state, d.code"""), {"s": state, "p": party}).mappings()]


@router.get("/legislators/{lid}")
def legislator(lid: int, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    leg = db.execute(text("""
        SELECT l.*, d.code AS district, d.name AS district_name, d.state FROM legislators l
        JOIN districts d ON d.id = l.district_id WHERE l.id = :id"""), {"id": lid}).mappings().first()
    if not leg:
        raise HTTPException(404, "Legislator not found")
    q = lambda sql: [dict(r) for r in db.execute(text(sql), {"id": lid, "d": leg["district_id"]}).mappings()]  # noqa: E731
    db.execute(text("""INSERT INTO recently_viewed (user_id, legislator_id) VALUES (:u, :l)
                       ON CONFLICT (user_id, legislator_id) DO UPDATE SET viewed_at = now()"""), {"u": user.id, "l": lid})
    _event(db, user.id, "profile_view", {"legislator_id": lid})
    return {
        **dict(leg),
        "terms": q("SELECT start_year, end_year, chamber FROM terms WHERE legislator_id = :id ORDER BY start_year"),
        "elections": q("SELECT year, winner_party, margin_pct, turnout_pct FROM elections WHERE district_id = :d ORDER BY year DESC"),
        "sponsored_bills": q("""SELECT b.id, b.state, b.number, b.title, b.status, b.source_url FROM sponsorships s
                                JOIN bills b ON b.id = s.bill_id WHERE s.legislator_id = :id ORDER BY b.introduced_on DESC"""),
        "voting_record": q("""SELECT b.number, b.title, b.topic, v.position, v.vote_date, v.source_url FROM votes v
                              JOIN bills b ON b.id = v.bill_id WHERE v.legislator_id = :id ORDER BY v.vote_date DESC"""),
        "climate": climate_record(db, lid),
        "is_favorite": db.execute(text("SELECT 1 FROM favorites WHERE legislator_id = :id"), {"id": lid}).first() is not None,
    }


# ------------------------------------------------------------------ geography
@router.get("/districts/geojson")
def districts_geojson(metric: str = "population", db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    rows = db.execute(text("""
        SELECT d.id, d.code, d.name, d.state, d.geometry, s.value, s.unit, l.name AS legislator, l.party
        FROM districts d LEFT JOIN district_stats s ON s.district_id = d.id AND s.metric = :m
        LEFT JOIN legislators l ON l.district_id = d.id ORDER BY d.code"""), {"m": metric}).mappings()
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": r["id"], "geometry": r["geometry"],
         "properties": {k: r[k] for k in ("id", "code", "name", "state", "value", "unit", "legislator", "party")}} for r in rows]}


@router.get("/districts/{did}")
def district(did: int, db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    d = db.execute(text("""SELECT d.id, d.code, d.name, d.state, d.center_lat, d.center_lng, l.id AS legislator_id,
                                  l.name AS legislator, l.party
                           FROM districts d LEFT JOIN legislators l ON l.district_id = d.id WHERE d.id = :id"""),
                   {"id": did}).mappings().first()
    if not d:
        raise HTTPException(404, "District not found")
    stats = db.execute(text("SELECT metric, category, value, unit, year FROM district_stats WHERE district_id = :id ORDER BY category, metric"),
                       {"id": did}).mappings().all()
    return {**dict(d), "stats": [dict(s) for s in stats]}


@router.get("/districts-compare")
def compare(ids: str, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    try:
        id_list = [int(x) for x in ids.split(",") if x][:4]
    except ValueError:
        raise HTTPException(422, "ids must be comma-separated integers")
    if len(id_list) < 2:
        raise HTTPException(422, "Choose at least two districts")
    stmt = text("""SELECT d.id, d.code, s.metric, s.category, s.value, s.unit FROM district_stats s
                   JOIN districts d ON d.id = s.district_id WHERE d.id IN :ids ORDER BY s.category, s.metric, d.code""").bindparams(
        bindparam("ids", expanding=True))
    _event(db, user.id, "district_compare", {"count": len(id_list)})
    return [dict(r) for r in db.execute(stmt, {"ids": id_list}).mappings()]


def _contains(polygon: list, lng: float, lat: float) -> bool:
    """Ray-casting point-in-polygon test on the outer ring."""
    ring, inside = polygon[0], False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def _km(lat1, lng1, lat2, lng2) -> float:
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lng2 - lng1)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(a))


@router.get("/districts-nearby")
def nearby(lat: float = Query(ge=-90, le=90), lng: float = Query(ge=-180, le=180), limit: int = Query(5, ge=1, le=10),
           db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    rows = db.execute(text("""SELECT d.id, d.code, d.name, d.state, d.geometry, d.center_lat, d.center_lng, l.id AS legislator_id,
                                     l.name AS legislator, l.party
                              FROM districts d LEFT JOIN legislators l ON l.district_id = d.id""")).mappings().all()
    results = []
    for r in rows:
        results.append({k: r[k] for k in ("id", "code", "name", "state", "legislator_id", "legislator", "party")} | {
            "contains_location": r["geometry"]["type"] == "Polygon" and _contains(r["geometry"]["coordinates"], lng, lat),
            "distance_km": round(_km(lat, lng, r["center_lat"], r["center_lng"]), 1)})
    results.sort(key=lambda x: (not x["contains_location"], x["distance_km"]))
    _event(db, user.id, "nearby_lookup", {})
    return results[:limit]
