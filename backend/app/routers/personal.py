"""Favorites, collections, preferences, offline sync and product analytics."""
import json
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import Viewer, require_role

router = APIRouter(prefix="/api", tags=["personal"])
staff = require_role("staff")


def _legislator_exists(db: Session, lid: int) -> None:
    if not db.execute(text("SELECT 1 FROM legislators WHERE id = :l"), {"l": lid}).first():
        raise HTTPException(404, "Legislator not found")


# ------------------------------------------------------------------ favorites
@router.get("/favorites")
def favorites(db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    return [dict(r) for r in db.execute(text("""
        SELECT l.id, l.name, l.party, d.code AS district, d.state FROM favorites f
        JOIN legislators l ON l.id = f.legislator_id JOIN districts d ON d.id = l.district_id ORDER BY l.name""")).mappings()]


def add_favorite(db: Session, user_id: int, lid: int) -> None:
    _legislator_exists(db, lid)
    db.execute(text("INSERT INTO favorites (user_id, legislator_id) VALUES (:u, :l) ON CONFLICT DO NOTHING"), {"u": user_id, "l": lid})


@router.put("/favorites/{lid}", status_code=204)
def favorite(lid: int, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    add_favorite(db, user.id, lid)


@router.delete("/favorites/{lid}", status_code=204)
def unfavorite(lid: int, db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    db.execute(text("DELETE FROM favorites WHERE legislator_id = :l"), {"l": lid})


# ------------------------------------------------------------------ collections
class CollectionIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    client_id: str | None = Field(None, max_length=64)


@router.get("/collections")
def collections(db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    cols = db.execute(text("SELECT id, name, client_id, created_at FROM collections ORDER BY created_at")).mappings().all()
    items = db.execute(text("""SELECT ci.collection_id, l.id, l.name, l.party, d.code AS district FROM collection_items ci
                               JOIN legislators l ON l.id = ci.legislator_id JOIN districts d ON d.id = l.district_id
                               ORDER BY ci.added_at""")).mappings().all()
    return [{**dict(c), "legislators": [{k: i[k] for k in ("id", "name", "party", "district")} for i in items
                                        if i["collection_id"] == c["id"]]} for c in cols]


def create_collection(db: Session, user_id: int, name: str, client_id: str | None) -> int:
    if client_id:
        existing = db.execute(text("SELECT id FROM collections WHERE client_id = :c"), {"c": client_id}).scalar()
        if existing:
            return existing
    return db.execute(text("INSERT INTO collections (user_id, name, client_id) VALUES (:u, :n, :c) RETURNING id"),
                      {"u": user_id, "n": name, "c": client_id}).scalar_one()


def _collection_id(db: Session, ref: int | str) -> int:
    """Resolve a server id or an offline client id. RLS hides other users' collections."""
    row = db.execute(text("SELECT id FROM collections WHERE id::text = :r OR client_id = :r"), {"r": str(ref)}).scalar()
    if row is None:
        raise HTTPException(404, "Collection not found")
    return row


@router.post("/collections", status_code=201)
def new_collection(body: CollectionIn, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    return {"id": create_collection(db, user.id, body.name, body.client_id)}


@router.delete("/collections/{cid}", status_code=204)
def delete_collection(cid: int, db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    db.execute(text("DELETE FROM collections WHERE id = :id"), {"id": _collection_id(db, cid)})


def add_to_collection(db: Session, user_id: int, ref: int | str, lid: int) -> None:
    cid = _collection_id(db, ref)
    _legislator_exists(db, lid)
    db.execute(text("""INSERT INTO collection_items (collection_id, user_id, legislator_id) VALUES (:c, :u, :l)
                       ON CONFLICT DO NOTHING"""), {"c": cid, "u": user_id, "l": lid})


@router.put("/collections/{cid}/items/{lid}", status_code=204)
def collection_add(cid: int, lid: int, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    add_to_collection(db, user.id, cid, lid)


@router.delete("/collections/{cid}/items/{lid}", status_code=204)
def collection_remove(cid: int, lid: int, db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    db.execute(text("DELETE FROM collection_items WHERE collection_id = :c AND legislator_id = :l"),
               {"c": _collection_id(db, cid), "l": lid})


# ------------------------------------------------------------------ preferences
class PrefsIn(BaseModel):
    notify_policy_updates: bool = True
    notify_favorite_votes: bool = True
    high_importance_only: bool = False
    states: list[Literal["CO", "NM", "WY"]] = []


@router.get("/preferences")
def get_prefs(db: Session = Depends(get_db), _: Viewer = Depends(staff)):
    row = db.execute(text("SELECT notify_policy_updates, notify_favorite_votes, high_importance_only, states FROM preferences")).mappings().first()
    return dict(row) if row else PrefsIn().model_dump()


@router.put("/preferences")
def set_prefs(body: PrefsIn, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    db.execute(text("""INSERT INTO preferences (user_id, notify_policy_updates, notify_favorite_votes, high_importance_only, states)
                       VALUES (:u, :a, :b, :c, :s) ON CONFLICT (user_id) DO UPDATE SET
                       notify_policy_updates = EXCLUDED.notify_policy_updates, notify_favorite_votes = EXCLUDED.notify_favorite_votes,
                       high_importance_only = EXCLUDED.high_importance_only, states = EXCLUDED.states"""),
               {"u": user.id, "a": body.notify_policy_updates, "b": body.notify_favorite_votes, "c": body.high_importance_only,
                "s": body.states})
    return body


# ------------------------------------------------------------------ offline sync
class SyncOp(BaseModel):
    op_id: str = Field(min_length=8, max_length=64)
    type: Literal["favorite_add", "favorite_remove", "collection_create", "collection_add", "collection_remove", "collection_delete"]
    legislator_id: int | None = None
    collection: int | str | None = None
    name: str | None = Field(None, max_length=80)


class SyncIn(BaseModel):
    ops: list[SyncOp] = Field(max_length=200)


@router.post("/sync")
def sync(body: SyncIn, db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    """Replay changes made offline, in order. Each op_id is applied at most once, so retries are safe."""
    results = []
    for op in body.ops:
        if db.execute(text("SELECT 1 FROM sync_log WHERE op_id = :o"), {"o": op.op_id}).first():
            results.append({"op_id": op.op_id, "status": "duplicate"})
            continue
        try:
            with db.begin_nested():
                if op.type == "favorite_add":
                    add_favorite(db, user.id, op.legislator_id)
                elif op.type == "favorite_remove":
                    db.execute(text("DELETE FROM favorites WHERE legislator_id = :l"), {"l": op.legislator_id})
                elif op.type == "collection_create":
                    create_collection(db, user.id, op.name or "Untitled", str(op.collection) if op.collection else None)
                elif op.type == "collection_add":
                    add_to_collection(db, user.id, op.collection, op.legislator_id)
                elif op.type == "collection_remove":
                    db.execute(text("DELETE FROM collection_items WHERE collection_id = :c AND legislator_id = :l"),
                               {"c": _collection_id(db, op.collection), "l": op.legislator_id})
                elif op.type == "collection_delete":
                    db.execute(text("DELETE FROM collections WHERE id = :c"), {"c": _collection_id(db, op.collection)})
                db.execute(text("INSERT INTO sync_log (user_id, op_id) VALUES (:u, :o)"), {"u": user.id, "o": op.op_id})
            results.append({"op_id": op.op_id, "status": "applied"})
        except HTTPException as exc:
            # Record rejected ops too, so the client stops retrying something that can never succeed.
            db.execute(text("INSERT INTO sync_log (user_id, op_id) VALUES (:u, :o) ON CONFLICT DO NOTHING"), {"u": user.id, "o": op.op_id})
            results.append({"op_id": op.op_id, "status": "rejected", "reason": exc.detail})
    return {"results": results}


# ------------------------------------------------------------------ analytics
TRACKED = Literal["page_view", "feature_used", "offline_session", "install_prompt", "map_interaction", "share"]


class EventIn(BaseModel):
    event: TRACKED
    properties: dict[str, Any] = Field(default_factory=dict)


@router.post("/analytics/events", status_code=202)
def track(events: list[EventIn], db: Session = Depends(get_db), user: Viewer = Depends(staff)):
    for e in events[:50]:
        db.execute(text("INSERT INTO analytics_events (user_id, event, properties) VALUES (:u, :e, CAST(:p AS jsonb))"),
                   {"u": user.id, "e": e.event, "p": json.dumps(e.properties)[:2000]})
    return {"accepted": min(len(events), 50)}


@router.get("/analytics/summary")
def summary(days: int = 30, db: Session = Depends(get_db), _: Viewer = Depends(require_role("admin"))):
    p = {"d": min(max(days, 1), 365)}
    window = "created_at > now() - make_interval(days => :d)"
    q = lambda sql: [dict(r) for r in db.execute(text(sql), p).mappings()]  # noqa: E731
    return {
        "top_profiles": q(f"""SELECT l.id, l.name, count(*) AS views FROM analytics_events e
                              JOIN legislators l ON l.id = (e.properties->>'legislator_id')::int
                              WHERE e.event = 'profile_view' AND {window} GROUP BY l.id, l.name ORDER BY views DESC LIMIT 10"""),
        "popular_searches": q(f"""SELECT properties->>'q' AS query, count(*) AS searches,
                                         round(avg((properties->>'results')::int), 1) AS avg_results
                                  FROM analytics_events WHERE event = 'search' AND {window}
                                  GROUP BY 1 ORDER BY searches DESC LIMIT 10"""),
        "feature_adoption": q(f"""SELECT coalesce(properties->>'feature', event) AS feature, count(DISTINCT user_id) AS users,
                                         count(*) AS uses
                                  FROM analytics_events WHERE {window} GROUP BY 1 ORDER BY users DESC, uses DESC"""),
        "daily_active_users": q(f"""SELECT created_at::date AS day, count(DISTINCT user_id) AS users FROM analytics_events
                                    WHERE {window} GROUP BY 1 ORDER BY 1"""),
        "total_staff": db.execute(text("SELECT count(*) FROM users WHERE active")).scalar_one(),
    }
