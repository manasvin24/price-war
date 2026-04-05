import itertools
import logging
import time
from typing import Any

from openai import AsyncOpenAI

logger = logging.getLogger("grok")


class GrokPool:
    def __init__(self, api_keys: list[str], base_url: str = "https://api.x.ai/v1"):
        self.clients = [
            AsyncOpenAI(api_key=k.strip(), base_url=base_url) for k in api_keys
        ]
        self._cycle = itertools.cycle(self.clients)
        logger.info("Pool ready | keys: %d | base: %s", len(self.clients), base_url)

    def next(self) -> AsyncOpenAI:
        return next(self._cycle)

    async def chat_completion(
        self,
        *,
        operation: str,
        model: str,
        messages: list[dict[str, Any]],
        temperature: float = 0.0,
        **kwargs: Any,
    ):
        client = self.next()
        t0 = time.perf_counter()
        try:
            resp = await client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=temperature,
                **kwargs,
            )
            ms = (time.perf_counter() - t0) * 1000
            tokens = getattr(resp.usage, "total_tokens", "?") if resp.usage else "?"
            logger.info(
                "%s | model: %s | %dms | tokens: %s",
                operation, model.split("/")[-1], int(ms), tokens,
            )
            return resp
        except Exception as exc:
            ms = (time.perf_counter() - t0) * 1000
            logger.warning(
                "%s | model: %s | %dms | FAILED: %s",
                operation, model.split("/")[-1], int(ms), exc,
            )
            raise
