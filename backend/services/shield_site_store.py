"""Persistent store for Shield site-level scam intelligence (per-domain verdicts + global keywords)."""

from __future__ import annotations

from datetime import datetime, timezone
from urllib.parse import urlparse

import aiosqlite


def normalize_ecommerce_domain(url: str) -> str:
    if not url:
        return "unknown"
    parsed = urlparse(url if "://" in url else f"https://{url}")
    host = (parsed.hostname or "").strip().lower()
    if host.startswith("www."):
        host = host[4:]
    return host or "unknown"


async def get_site_verdict(db: aiosqlite.Connection, domain: str) -> dict | None:
    cur = await db.execute(
        "SELECT domain, is_scam, summary, first_seen, last_updated "
        "FROM shield_site_verdicts WHERE domain = ?",
        (domain,),
    )
    row = await cur.fetchone()
    if not row:
        return None
    return {
        "domain": row[0],
        "is_scam": bool(row[1]),
        "summary": row[2] or "",
        "first_seen": row[3],
        "last_updated": row[4],
    }


async def upsert_site_verdict(
    db: aiosqlite.Connection,
    domain: str,
    is_scam: bool,
    summary: str,
) -> None:
    now = datetime.now(timezone.utc).isoformat()
    cur = await db.execute(
        "SELECT domain FROM shield_site_verdicts WHERE domain = ?",
        (domain,),
    )
    row = await cur.fetchone()
    flag = 1 if is_scam else 0
    if row:
        await db.execute(
            "UPDATE shield_site_verdicts SET is_scam = ?, summary = ?, last_updated = ? "
            "WHERE domain = ?",
            (flag, summary or "", now, domain),
        )
    else:
        await db.execute(
            "INSERT INTO shield_site_verdicts (domain, is_scam, summary, first_seen, last_updated) "
            "VALUES (?, ?, ?, ?, ?)",
            (domain, flag, summary or "", now, now),
        )


async def load_scam_keywords(
    db: aiosqlite.Connection, limit: int = 10_000
) -> list[str]:
    cur = await db.execute(
        "SELECT keyword FROM shield_scam_keywords ORDER BY added_at DESC LIMIT ?",
        (limit,),
    )
    rows = await cur.fetchall()
    return [r[0] for r in rows]


async def add_scam_keywords(
    db: aiosqlite.Connection,
    keywords: list[str],
    source_domain: str,
) -> None:
    now = datetime.now(timezone.utc).isoformat()
    for raw in keywords:
        if not raw or not isinstance(raw, str):
            continue
        kw = " ".join(raw.strip().split())
        if len(kw) < 2:
            continue
        kw = kw[:500]
        await db.execute(
            "INSERT OR IGNORE INTO shield_scam_keywords (keyword, source_domain, added_at) "
            "VALUES (?, ?, ?)",
            (kw, source_domain, now),
        )
