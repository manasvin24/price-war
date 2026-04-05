"""Payment profile + autonomous checkout routes."""
import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import HTMLResponse
from db.database import get_db
from db.models import PaymentProfile, RexCheckoutRequest
from agents.rex import run_voice_checkout, run_verify_purchase, fire_confirm_event

logger = logging.getLogger("payment.routes")
router = APIRouter()

_grok_pool = None
_ws_manager = None
_session_mgr = None
_settings = None
_firecrawl_pool = None


def init_payment_routes(grok_pool, ws_manager, session_mgr, settings, firecrawl_pool=None):
    global _grok_pool, _ws_manager, _session_mgr, _settings, _firecrawl_pool
    _grok_pool = grok_pool
    _ws_manager = ws_manager
    _session_mgr = session_mgr
    _settings = settings
    _firecrawl_pool = firecrawl_pool


# ── Payment Profile ───────────────────────────────────────────────

@router.post("/payment-profile", status_code=200)
async def save_payment_profile(profile: PaymentProfile):
    db = await get_db()
    # Only one profile at a time — upsert by deleting old first
    await db.execute("DELETE FROM payment_profiles")
    await db.execute(
        "INSERT INTO payment_profiles "
        "(cardholder_name, email, phone, address, city, state, zip_code, "
        " card_number, card_last4, card_expiry) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            profile.cardholder_name, profile.email, profile.phone,
            profile.address, profile.city, profile.state, profile.zip_code,
            profile.card_number, profile.card_number[-4:], profile.card_expiry,
        ),
    )
    await db.commit()
    return {"status": "saved", "card_last4": profile.card_number[-4:]}


@router.get("/payment-profile")
async def get_payment_profile():
    db = await get_db()
    cursor = await db.execute(
        "SELECT cardholder_name, email, phone, address, city, state, "
        "zip_code, card_last4, card_expiry FROM payment_profiles LIMIT 1"
    )
    row = await cursor.fetchone()
    if not row:
        return {"exists": False}
    return {
        "exists": True,
        "cardholder_name": row[0],
        "email": row[1],
        "phone": row[2],
        "address": row[3],
        "city": row[4],
        "state": row[5],
        "zip_code": row[6],
        "card_last4": row[7],
        "card_expiry": row[8],
    }


# ── Autonomous Checkout ───────────────────────────────────────────

async def _run_checkout(order_id: int, req: RexCheckoutRequest, profile: dict):
    try:
        db = await get_db()
        await run_voice_checkout(
            order_id=order_id,
            intent=req.intent,
            payment_profile=profile,
            grok=_grok_pool,
            firecrawl=_firecrawl_pool,
            model_fast=_settings.GROK_MODEL_FAST,
            model_reasoning=_settings.GROK_MODEL_REASONING,
            session_mgr=_session_mgr,
            db=db,
            ws_manager=_ws_manager,
            settings=_settings,
        )
    except Exception as exc:
        logger.exception("Checkout failed for order %d", order_id)
        try:
            await _ws_manager.broadcast({
                "type": "rex_checkout_update",
                "order_id": order_id,
                "status": "FAILED",
                "message": f"✗ Checkout crashed: {exc}",
            })
            db = await get_db()
            await db.execute("UPDATE checkout_orders SET status = 'FAILED' WHERE id = ?", (order_id,))
            await db.commit()
        except Exception:
            pass


async def _run_verify(order_id: int):
    try:
        db = await get_db()
        await run_verify_purchase(
            order_id=order_id,
            grok=_grok_pool,
            model_fast=_settings.GROK_MODEL_FAST,
            session_mgr=_session_mgr,
            db=db,
            ws_manager=_ws_manager,
        )
    except Exception:
        logger.exception("Verify failed for order %d", order_id)


