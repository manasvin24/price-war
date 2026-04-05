import asyncio


class BrowserSessionManager:
    """3-concurrent-session semaphore shared across all agents.

    Allocation: 1 scan + 2 negotiations max, or 0 scans + 3 negotiations.
    """

    def __init__(self, max_sessions: int = 3):
        self._semaphore = asyncio.Semaphore(max_sessions)
        self._active = 0
        self._max = max_sessions

    async def acquire(self):
        await self._semaphore.acquire()
        self._active += 1

    def release(self):
        self._semaphore.release()
        self._active = max(0, self._active - 1)

    @property
    def active(self) -> int:
        return self._active

    @property
    def available(self) -> int:
        return self._max - self._active
