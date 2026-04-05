import json
from pathlib import Path


def load_kb(path: str | None = None) -> list[dict]:
    if path is None:
        path = str(Path(__file__).parent.parent / "data" / "dark_patterns_kb.json")
    with open(path) as f:
        return json.load(f)


def retrieve_patterns(page_markdown: str, kb: list[dict], top_k: int = 8) -> list[dict]:
    """Keyword-scored retrieval: count keyword hits per KB entry against page text."""
    page_lower = page_markdown.lower()
    scored = []
    for pattern in kb:
        score = sum(1 for kw in pattern["keywords"] if kw.lower() in page_lower)
        if score > 0:
            scored.append((score, pattern))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [p for _, p in scored[:top_k]]


def format_patterns_context(patterns: list[dict]) -> str:
    """Format retrieved patterns as structured text for the Grok prompt."""
    return "\n\n".join(
        f"Pattern: {p['display_name']}\n"
        f"Description: {p['description']}\n"
        f"Signatures: {', '.join(p['signatures'])}\n"
        f"Examples: {', '.join(p['examples'])}\n"
        f"Severity: {p['severity']}\n"
        f"Removable: {p['removable']}"
        for p in patterns
    )
