"""Climate policy positions derived only from sourced public records (recorded votes and sponsorships).

The summary never guesses: it reports how many climate-relevant votes the legislator cast, how many
aligned with the pro-climate side, and links every one of them to its source record.
"""
from sqlalchemy import text
from sqlalchemy.orm import Session

MIN_VOTES = 3


def climate_record(db: Session, legislator_id: int) -> dict:
    votes = [dict(r) for r in db.execute(text("""
        SELECT v.vote_date, v.position, v.source_url, b.id AS bill_id, b.state, b.number, b.title, b.climate_stance, b.topic
        FROM votes v JOIN bills b ON b.id = v.bill_id
        WHERE v.legislator_id = :l AND b.climate_stance <> 'neutral'
        ORDER BY v.vote_date DESC"""), {"l": legislator_id}).mappings()]
    cast = [v for v in votes if v["position"] != "absent"]
    for v in votes:
        v["aligned"] = None if v["position"] == "absent" else (
            (v["position"] == "yes") == (v["climate_stance"] == "pro_climate"))
    aligned = sum(1 for v in cast if v["aligned"])
    sponsored = [dict(r) for r in db.execute(text("""
        SELECT b.id AS bill_id, b.number, b.title, b.climate_stance, b.source_url FROM sponsorships s
        JOIN bills b ON b.id = s.bill_id WHERE s.legislator_id = :l AND b.climate_stance <> 'neutral'"""),
        {"l": legislator_id}).mappings()]

    if len(cast) < MIN_VOTES:
        summary, share = "Insufficient record", None
    else:
        share = round(aligned / len(cast), 2)
        summary = "Generally supportive" if share >= 0.7 else "Mixed record" if share >= 0.3 else "Generally opposed"
    return {
        "summary": summary,
        "pro_climate_share": share,
        "votes_counted": len(cast),
        "votes_aligned": aligned,
        "absences": len(votes) - len(cast),
        "method": (f"Share of recorded votes on climate-related bills cast on the pro-climate side. "
                   f"At least {MIN_VOTES} votes are needed for a summary. Every vote links to its source record."),
        "evidence": votes,
        "sponsored_climate_bills": sponsored,
    }