@router.post("/checkout", status_code=202)
async def start_checkout(req: RexCheckoutRequest, background_tasks: BackgroundTasks):
    if not _grok_pool:
        raise HTTPException(status_code=503, detail="Rex service not initialized")

    db = await get_db()

    # Load payment profile
    cursor = await db.execute("SELECT * FROM payment_profiles LIMIT 1")
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(status_code=400, detail="No payment profile saved. Set one up first.")

    profile = {
        "cardholder_name": row[1], "email": row[2], "phone": row[3],
        "address": row[4], "city": row[5], "state": row[6],
        "zip_code": row[7], "card_number": row[8], "card_expiry": row[10],
    }

    # Create order record
    cursor = await db.execute(
        "INSERT INTO checkout_orders (intent, status) VALUES (?, 'SEARCHING')",
        (req.intent,),
    )
    await db.commit()
    order_id = cursor.lastrowid

    background_tasks.add_task(_run_checkout, order_id, req, profile)
    return {"status": "accepted", "order_id": order_id}


@router.post("/checkout/{order_id}/verify", status_code=202)
async def verify_checkout(order_id: int, background_tasks: BackgroundTasks):
    db = await get_db()
    cursor = await db.execute("SELECT status FROM checkout_orders WHERE id = ?", (order_id,))
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Order not found")

    background_tasks.add_task(_run_verify, order_id)
    return {"status": "accepted", "order_id": order_id}


@router.get("/checkout/{order_id}")
async def get_checkout_order(order_id: int):
    db = await get_db()
    cursor = await db.execute(
        "SELECT id, intent, product_name, retailer, original_price, negotiated_price, "
        "savings, status, order_confirmation_text, created_at FROM checkout_orders WHERE id = ?",
        (order_id,),
    )
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Order not found")
    return {
        "order_id": row[0], "intent": row[1], "product_name": row[2],
        "retailer": row[3], "original_price": row[4], "negotiated_price": row[5],
        "savings": row[6], "status": row[7], "confirmation_text": row[8],
        "created_at": row[9],
    }


@router.get("/checkout")
async def list_checkout_orders():
    db = await get_db()
    cursor = await db.execute(
        "SELECT id, intent, product_name, retailer, negotiated_price, savings, status, created_at "
        "FROM checkout_orders ORDER BY created_at DESC LIMIT 20"
    )
    rows = await cursor.fetchall()
    return [
        {
            "order_id": r[0], "intent": r[1], "product_name": r[2],
            "retailer": r[3], "price": r[4], "savings": r[5],
            "status": r[6], "created_at": r[7],
        }
        for r in rows
    ]


# ── Checkout Confirmation (email link) ────────────────────────────

