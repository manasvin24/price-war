import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException
from db.models import ShieldScanRequest
from db.database import get_db
from agents.shield import run_shield

logger = logging.getLogger("shield.routes")

router = APIRouter()

_firecrawl_pool = None
_grok_pool = None
_ws_manager = None
_kb = None
_settings = None


def init_shield_routes(firecrawl_pool, grok_pool, ws_manager, kb, settings):
    """Called from main.py at startup to inject shared dependencies."""
    global _firecrawl_pool, _grok_pool, _ws_manager, _kb, _settings
    _firecrawl_pool = firecrawl_pool
    _grok_pool = grok_pool
    _ws_manager = ws_manager
    _kb = kb
    _settings = settings


async def _run_scan(req: ShieldScanRequest):
    try:
        db = await get_db()
        await run_shield(
            checkout_url=req.checkout_url,
            firecrawl_pool=_firecrawl_pool,
            grok_pool=_grok_pool,
            kb=_kb,
            db=db,
            ws_manager=_ws_manager,
            settings=_settings,
        )
    except Exception:
        logger.exception("Shield scan failed for %s", req.checkout_url)


@router.post("/scan", status_code=202)
async def shield_scan(req: ShieldScanRequest, background_tasks: BackgroundTasks):
    if not _firecrawl_pool:
        raise HTTPException(status_code=503, detail="Shield service not initialized")

    background_tasks.add_task(_run_scan, req)
    return {"status": "accepted", "checkout_url": req.checkout_url}
