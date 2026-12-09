from __future__ import annotations

import asyncio
from collections import deque
from fastapi import WebSocket
from app.models import TelemetryEvent, TelemetrySnapshot


class TelemetryHub:
    """In-memory live telemetry accumulator and WebSocket fan-out hub."""

    def __init__(self, max_events: int = 100) -> None:
        self._lock = asyncio.Lock()
        self._total_turns = 0
        self._cache_hits = 0
        self._blocked_injections = 0
        self._redacted_pii = 0
        self._rate_limited = 0
        self._total_latency_ms = 0.0
        self._recent_events: deque[TelemetryEvent] = deque(maxlen=max_events)
        self._sockets: set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._sockets.add(ws)

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self._sockets.discard(ws)

    async def record(
        self,
        event: TelemetryEvent,
        *,
        is_cache_hit: bool = False,
        is_blocked: bool = False,
        is_pii_redacted: bool = False,
        is_rate_limited: bool = False,
    ) -> None:
        async with self._lock:
            self._total_turns += 1
            if is_cache_hit:
                self._cache_hits += 1
            if is_blocked:
                self._blocked_injections += 1
            if is_pii_redacted:
                self._redacted_pii += 1
            if is_rate_limited:
                self._rate_limited += 1
            self._total_latency_ms += event.latency_ms
            self._recent_events.appendleft(event)
            sockets = list(self._sockets)

        if sockets:
            payload = {
                "type": "telemetry_event",
                "event": event.model_dump(mode="json"),
                "snapshot": (await self.snapshot()).model_dump(mode="json"),
            }
            dead: list[WebSocket] = []
            for ws in sockets:
                try:
                    await ws.send_json(payload)
                except Exception:
                    dead.append(ws)
            if dead:
                async with self._lock:
                    for ws in dead:
                        self._sockets.discard(ws)

    async def snapshot(self) -> TelemetrySnapshot:
        async with self._lock:
            avg_latency = (
                round(self._total_latency_ms / self._total_turns, 2)
                if self._total_turns > 0
                else 0.0
            )
            hit_rate = (
                round((self._cache_hits / self._total_turns) * 100.0, 1)
                if self._total_turns > 0
                else 0.0
            )
            return TelemetrySnapshot(
                total_turns=self._total_turns,
                cache_hits=self._cache_hits,
                blocked_injections=self._blocked_injections,
                redacted_pii=self._redacted_pii,
                rate_limited=self._rate_limited,
                avg_latency_ms=avg_latency,
                cache_hit_rate=hit_rate,
                recent_events=list(self._recent_events),
            )

    async def reset(self) -> None:
        async with self._lock:
            self._total_turns = 0
            self._cache_hits = 0
            self._blocked_injections = 0
            self._redacted_pii = 0
            self._rate_limited = 0
            self._total_latency_ms = 0.0
            self._recent_events.clear()
