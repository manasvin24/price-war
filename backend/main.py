import json
import logging
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from services.logging_config import configure_logging

configure_logging()

from config import Settings
from ws.manager import WebSocketManager
from db.database import init_db
from services.firecrawl_pool import FirecrawlPool
from services.grok_pool import GrokPool
from routes.scout_routes import router as scout_router, init_scout_routes
from routes.shield_routes import router as shield_router, init_shield_routes
from routes.rex_routes import router as rex_router, init_rex_routes
from routes.payment_routes import router as payment_router, init_payment_routes
from services.dark_patterns_rag import load_kb
from services.browser_session_manager import BrowserSessionManager
from services.vapi_client import VapiClient

logger = logging.getLogger("app")

ws_manager = WebSocketManager()


def _load_policy_db() -> dict:
    """Load policies.json (canonical) and merge with retailer_policy_db.json (legacy).

    policies.json entries (keyed by short name like 'best_buy') win over legacy entries.
    The merged dict is keyed by both short name ('bestbuy', 'best_buy') and domain
    ('bestbuy.com') for universal lookup throughout the codebase.
    """
    data_dir = Path(__file__).parent / "data"

    # --- Legacy fallback ---
    legacy_path = data_dir / "retailer_policy_db.json"
    legacy: dict = {}
    if legacy_path.exists():
        with open(legacy_path) as f:
            legacy = json.load(f)

    # --- Canonical policies.json ---
    policies_path = data_dir / "policies.json"
    canonical: dict = {}
    if policies_path.exists():
        with open(policies_path) as f:
            raw = json.load(f)
        canonical = raw.get("price_match_database", raw)

    # Merge: start from legacy, overlay canonical entries
    merged: dict = dict(legacy)

    for key, entry in canonical.items():
        # Normalise key: 'best_buy' → 'bestbuy', 'dicks_sporting_goods' → 'dicks_sporting_goods'
        slug = key.replace("_", "")          # e.g. bestbuy, homedepot, lowes
        name_slug = key                       # original key, e.g. best_buy

        # Normalise the entry to include legacy fields from the new structure
        normalised = {
            "price_match": entry.get("price_match", False),
            "window_days": entry.get("post_purchase_window_days", 0),
            "post_purchase_window_days": entry.get("post_purchase_window_days", 0),
            "return_window_days": entry.get("post_purchase_window_days", 0),
            "method": entry.get("method", "chat"),
            "chat_url": entry.get("chat_url", ""),
            "name": entry.get("name", key.title()),
            "statement": entry.get("statement", ""),
            "negotiation_tactic": entry.get("negotiation_tactic", ""),
            "citation": entry.get("citation", ""),
            "status": entry.get("status", ""),
            "has_instore_orders": entry.get("has_instore_orders", False),
            "instore_order_tab_hint": entry.get("instore_order_tab_hint", ""),
            "instore_order_url": entry.get("instore_order_url", ""),
        }

        # Register under multiple keys for universal lookup
        for alias in (slug, name_slug, f"{slug}.com"):
            merged[alias] = normalised

    return merged


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Fresh Settings() on each startup so .env changes are picked up without relying
    # on the module-level cached get_settings() (stale after editing .env only).
    cfg = Settings()

    await init_db(cfg.DATABASE_PATH)

    firecrawl_pool = FirecrawlPool(api_keys=cfg.FIRECRAWL_API_KEYS.split(","))
    grok_pool = GrokPool(
        api_keys=cfg.GROK_API_KEYS.split(","),
        base_url=cfg.GROK_BASE_URL,
    )
    policy_db = _load_policy_db()
    dark_patterns_kb = load_kb(
        cfg.DARK_PATTERNS_KB_PATH
        or str(Path(__file__).parent / "data" / "dark_patterns_kb.json")
    )

    session_mgr = BrowserSessionManager(max_sessions=cfg.BROWSER_USE_MAX_SESSIONS)
    vapi = VapiClient(
        api_key=cfg.VAPI_API_KEY,
        assistant_id=cfg.VAPI_ASSISTANT_ID,
        phone_number_id=cfg.VAPI_PHONE_NUMBER_ID,
    )
    retailer_phones = json.loads(cfg.RETAILER_PHONES)

    init_scout_routes(firecrawl_pool, grok_pool, ws_manager, policy_db, cfg)
    init_shield_routes(firecrawl_pool, grok_pool, ws_manager, dark_patterns_kb, cfg)
    init_rex_routes(
        firecrawl_pool, grok_pool, ws_manager, policy_db,
        session_mgr, vapi, retailer_phones, cfg,
    )
    init_payment_routes(grok_pool, ws_manager, session_mgr, cfg, firecrawl_pool)

    logger.info("=" * 60)
    logger.info("PriceWar backend ready")
    logger.info("  Agents : Scout | Shield | Rex")
    logger.info("  Grok   : %d keys", len(cfg.GROK_API_KEYS.split(",")))
    logger.info("  Firecrawl: %d keys", len(cfg.FIRECRAWL_API_KEYS.split(",")))
    logger.info("  Policies: %d retailer entries loaded", len(policy_db))
    logger.info("  DB     : %s", cfg.DATABASE_PATH)
    logger.info(
        "  Vapi   : %s",
        "configured (voice calls enabled)" if vapi.is_configured else "NOT configured — set VAPI_API_KEY, VAPI_ASSISTANT_ID, VAPI_PHONE_NUMBER_ID in .env",
    )
    logger.info("=" * 60)
    yield


app = FastAPI(title="PriceWar Backend", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(scout_router, prefix="/scout", tags=["scout"])
app.include_router(shield_router, prefix="/shield", tags=["shield"])
app.include_router(rex_router, prefix="/rex", tags=["rex"])
app.include_router(payment_router, prefix="/rex", tags=["checkout"])


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


@app.get("/health")
async def health():
    return {"status": "ok", "agents": ["scout", "shield", "rex"]}
