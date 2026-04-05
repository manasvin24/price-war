import json
import time

import httpx
import logging

logger = logging.getLogger("pricewar.vapi")

# Vapi call statuses that indicate the call is finished (stop polling).
# https://docs.vapi.ai/api-reference/calls/get — CallStatus enum
TERMINAL_STATUSES = frozenset({
    "ended", "not-found", "deletion-failed",
    "error",  # synthetic status from get_execution on HTTP / network failure
})

# endedReason patterns that indicate a telephony/SIP configuration problem
# rather than a normal call end or transient failure.
_SIP_FAULT_PATTERNS = (
    "outbound-sip-403",
    "outbound-sip-407",
    "outbound-sip-408",
    "outbound-sip-480",
    "outbound-sip-503",
    "sip-outbound-call-failed",
    "fraud-check-failed",
    "subscription-insufficient-credits",
    "subscription-frozen",
    "vapi-number-international",
    "vapi-number-outbound-daily-limit",
)


def classify_ended_reason(ended_reason: str) -> str:
    """Return a short actionable label for a Vapi endedReason.

    Returns one of: 'sip_fault', 'billing', 'normal', 'unknown'.
    """
    if not ended_reason:
        return "unknown"
    r = ended_reason.lower()
    if any(p in r for p in ("outbound-sip-403", "outbound-sip-407", "sip-outbound-call-failed")):
        return "sip_fault"
    if any(p in r for p in ("insufficient-credits", "subscription-frozen", "fraud-check")):
        return "billing"
    if any(p in r for p in ("did-not-answer", "customer-busy", "voicemail", "silence-timed-out",
                             "assistant-ended-call", "customer-ended-call", "exceeded-max-duration")):
        return "normal"
    return "unknown"

_PLACEHOLDER_PREFIXES = ("your-", "replace", "changeme", "xxx")


def _sanitize_variable_values(user_data: dict | None) -> dict[str, str]:
    """Vapi ``variableValues`` must be JSON-serializable strings for Liquid ``{{var}}``."""
    if not user_data:
        return {}
    out: dict[str, str] = {}
    for key, val in user_data.items():
        if val is None:
            out[str(key)] = ""
        elif isinstance(val, (dict, list)):
            out[str(key)] = json.dumps(val, ensure_ascii=False)
        else:
            out[str(key)] = str(val)
    return out


def extract_call_transcript(data: dict) -> str:
    """Read transcript from top-level, artifact, or messages (Vapi GET /call/{id})."""
    t = (data.get("transcript") or "").strip()
    if t:
        return t
    art = data.get("artifact")
    if isinstance(art, dict):
        t = (art.get("transcript") or "").strip()
        if t:
            return t
    messages = data.get("messages")
    if not isinstance(messages, list):
        return ""
    lines: list[str] = []
    for m in messages:
        if not isinstance(m, dict):
            continue
        role = (m.get("role") or m.get("speaker") or "").strip()
        content = m.get("message")
        if content is None:
            content = m.get("content")
        if isinstance(content, list):
            parts = []
            for c in content:
                if isinstance(c, dict):
                    parts.append(str(c.get("text") or c.get("content") or ""))
                else:
                    parts.append(str(c))
            content = " ".join(p for p in parts if p)
        else:
            content = str(content or "")
        content = content.strip()
        if content:
            lines.append(f"{role}: {content}" if role else content)
    return "\n".join(lines)


