import json
import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException
from db.models import RexHistoryRequest, RexNegotiateRequest, RexClaimRequest, BatchCallRequest, IntelGatherRequest
from db.database import get_db
from agents.rex import run_history_scan, run_negotiation, run_batch_calls, run_intel_gather, claim_costco_price_adjustment

logger = logging.getLogger("rex.routes")

router = APIRouter()

_firecrawl_pool = None
_grok_pool = None
_ws_manager = None
_policy_db = None
_session_mgr = None
_vapi = None
_retailer_phones = None
_settings = None
_test_phone_override = ""


def init_rex_routes(
    firecrawl_pool, grok_pool, ws_manager, policy_db,
    session_mgr, vapi, retailer_phones, settings,
):
    """Called from main.py at startup to inject shared dependencies."""
    global _firecrawl_pool, _grok_pool, _ws_manager, _policy_db
    global _session_mgr, _vapi, _retailer_phones, _settings, _test_phone_override
    _firecrawl_pool = firecrawl_pool
    _grok_pool = grok_pool
    _ws_manager = ws_manager
    _policy_db = policy_db
    _session_mgr = session_mgr
    _vapi = vapi
    _retailer_phones = retailer_phones
    _settings = settings
    _test_phone_override = (settings.TEST_PHONE_OVERRIDE or "").strip()
    if _test_phone_override:
        logger.warning("TEST_PHONE_OVERRIDE is set — all calls will dial %s", _test_phone_override)


# ── Phase 1: Order History Scan ──────────────────────────────────

async def _run_history(req: RexHistoryRequest):
    try:
        db = await get_db()
        await run_history_scan(
            retailer=req.retailer,
            order_urls=req.order_urls,
            session_cookie=req.session_cookie,
            firecrawl_pool=_firecrawl_pool,
            grok_pool=_grok_pool,
            model_reasoning=_settings.GROK_MODEL_REASONING,
            model_fast=_settings.GROK_MODEL_FAST,
            policy_db=_policy_db,
            session_mgr=_session_mgr,
            db=db,
            ws_manager=_ws_manager,
        )
    except Exception:
        logger.exception("Rex history scan failed for %s", req.retailer)


@router.post("/history", status_code=202)
async def rex_history(req: RexHistoryRequest, background_tasks: BackgroundTasks):
    if not _firecrawl_pool:
        raise HTTPException(status_code=503, detail="Rex service not initialized")

    if _session_mgr and _session_mgr.available == 0:
        await _ws_manager.broadcast({"type": "rex_queued", "reason": "All browser sessions occupied"})
        # Still enqueue — semaphore will block until a session frees up

    background_tasks.add_task(_run_history, req)
    return {"status": "accepted", "retailer": req.retailer}


# ── Phase 2: Negotiate Single Product ────────────────────────────

async def _run_negotiate(req: RexNegotiateRequest):
    try:
        db = await get_db()
        await run_negotiation(
            product_id=req.product_id,
            retailer=req.retailer,
            price_paid=req.price_paid,
            current_price=req.current_price,
            price_gap=req.price_gap,
            order_url=req.order_url,
            firecrawl_pool=_firecrawl_pool,
            grok_pool=_grok_pool,
            model_reasoning=_settings.GROK_MODEL_REASONING,
            model_fast=_settings.GROK_MODEL_FAST,
            policy_db=_policy_db,
            session_mgr=_session_mgr,
            bolna=_vapi,
            retailer_phones=_retailer_phones,
            db=db,
            ws_manager=_ws_manager,
            max_attempts=_settings.REX_MAX_NEGOTIATION_ATTEMPTS,
        )
    except Exception:
        logger.exception("Rex negotiation failed for product %d", req.product_id)


@router.post("/negotiate", status_code=202)
async def rex_negotiate(req: RexNegotiateRequest, background_tasks: BackgroundTasks):
    if not _firecrawl_pool:
        raise HTTPException(status_code=503, detail="Rex service not initialized")

    if _session_mgr and _session_mgr.available == 0:
        await _ws_manager.broadcast({
            "type": "rex_queued",
            "product_id": req.product_id,
            "reason": "Waiting for browser session...",
        })

    background_tasks.add_task(_run_negotiate, req)
    return {"status": "accepted", "product_id": req.product_id}


# ── Phase 2b: Costco Price Adjustment Claim ──────────────────────

async def _run_claim(req: RexClaimRequest):
    try:
        db = await get_db()
        await claim_costco_price_adjustment(
            product_id=req.product_id,
            product_name=req.product_name,
            price_paid=req.price_paid,
            current_price=req.current_price,
            savings=req.savings,
            order_date=req.order_date,
            order_url=req.order_url,
            source=req.source,
            session_mgr=_session_mgr,
            grok=_grok_pool,
            model=_settings.GROK_MODEL_FAST,
            ws_manager=_ws_manager,
            db=db,
            firecrawl_pool=_firecrawl_pool,
        )
    except Exception:
        logger.exception("Rex Costco claim failed for product %d", req.product_id)


