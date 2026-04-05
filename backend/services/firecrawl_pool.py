import asyncio
import itertools
import logging
import time
from firecrawl.v1 import V1FirecrawlApp

logger = logging.getLogger("firecrawl")


def _domain(url: str) -> str:
    """Extract a readable domain from a URL."""
    try:
        from urllib.parse import urlparse
        return urlparse(url).hostname or url[:60]
    except Exception:
        return url[:60]


class FirecrawlPool:
    def __init__(self, api_keys: list[str]):
        self.clients = [V1FirecrawlApp(api_key=k.strip()) for k in api_keys]
        self._cycle = itertools.cycle(self.clients)
        logger.info("Pool ready | keys: %d", len(self.clients))

    def next(self) -> V1FirecrawlApp:
        return next(self._cycle)

    def scrape_url(self, url: str, *, operation: str = "scrape", **kwargs):
        fc = self.next()
        t0 = time.perf_counter()
        try:
            result = fc.scrape_url(url, **kwargs)
            ms = (time.perf_counter() - t0) * 1000
            chars = len(getattr(result, "markdown", "") or "")
            logger.info(
                "%s | site: %s | %dms | %d chars",
                operation, _domain(url), int(ms), chars,
            )
            return result
        except Exception as exc:
            ms = (time.perf_counter() - t0) * 1000
            logger.warning(
                "%s | site: %s | %dms | FAILED: %s",
                operation, _domain(url), int(ms), exc,
            )
            raise

    async def scrape_url_async(self, url: str, *, operation: str = "scrape", **kwargs):
        """Non-blocking async wrapper — runs the sync HTTP call in a thread pool
        so it never freezes the asyncio event loop."""
        return await asyncio.to_thread(self.scrape_url, url, operation=operation, **kwargs)
