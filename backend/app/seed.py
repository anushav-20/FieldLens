"""Load sample districts, legislators, bills, votes and policy updates.

All legislators, bills, votes and elections are FICTIONAL SAMPLE DATA. State codes are real;
district boundaries are simplified grids. Source links point at example.org placeholders and
should be replaced with links to real legislative records when real data is loaded.

Usage:  python -m app.seed
"""
import json
import random
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import create_engine, text

from app.core.config import settings
from app.core.security import hash_password

STATES = [("CO", "Colorado", (-109.05, 37.0, -102.04, 41.0)), ("NM", "New Mexico", (-109.05, 31.8, -103.0, 37.0)),
          ("WY", "Wyoming", (-111.05, 41.0, -104.05, 45.0))]
COLS, ROWS = 4, 2
FIRST = ["Alma", "Brian", "Celia", "Dev", "Esme", "Frank", "Gita", "Hector", "Ines", "Jamal", "Keiko", "Liam",
         "Marisol", "Nils", "Olu", "Pia", "Quinn", "Ravi", "Selah", "Tomas", "Uma", "Wes", "Yara", "Zane"]
LAST = ["Archuleta", "Bell", "Cordova", "Duran", "Eagleheart", "Fisk", "Gallegos", "Hayes", "Iwamoto", "Jensen",
        "Kowalski", "Lucero", "Montoya", "Novak", "Okafor", "Padilla"]
COMMITTEES = ["Energy & Environment", "Transportation", "Agriculture & Water", "Appropriations", "Health",
              "Local Government", "Natural Resources"]
BILLS = [
    ("Clean Energy Standard Act", "pro_climate", "energy"), ("Methane Leak Detection Act", "pro_climate", "emissions"),
    ("EV Charging Corridors Act", "pro_climate", "transportation"), ("Community Solar Act", "pro_climate", "energy"),
    ("Wildfire Resilience Grants", "pro_climate", "resilience"), ("Oil and Gas Setback Rollback", "anti_climate", "emissions"),
    ("Coal Plant Retirement Delay", "anti_climate", "energy"), ("Electric School Bus Program", "pro_climate", "transportation"),
    ("Water Conservation Incentives", "pro_climate", "resilience"), ("Utility Rate Freeze Act", "neutral", "energy"),
]
DEMO_PASSWORD = "Password123!"


