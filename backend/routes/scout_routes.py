import json
import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException
from db.models import ScoutScanRequest
from db.database import get_db
from agents.scout import run_scout

logger = logging.getLogger("scout.api")

router = APIRouter()

_firecrawl_pool = None
_grok_pool = None
_ws_manager = None
_policy_db = None
_settings = None


def init_scout_routes(firecrawl_pool, grok_pool, ws_manager, policy_db, settings):
    """Called from main.py at startup to inject shared dependencies."""
    global _firecrawl_pool, _grok_pool, _ws_manager, _policy_db, _settings
    _firecrawl_pool = firecrawl_pool
    _grok_pool = grok_pool
    _ws_manager = ws_manager
    _policy_db = policy_db
    _settings = settings


async def _run_scan(req: ScoutScanRequest):
    try:
        db = await get_db()
        await run_scout(
            product_name=req.product_name,
            current_price=req.current_price,
            current_retailer=req.retailer,
            firecrawl_pool=_firecrawl_pool,
            grok_pool=_grok_pool,
            model_fast=_settings.GROK_MODEL_FAST,
            db=db,
            ws_manager=_ws_manager,
        )
    except Exception:
        logger.exception("Scan failed | product: %s", req.product_name)


@router.post("/scan", status_code=202)
async def scout_scan(req: ScoutScanRequest, background_tasks: BackgroundTasks):
    if not _firecrawl_pool:
        raise HTTPException(status_code=503, detail="Scout service not initialized")

    logger.info(
        "Scan requested | product: %s | site: %s | price: $%.2f",
        req.product_name[:60], req.retailer, req.current_price,
    )
    background_tasks.add_task(_run_scan, req)
    return {"status": "accepted", "product_name": req.product_name}


@router.get("/history/{product_name}")
async def scout_history(product_name: str):
    """Fetch past scout scans for a product (used when WS reconnects)."""
    db = await get_db()
    cursor = await db.execute(
        "SELECT * FROM scout_scans WHERE product_name = ? ORDER BY timestamp DESC LIMIT 10",
        (product_name,),
    )
    rows = await cursor.fetchall()
    return [
        {
            "id": row[0],
            "product_name": row[1],
            "current_retailer": row[2],
            "current_price": row[3],
            "prices": json.loads(row[4]),
            "timestamp": row[5],
        }
        for row in rows
    ]