class VapiClient:
    """Wrapper for the Vapi voice call API.

    Vapi handles STT + LLM + TTS + telephony for outbound phone calls.
    Used by Rex for voice-based intelligence gathering and negotiation.

    API reference: https://docs.vapi.ai/api-reference/calls/create
    """

    def __init__(self, api_key: str, assistant_id: str, phone_number_id: str):
        self.api_key = (api_key or "").strip()
        self.assistant_id = (assistant_id or "").strip()
        self.phone_number_id = (phone_number_id or "").strip()
        self.base_url = "https://api.vapi.ai"

    @property
    def is_configured(self) -> bool:
        """True when all three credentials are set and not placeholder text."""
        if not (self.api_key and self.assistant_id and self.phone_number_id):
            return False
        low = self.api_key.lower()
        if any(low.startswith(p) for p in _PLACEHOLDER_PREFIXES):
            return False
        if self.api_key in ("", "sk-test", "test"):
            return False
        return True

    def _headers(self) -> dict:
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    async def initiate_call(self, phone: str, user_data: dict) -> str | None:
        """Start an outbound voice call via POST /call.

        ``user_data`` is injected as ``assistantOverrides.variableValues``
        so the Vapi assistant prompt can reference them as ``{{key}}``.

        Returns the call ``id`` or None on failure.
        """
        if not self.is_configured:
            logger.error("op=initiate_call err=Vapi credentials not configured")
            return None
        t0 = time.perf_counter()
        try:
            payload: dict = {
                "assistantId": self.assistant_id,
                "phoneNumberId": self.phone_number_id,
                "customer": {"number": phone},
                "assistantOverrides": {
                    "variableValues": _sanitize_variable_values(user_data),
                },
            }

            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.post(
                    f"{self.base_url}/call",
                    headers=self._headers(),
                    json=payload,
                )
                ms = (time.perf_counter() - t0) * 1000
                if response.status_code not in (200, 201):
                    body = response.text[:500]
                    logger.error(
                        "op=initiate_call duration_ms=%.1f status=%d body=%s",
                        ms, response.status_code, body,
                    )
                    return None
                data = response.json()
                call_id = data.get("id")
                if not call_id:
                    logger.error(
                        "op=initiate_call duration_ms=%.1f missing id in response body=%s",
                        ms, response.text[:500],
                    )
                    return None
                tail = phone[-4:] if len(phone) >= 4 else "****"
                logger.info(
                    "op=initiate_call duration_ms=%.1f phone_tail=%s call_id=%s status=%s",
                    ms, tail, call_id, data.get("status", "?"),
                )
                return call_id
        except Exception as exc:
            ms = (time.perf_counter() - t0) * 1000
            logger.error("op=initiate_call duration_ms=%.1f err=%s", ms, exc)
            return None

    async def get_execution(self, call_id: str) -> dict:
        """Poll call status via GET /call/{id}.

        Returns the full call object including status, transcript, endedReason.
        """
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                response = await client.get(
                    f"{self.base_url}/call/{call_id}",
                    headers=self._headers(),
                )
                ms = (time.perf_counter() - t0) * 1000
                if response.status_code == 429:
                    retry_after = int(response.headers.get("Retry-After", 15))
                    logger.warning(
                        "op=get_execution duration_ms=%.1f status=429 rate_limited — will retry after %ds",
                        ms, retry_after,
                    )
                    return {"status": "rate_limited", "retry_after": retry_after}
                if response.status_code != 200:
                    body = response.text[:500]
                    logger.error(
                        "op=get_execution duration_ms=%.1f status=%d body=%s",
                        ms, response.status_code, body,
                    )
                    return {"status": "error", "error": f"HTTP {response.status_code}"}
                data = response.json()
                ended_reason = data.get("endedReason", "-")
                status = data.get("status", "?")
                logger.info(
                    "op=get_execution duration_ms=%.1f call_id=%s status=%s ended=%s",
                    ms,
                    call_id[:12] + "..." if len(call_id) > 12 else call_id,
                    status,
                    ended_reason,
                )
                if status == "ended" and classify_ended_reason(ended_reason) == "sip_fault":
                    logger.error(
                        "VAPI SIP FAULT — call rejected by telephony provider (%s). "
                        "Fix: open https://dashboard.vapi.ai/phone-numbers, confirm your number "
                        "supports outbound calls, and ensure outbound geo-permissions are enabled. "
                        "If using a SIP/BYOC number, verify the SIP trunk credentials and IP whitelist.",
                        ended_reason,
                    )
                elif status == "ended" and classify_ended_reason(ended_reason) == "billing":
                    logger.error(
                        "VAPI BILLING ISSUE — call blocked due to account/credits (%s). "
                        "Fix: check https://dashboard.vapi.ai/ for payment or credit issues.",
                        ended_reason,
                    )
                return data
        except Exception as exc:
            ms = (time.perf_counter() - t0) * 1000
            logger.error("op=get_execution duration_ms=%.1f err=%s", ms, exc)
            return {"status": "error", "error": str(exc)}

    async def get_call_status(self, call_id: str) -> dict:
        """Convenience alias — delegates to get_execution."""
        return await self.get_execution(call_id)

    async def get_transcript(self, call_id: str) -> str:
        """Fetch full transcript from GET /call/{id}.

        The ``transcript`` field is embedded in the call response.
        """
        data = await self.get_execution(call_id)
        transcript = extract_call_transcript(data)
        logger.info(
            "op=get_transcript call_id=%s chars=%d",
            call_id[:12] + "..." if len(call_id) > 12 else call_id,
            len(transcript),
        )
        return transcript