@router.get("/checkout/{order_id}/confirm", response_class=HTMLResponse)
async def confirm_checkout(order_id: int, token: str = ""):
    """User clicks the link in their confirmation email — validates token and fires checkout."""
    db = await get_db()
    cursor = await db.execute(
        "SELECT status, confirm_token, product_name, retailer, negotiated_price FROM checkout_orders WHERE id = ?",
        (order_id,),
    )
    row = await cursor.fetchone()

    def _html(title: str, body: str, color: str = "#00d4ff") -> str:
        return f"""<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
       background:#010812;color:#e8eaf6;display:flex;align-items:center;
       justify-content:center;min-height:100vh;margin:0}}
  .card{{background:rgba(4,14,35,0.95);border:1px solid {color}44;border-radius:16px;
         padding:40px 48px;max-width:480px;text-align:center}}
  h1{{color:{color};font-size:26px;margin:0 0 12px}}
  p{{color:#8899aa;line-height:1.6;margin:0 0 8px}}
  .badge{{display:inline-block;background:{color}18;border:1px solid {color}44;
          border-radius:8px;padding:6px 16px;font-size:13px;color:{color};margin-top:20px}}
</style></head><body><div class="card">
  <h1>{title}</h1>{body}
  <div class="badge">PriceWar · Autonomous Shopping Intelligence</div>
</div></body></html>"""

    if not row:
        return _html("Order Not Found", "<p>This order does not exist.</p>", "#ff453a")

    status, db_token, product_name, retailer, price = row

    if not token or token != db_token:
        return _html("Invalid Link", "<p>This confirmation link is invalid or has already been used.</p>", "#ff453a")

    if status not in ("AWAITING_CONFIRMATION",):
        if status in ("FILLING", "CONFIRMED", "VERIFIED"):
            return _html(
                "Already Confirmed",
                f"<p>Your order for <strong>{product_name or 'this item'}</strong> is already being processed.</p>",
                "#00ff88",
            )
        if status == "FAILED":
            return _html("Order Expired", "<p>This order has expired or was cancelled.</p>", "#ff453a")
        return _html("Order Status", f"<p>Current status: {status}</p>")

    # Mark as confirmed in DB
    now = datetime.now(timezone.utc).isoformat()
    await db.execute(
        "UPDATE checkout_orders SET confirmed_at = ?, confirm_token = NULL WHERE id = ?",
        (now, order_id),
    )
    await db.commit()

    # Broadcast to UI — log entry + toast notification
    try:
        await _ws_manager.broadcast({
            "type": "rex_checkout_update",
            "order_id": order_id,
            "status": "FILLING",
            "message": f"✓ Order confirmed by you — Rex is now placing the order at {retailer or 'retailer'}...",
            "timestamp": now,
        })
        await _ws_manager.broadcast({
            "type": "rex_order_confirmed",
            "order_id": order_id,
            "product_name": product_name,
            "retailer": retailer,
            "price": price,
            "timestamp": now,
        })
    except Exception:
        pass

    # Fire the asyncio.Event — unblocks run_voice_checkout
    fire_confirm_event(order_id)

    price_str = f"${price:.2f}" if price else "best price"
    product_str = product_name or "your item"
    retailer_display = (retailer or "").replace(".com", "").title()

    # Return a clean page that auto-redirects back to the War Room
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Order Confirmed</title>
  <style>
    *{{box-sizing:border-box;margin:0;padding:0}}
    body{{font-family:Arial,sans-serif;background:#f3f3f3;display:flex;align-items:center;
         justify-content:center;min-height:100vh;}}
    .card{{background:#fff;border:1px solid #ddd;border-radius:4px;padding:40px 48px;
           max-width:480px;width:100%;text-align:center;}}
    .check{{font-size:48px;margin-bottom:16px;}}
    h1{{font-size:22px;color:#111;margin-bottom:8px;}}
    p{{font-size:14px;color:#555;line-height:1.6;margin-bottom:8px;}}
    .price{{font-size:26px;font-weight:bold;color:#B12704;margin:12px 0;}}
    .btn{{display:inline-block;margin-top:24px;background:#232f3e;color:#fff;
          text-decoration:none;padding:11px 28px;border-radius:4px;font-size:14px;}}
    .note{{font-size:12px;color:#999;margin-top:20px;}}
    .bar{{width:0;height:3px;background:#ff9900;border-radius:2px;margin-top:20px;
          animation:fill 3s linear forwards;}}
    @keyframes fill{{to{{width:100%}}}}
  </style>
  <script>setTimeout(()=>window.location.href='http://localhost:5173',3000)</script>
</head>
<body>
  <div class="card">
    <div class="check">✅</div>
    <h1>Order Confirmed</h1>
    <p>{product_str}</p>
    {f'<p style="color:#888;font-size:13px;">{retailer_display}</p>' if retailer_display else ''}
    <div class="price">{price_str}</div>
    <p>Rex is now placing your order. You can close this tab<br/>and watch the live progress in the War Room.</p>
    <a href="http://localhost:5173" class="btn">Open War Room →</a>
    <div class="bar"></div>
    <p class="note">Redirecting to War Room in 3 seconds…</p>
  </div>
</body>
</html>"""
