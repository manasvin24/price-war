import aiosqlite
import os

_db: aiosqlite.Connection | None = None


async def init_db(path: str):
    global _db
    os.makedirs(os.path.dirname(path), exist_ok=True)
    _db = await aiosqlite.connect(path)
    _db.row_factory = aiosqlite.Row
    await _db.executescript("""
        CREATE TABLE IF NOT EXISTS scout_scans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_name TEXT NOT NULL,
            current_retailer TEXT NOT NULL,
            current_price REAL NOT NULL,
            prices_json TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS rex_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_name TEXT NOT NULL,
            retailer TEXT NOT NULL,
            price_paid REAL NOT NULL,
            current_price REAL NOT NULL,
            savings REAL NOT NULL,
            status TEXT NOT NULL,
            days_remaining INTEGER,
            reason TEXT,
            order_url TEXT,
            source TEXT DEFAULT '',
            claim_method TEXT DEFAULT '',
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS shield_scans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            checkout_url TEXT NOT NULL,
            pattern_count INTEGER NOT NULL,
            total_saved REAL NOT NULL,
            patterns_json TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS rex_outcomes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            retailer TEXT NOT NULL,
            success BOOLEAN NOT NULL,
            savings REAL NOT NULL,
            method TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS batch_calls (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            item        TEXT    NOT NULL,
            questions   TEXT    NOT NULL,
            targets     TEXT    NOT NULL,
            status      TEXT    NOT NULL DEFAULT 'RUNNING',
            results     TEXT    NOT NULL DEFAULT '{}',
            timestamp   DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_batch_calls_status ON batch_calls(status);
        CREATE TABLE IF NOT EXISTS payment_profiles (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            cardholder_name TEXT NOT NULL,
            email       TEXT NOT NULL,
            phone       TEXT NOT NULL,
            address     TEXT NOT NULL,
            city        TEXT NOT NULL,
            state       TEXT NOT NULL,
            zip_code    TEXT NOT NULL,
            card_number TEXT NOT NULL DEFAULT '4242424242424242',
            card_last4  TEXT NOT NULL DEFAULT '4242',
            card_expiry TEXT NOT NULL DEFAULT '12/26',
            created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS checkout_orders (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            intent          TEXT NOT NULL,
            product_name    TEXT,
            retailer        TEXT,
            original_price  REAL,
            negotiated_price REAL,
            savings         REAL DEFAULT 0,
            status          TEXT NOT NULL DEFAULT 'SEARCHING',
            confirmation_screenshot TEXT,
            verification_screenshot TEXT,
            order_confirmation_text TEXT,
            created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS shield_site_verdicts (
            domain TEXT PRIMARY KEY,
            is_scam INTEGER NOT NULL,
            summary TEXT NOT NULL DEFAULT '',
            first_seen TEXT NOT NULL,
            last_updated TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS shield_scam_keywords (
            keyword TEXT PRIMARY KEY,
            source_domain TEXT NOT NULL DEFAULT '',
            added_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS intel_gather_sessions (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            query       TEXT    NOT NULL,
            maps_links  TEXT    NOT NULL,
            status      TEXT    NOT NULL DEFAULT 'RUNNING',
            results     TEXT    NOT NULL DEFAULT '[]',
            timestamp   DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    """)
    await _db.commit()

    # Migrate: add new columns to rex_history if they don't exist
    try:
        cursor = await _db.execute("PRAGMA table_info(rex_history)")
        cols = {row[1] for row in await cursor.fetchall()}
        if "source" not in cols:
            await _db.execute("ALTER TABLE rex_history ADD COLUMN source TEXT DEFAULT ''")
        if "claim_method" not in cols:
            await _db.execute("ALTER TABLE rex_history ADD COLUMN claim_method TEXT DEFAULT ''")
        await _db.commit()
    except Exception:
        pass

    # Migrate: add confirm_token / confirmed_at to checkout_orders
    try:
        cursor = await _db.execute("PRAGMA table_info(checkout_orders)")
        cols = {row[1] for row in await cursor.fetchall()}
        if "confirm_token" not in cols:
            await _db.execute("ALTER TABLE checkout_orders ADD COLUMN confirm_token TEXT")
        if "confirmed_at" not in cols:
            await _db.execute("ALTER TABLE checkout_orders ADD COLUMN confirmed_at TEXT")
        await _db.commit()
    except Exception:
        pass


async def get_db() -> aiosqlite.Connection:
    if _db is None:
        raise RuntimeError("Database not initialized. Call init_db() first.")
    return _db
