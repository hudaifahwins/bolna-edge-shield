"""Drop-in Python client SDK for Bolna Edge Shield."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterator
import httpx


@dataclass(frozen=True)
class TurnResult:
    turn_id: str
    status: str
    response_text: str
    cache_hit: bool
    security: dict[str, Any]
    timing: dict[str, Any]
    raw: dict[str, Any]


class BolnaEdgeShieldClient:
    """Strongly-typed drop-in client wrapper for Bolna Edge Shield."""

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:8000",
        timeout: float = 10.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self._client = httpx.Client(
            base_url=self.base_url,
            timeout=timeout,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "BolnaEdgeShieldClient":
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()

    def send_turn(
        self,
        *,
        call_id: str,
        tenant_id: str,
        agent_id: str,
        transcript: str,
        language: str = "en-IN",
        stream: bool = False,
        metadata: dict[str, Any] | None = None,
    ) -> TurnResult:
        payload = {
            "call_id": call_id,
            "tenant_id": tenant_id,
            "agent_id": agent_id,
            "transcript": transcript,
            "language": language,
            "stream": stream,
            "metadata": metadata or {},
        }
        resp = self._client.post("/api/v1/turns", json=payload)
        data = resp.json()
        return TurnResult(
            turn_id=data["turn_id"],
            status=data["status"],
            response_text=data["response_text"],
            cache_hit=data["cache_hit"],
            security=data["security"],
            timing=data["timing"],
            raw=data,
        )

    def stream_turn(
        self,
        *,
        call_id: str,
        tenant_id: str,
        agent_id: str,
        transcript: str,
        language: str = "en-IN",
    ) -> Iterator[str]:
        payload = {
            "call_id": call_id,
            "tenant_id": tenant_id,
            "agent_id": agent_id,
            "transcript": transcript,
            "language": language,
            "stream": True,
        }
        with self._client.stream("POST", "/api/v1/turns/stream", json=payload) as resp:
            resp.raise_for_status()
            for line in resp.iter_lines():
                if line:
                    yield line

    def get_telemetry(self) -> dict[str, Any]:
        resp = self._client.get("/api/v1/telemetry")
        resp.raise_for_status()
        return resp.json()
