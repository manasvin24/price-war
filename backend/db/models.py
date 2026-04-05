from pydantic import BaseModel
from typing import Optional


class ScoutScanRequest(BaseModel):
    product_name: str
    current_price: float
    retailer: str


class RetailerPrice(BaseModel):
    retailer: str
    product_name: str
    price: float
    shipping: str
    in_stock: bool
    url: str


class ScoutCompleteEvent(BaseModel):
    type: str = "scout_complete"
    product_name: str
    current_retailer: str
    current_price: float
    prices: list[RetailerPrice]
    timestamp: str


# ── Shield Models ────────────────────────────────────────────────────

class ShieldScanRequest(BaseModel):
    checkout_url: str


class DarkPatternFinding(BaseModel):
    pattern_name: str
    severity: str               # "critical" | "high" | "medium" | "low"
    evidence: str
    explanation: str
    cost: float
    removable: bool
    action: str                 # "uncheck" | "flag" | "warn"


class ShieldResultsEvent(BaseModel):
    type: str = "shield_results"
    checkout_url: str
    patterns: list[DarkPatternFinding]
    total_saved: float
    timestamp: str


class ShieldCleanEvent(BaseModel):
    type: str = "shield_clean"
    checkout_url: str
    timestamp: str


# ── Rex Models ───────────────────────────────────────────────────

class RexHistoryRequest(BaseModel):
    retailer: str
    order_urls: list[str]
    session_cookie: str = ""   # no longer required — persistent browser profile used instead


class RexNegotiateRequest(BaseModel):
    product_id: int
    retailer: str
    price_paid: float
    current_price: float
    price_gap: float
    order_url: str


class RexClaimRequest(BaseModel):
    product_id: int
    product_name: str
    retailer: str
    price_paid: float
    current_price: float
    savings: float
    order_date: str = ""
    order_url: str = ""
    source: str = ""            # 'warehouse' | 'online'


class RexProduct(BaseModel):
    product_id: int
    product_name: str
    retailer: str
    price_paid: float
    current_price: float
    savings: float
    status: str                 # ELIGIBLE | NOT_ELIGIBLE | REX_ACTIVE | SUCCESS | FAILED | CLAIM_PENDING | CLAIM_SUBMITTED | CLAIM_FAILED
    days_remaining: Optional[int] = None
    reason: str
    source: Optional[str] = ""
    claim_method: Optional[str] = ""


class ScanCompleteEvent(BaseModel):
    type: str = "scan_complete"
    products: list[RexProduct]
    timestamp: str


class RexStartEvent(BaseModel):
    type: str = "rex_start"
    product_id: int


class RexProgressEvent(BaseModel):
    type: str = "rex_progress"
    product_id: int
    message: str


class RexDoneEvent(BaseModel):
    type: str = "rex_done"
    product_id: int
    success: bool
    savings: float
    message: str


# ── Batch Call Models ─────────────────────────────────────────────

class BatchCallTarget(BaseModel):
    name: str
    phone: str
    website: str = ""


class BatchCallRequest(BaseModel):
    item: str
    questions: list[str]
    targets: list[BatchCallTarget]
    user_name: str = "our customer"
    user_phone: str = ""

    def model_post_init(self, __context) -> None:
        if not self.questions:
            raise ValueError("questions must not be empty")
        if not self.targets:
            raise ValueError("targets must not be empty")


# ── Intel Gather Models ──────────────────────────────────────────

class IntelGatherRequest(BaseModel):
    query: str
    maps_links: list[str]
    user_name: str = "our customer"
    user_phone: str = ""

    def model_post_init(self, __context) -> None:
        if not self.maps_links:
            raise ValueError("maps_links must not be empty")


# ── Autonomous Checkout Models ────────────────────────────────────

class PaymentProfile(BaseModel):
    cardholder_name: str
    email: str
    phone: str
    address: str
    city: str
    state: str
    zip_code: str
    card_number: str = "4242424242424242"
    card_expiry: str = "12/26"


class RexCheckoutRequest(BaseModel):
    intent: str                          # "Buy me Sony WH-1000XM5 under $280"
    preferred_retailer: Optional[str] = None


class CheckoutUpdateEvent(BaseModel):
    type: str = "rex_checkout_update"
    order_id: int
    status: str   # SEARCHING | FOUND | NEGOTIATING | FILLING | CONFIRMED | VERIFIED | FAILED
    message: str
    product_name: Optional[str] = None
    retailer: Optional[str] = None
    price: Optional[float] = None
    savings: Optional[float] = None
    screenshot: Optional[str] = None   # base64 JPEG data URI
    timestamp: str

