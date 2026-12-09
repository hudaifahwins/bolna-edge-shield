from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal
from pydantic import BaseModel, Field


class VoiceTurnRequest(BaseModel):
    call_id: str = Field(..., min_length=1, max_length=128, description="Bolna call/session identifier")
    tenant_id: str = Field(..., min_length=1, max_length=128, description="Tenant/workspace identifier")
    agent_id: str = Field(..., min_length=1, max_length=128, description="Bolna voice agent identifier")
    transcript: str = Field(..., min_length=1, max_length=8192, description="ASR transcript for this turn")
    language: str = Field(default="en-IN", max_length=16, description="BCP-47 language code (e.g. en-IN, hi-IN)")
    stream: bool = Field(default=False, description="Whether caller requested streaming output")
    metadata: dict[str, Any] = Field(default_factory=dict, description="Optional Bolna metadata")


class TimingBreakdown(BaseModel):
    rate_limit_ms: float
    security_ms: float
    cache_lookup_ms: float
    inference_ms: float
    total_ms: float


class SecurityReport(BaseModel):
    blocked: bool = False
    injection_detected: bool = False
    injection_rules_triggered: list[str] = Field(default_factory=list)
    pii_redacted: bool = False
    redacted_entities: list[str] = Field(default_factory=list)
    sanitized_transcript: str


class VoiceTurnResponse(BaseModel):
    turn_id: str
    call_id: str
    tenant_id: str
    agent_id: str
    status: Literal["ok", "cached", "blocked_injection", "rate_limited"]
    response_text: str
    cache_hit: bool
    cache_similarity: float | None = None
    security: SecurityReport
    timing: TimingBreakdown
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class TelemetryEvent(BaseModel):
    event_id: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    event_type: Literal["turn_ok", "cache_hit", "blocked_injection", "pii_redacted", "rate_limited"]
    call_id: str
    tenant_id: str
    agent_id: str
    latency_ms: float
    detail: str
    entities: list[str] = Field(default_factory=list)


class TelemetrySnapshot(BaseModel):
    total_turns: int
    cache_hits: int
    blocked_injections: int
    redacted_pii: int
    rate_limited: int
    avg_latency_ms: float
    cache_hit_rate: float
    recent_events: list[TelemetryEvent]


class HealthResponse(BaseModel):
    status: Literal["healthy", "degraded"]
    service: str
    version: str
    mode: Literal["inmemory", "redis_postgres"]
    uptime_seconds: float
