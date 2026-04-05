import json
import logging
import time

from fastapi import WebSocket

logger = logging.getLogger("ws")


class WebSocketManager:
    def __init__(self):
        self.connections: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.connections.append(ws)
        logger.info("Client connected | total: %d", len(self.connections))

    def disconnect(self, ws: WebSocket):
        if ws in self.connections:
            self.connections.remove(ws)
            logger.info("Client disconnected | total: %d", len(self.connections))

    async def broadcast(self, data: dict):
        t0 = time.perf_counter()
        msg_type = data.get("type", "?")
        message = json.dumps(data)
        dead = []
        targets = len(self.connections)
        for ws in self.connections:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)
        ms = (time.perf_counter() - t0) * 1000
        logger.info(
            "Broadcast | event: %s | clients: %d | failed: %d | %dms",
            msg_type, targets, len(dead), int(ms),
        )