@router.post("/claim", status_code=202)
async def rex_claim(req: RexClaimRequest, background_tasks: BackgroundTasks):
    if not _session_mgr:
        raise HTTPException(status_code=503, detail="Browser session manager not initialized")

    if _session_mgr.available == 0:
        await _ws_manager.broadcast({
            "type": "rex_queued",
            "product_id": req.product_id,
            "reason": "Waiting for browser session...",
        })

    background_tasks.add_task(_run_claim, req)
    return {"status": "accepted", "product_id": req.product_id}


# ── Batch Voice Intelligence Gathering ───────────────────────────

async def _run_batch(batch_id: int, req: BatchCallRequest):
    try:
        db = await get_db()
        await run_batch_calls(
            batch_id=batch_id,
            item=req.item,
            questions=req.questions,
            targets=[t.model_dump() for t in req.targets],
            user_name=req.user_name,
            user_phone=req.user_phone,
            bolna=_vapi,
            grok=_grok_pool,
            model=_settings.GROK_MODEL_REASONING,
            db=db,
            ws_manager=_ws_manager,
            test_phone_override=_test_phone_override,
        )
    except Exception:
        logger.exception("Batch call %d failed", batch_id)


@router.post("/batch-calls", status_code=202)
async def start_batch_calls(req: BatchCallRequest, background_tasks: BackgroundTasks):
    if not _vapi or not _vapi.is_configured:
        raise HTTPException(status_code=503, detail="Vapi voice service not configured")
    db = await get_db()
    cursor = await db.execute(
        "INSERT INTO batch_calls (item, questions, targets, status, results) VALUES (?, ?, ?, 'RUNNING', '{}')",
        (req.item, json.dumps(req.questions), json.dumps([t.model_dump() for t in req.targets])),
    )
    await db.commit()
    batch_id = cursor.lastrowid
    background_tasks.add_task(_run_batch, batch_id, req)
    return {"status": "accepted", "batch_id": batch_id}


@router.get("/batch-calls/{batch_id}")
async def get_batch_call(batch_id: int):
    db = await get_db()
    cursor = await db.execute(
        "SELECT id, item, questions, targets, status, results, timestamp FROM batch_calls WHERE id = ?",
        (batch_id,),
    )
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Batch not found")
    results_raw = json.loads(row[5] or "{}")
    return {
        "batch_id": row[0],
        "item": row[1],
        "questions": json.loads(row[2]),
        "status": row[4],
        "results": list(results_raw.values()),
        "timestamp": row[6],
    }


# ── Intel Gathering (Google Maps → Browser-Use → Grok → Vapi) ────

async def _run_intel(session_id: int, req: IntelGatherRequest):
    try:
        db = await get_db()
        await run_intel_gather(
            session_id=session_id,
            query=req.query,
            maps_links=req.maps_links,
            user_name=req.user_name,
            user_phone=req.user_phone,
            session_mgr=_session_mgr,
            grok=_grok_pool,
            model_fast=_settings.GROK_MODEL_FAST,
            model_reasoning=_settings.GROK_MODEL_REASONING,
            bolna=_vapi,
            db=db,
            ws_manager=_ws_manager,
            test_phone_override=_test_phone_override,
        )
    except Exception:
        logger.exception("Intel gather session %d failed", session_id)


@router.post("/intel-gather", status_code=202)
async def start_intel_gather(req: IntelGatherRequest, background_tasks: BackgroundTasks):
    if not _session_mgr:
        raise HTTPException(status_code=503, detail="Browser session manager not initialized")
    if not _vapi or not _vapi.is_configured:
        raise HTTPException(status_code=503, detail="Vapi voice service not configured")
    db = await get_db()
    cursor = await db.execute(
        "INSERT INTO intel_gather_sessions (query, maps_links, status) VALUES (?, ?, 'RUNNING')",
        (req.query, json.dumps(req.maps_links)),
    )
    await db.commit()
    session_id = cursor.lastrowid
    background_tasks.add_task(_run_intel, session_id, req)
    return {"status": "accepted", "session_id": session_id}


# ── Fetch Rex history for reconnecting clients ───────────────────

@router.get("/products")
async def rex_products():
    """Return all rex_history rows for the War Room."""
    db = await get_db()
    cursor = await db.execute(
        "SELECT id, product_name, retailer, price_paid, current_price, "
        "savings, status, days_remaining, reason, order_url, timestamp, "
        "COALESCE(source, '') as source, COALESCE(claim_method, '') as claim_method "
        "FROM rex_history ORDER BY timestamp DESC LIMIT 50"
    )
    rows = await cursor.fetchall()
    return [
        {
            "product_id": row[0],
            "product_name": row[1],
            "retailer": row[2],
            "price_paid": row[3],
            "current_price": row[4],
            "savings": row[5],
            "status": row[6],
            "days_remaining": row[7],
            "reason": row[8],
            "order_url": row[9],
            "timestamp": row[10],
            "source": row[11],
            "claim_method": row[12],
        }
        for row in rows
    ]