def seed(admin_url: str | None = None) -> None:
    rng = random.Random(23)
    engine = create_engine(admin_url or settings.admin_database_url, future=True)
    with engine.begin() as conn:
        if conn.execute(text("SELECT count(*) FROM districts")).scalar_one():
            print("Seed data already present; skipping.")
            return
        legislators: dict[str, list[int]] = {}
        for code, _name, (w, s, e, n) in STATES:
            legislators[code] = []
            dx, dy = (e - w) / COLS, (n - s) / ROWS
            k = 0
            for r in range(ROWS):
                for c in range(COLS):
                    k += 1
                    x0, y0 = w + c * dx, n - (r + 1) * dy
                    geom = {"type": "Polygon", "coordinates": [[[x0, y0], [x0 + dx, y0], [x0 + dx, y0 + dy], [x0, y0 + dy], [x0, y0]]]}
                    did = conn.execute(text("""
                        INSERT INTO districts (state, code, name, geometry, center_lat, center_lng)
                        VALUES (:s, :c, :n, CAST(:g AS jsonb), :lat, :lng) RETURNING id"""),
                        {"s": code, "c": f"{code}-{k:02d}", "n": f"{code} House District {k}", "g": json.dumps(geom),
                         "lat": y0 + dy / 2, "lng": x0 + dx / 2}).scalar_one()
                    for metric, cat, unit, lo, hi in [
                        ("population", "demographic", "people", 60000, 190000), ("median_income", "demographic", "USD", 42000, 98000),
                        ("median_age", "demographic", "years", 29, 48), ("poverty_rate", "demographic", "%", 6, 24),
                        ("pm25", "environmental", "ug/m3", 4, 12), ("renewable_share", "environmental", "%", 12, 60),
                        ("extreme_heat_days", "environmental", "days/yr", 4, 45), ("wildfire_risk", "environmental", "0-100", 5, 95)]:
                        conn.execute(text("INSERT INTO district_stats VALUES (:d, :m, :c, :v, :u, 2025)"),
                                     {"d": did, "m": metric, "c": cat, "v": round(rng.uniform(lo, hi), 1), "u": unit})
                    party = rng.choice(["Democratic", "Republican"])
                    first = rng.choice([2014, 2016, 2018, 2020, 2022, 2024])
                    name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
                    lid = conn.execute(text("""
                        INSERT INTO legislators (name, party, chamber, district_id, first_elected, committees, email, phone)
                        VALUES (:n, :p, 'House', :d, :f, :c, :e, :ph) RETURNING id"""),
                        {"n": name, "p": party, "d": did, "f": first, "c": rng.sample(COMMITTEES, 2),
                         "e": f"{name.lower().replace(' ', '.')}@example.org", "ph": f"555-01{rng.randint(10, 99)}"}).scalar_one()
                    legislators[code].append(lid)
                    for y in range(first, 2025, 2):
                        conn.execute(text("INSERT INTO terms VALUES (:l, :s, :e, 'House', NULL)"),
                                     {"l": lid, "s": y + 1, "e": y + 2 if y + 2 <= 2025 else None})
                    for y in (2020, 2022, 2024):
                        conn.execute(text("INSERT INTO elections VALUES (:d, :y, :w, :p, :m, :t)"),
                                     {"d": did, "y": y, "w": lid if y >= first else None, "p": party,
                                      "m": round(rng.uniform(1, 35), 1), "t": round(rng.uniform(45, 78), 1)})

        now = datetime.now(timezone.utc)
        for code, state_name, _ in STATES:
            num = 100
            party_of = dict(conn.execute(text("""SELECT l.id, l.party FROM legislators l JOIN districts d ON d.id = l.district_id
                                                 WHERE d.state = :s"""), {"s": code}).all())
            for title, stance, topic in rng.sample(BILLS, k=8):
                num += rng.randint(4, 50)
                number = f"HB {num}"
                introduced = date(2025, 1, 15) + timedelta(days=rng.randint(0, 70))
                status = rng.choice(["in committee", "passed House", "signed", "failed"])
                src = f"https://example.org/sample/{code.lower()}/2025/{number.replace(' ', '').lower()}"
                bid = conn.execute(text("""INSERT INTO bills (state, number, title, climate_stance, topic, status, introduced_on, source_url)
                                           VALUES (:s, :n, :t, :cs, :tp, :st, :d, :u) RETURNING id"""),
                                   {"s": code, "n": number, "t": title, "cs": stance, "tp": topic, "st": status, "d": introduced, "u": src}).scalar_one()
                for lid in rng.sample(legislators[code], k=2):
                    conn.execute(text("INSERT INTO sponsorships VALUES (:b, :l)"), {"b": bid, "l": lid})
                if status != "in committee":
                    vote_date = introduced + timedelta(days=rng.randint(20, 60))
                    for lid in legislators[code]:
                        # Party lean plus noise keeps the sample realistic without being deterministic.
                        lean = 0.8 if (party_of[lid] == "Democratic") == (stance == "pro_climate") else 0.25
                        if stance == "neutral":
                            lean = 0.6
                        pos = "absent" if rng.random() < 0.05 else ("yes" if rng.random() < lean else "no")
                        conn.execute(text("INSERT INTO votes (bill_id, legislator_id, vote_date, position, source_url) VALUES (:b, :l, :d, :p, :u)"),
                                     {"b": bid, "l": lid, "d": vote_date, "p": pos, "u": f"{src}#roll-call"})
                if rng.random() < 0.6:
                    conn.execute(text("""INSERT INTO policy_updates (state, bill_id, headline, body, importance, published_at)
                                         VALUES (:s, :b, :h, :body, :i, :t)"""),
                                 {"s": code, "b": bid, "h": f"{state_name} {number} {status}: {title}",
                                  "body": f"{title} ({number}) is now '{status}'. Sample update for demonstration.",
                                  "i": "high" if stance != "neutral" and status in ("signed", "failed") else "normal",
                                  "t": now - timedelta(hours=rng.randint(1, 24 * 20))})

        pw = hash_password(DEMO_PASSWORD)
        for email, name, role in [("staff@fieldlens.dev", "Sasha Staff", "staff"), ("staff2@fieldlens.dev", "Theo Second", "staff"),
                                  ("admin@fieldlens.dev", "Alex Admin", "admin")]:
            conn.execute(text("INSERT INTO users (email, password_hash, full_name, role) VALUES (:e, :p, :n, :r)"),
                         {"e": email, "p": pw, "n": name, "r": role})
    engine.dispose()
    print(f"Seeded {len(STATES) * COLS * ROWS} districts, legislators, bills, votes and demo users (password: {DEMO_PASSWORD}).")


if __name__ == "__main__":
    seed()
