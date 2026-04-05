_STATUS_WEIGHTS = {
    "Very Friendly":          1.0,
    "Reliable":               0.90,
    "High Success Rate":      0.85,
    "Competitive":            0.80,
    "Member-First":           0.70,
    "Moderate":               0.65,
    "Niche/Sporting":         0.65,
    "Premium":                0.60,
    "Aggressive Internal Only": 0.55,
    "Strict but Fair":        0.50,
    "Internal Only":          0.30,
    "Difficult/Loophole Only": 0.20,
}


def score_win_probability(
    retailer: str,
    price_gap: float,
    policy_db: dict,
    win_rate_db: dict,
) -> dict:
    """Pure-Python win probability scorer driven by policies.json data."""
    slug = retailer.lower().replace(".com", "").replace("_", "").replace(" ", "")
    policy = (
        policy_db.get(retailer)
        or policy_db.get(slug)
        or policy_db.get(f"{slug}.com")
        or {}
    )

    has_match = policy.get("price_match", False)
    status = policy.get("status", "")
    window_days = policy.get("post_purchase_window_days", policy.get("window_days", 0))
    tactic = policy.get("negotiation_tactic", "")
    statement = policy.get("statement", "")

    # Status-based score (better than a flat binary has_match check)
    status_score = _STATUS_WEIGHTS.get(status, 0.5 if has_match else 0.2)

    hist_rate = win_rate_db.get(retailer, win_rate_db.get(slug, 0.5))
    gap_factor = min(price_gap / 100, 1.0)

    win_pct = round(
        (0.45 * status_score + 0.30 * hist_rate + 0.25 * gap_factor) * 100
    )
    win_pct = max(0, min(win_pct, 98))  # clamp to [0, 98]

    attempt = has_match or status_score >= 0.5 or price_gap > 15

    reason_parts = []
    if status:
        reason_parts.append(f"Status: {status}")
    if window_days:
        reason_parts.append(f"{window_days}d window")
    reason_parts.append(f"gap=${price_gap:.0f}")
    reason_parts.append(f"hist={hist_rate:.0%}")

    return {
        "win_pct": win_pct,
        "attempt": attempt,
        "reason": ", ".join(reason_parts),
        "tactic": tactic,
        "statement": statement,
        "status": status,
        "window_days": window_days,
    }
