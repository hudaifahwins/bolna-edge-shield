from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass


@dataclass
class _Bucket:
    tokens: float
    last_refill: float


@dataclass(frozen=True)
class RateLimitDecision:
    allowed: bool
    remaining_tokens: float
    retry_after_seconds: float
    limit_per_second: float
    burst_capacity: float


class TenantTokenBucketLimiter:
    """Async tenant-scoped token-bucket rate limiter.

    Provides O(1) per-tenant burst & sustained rate enforcement without blocking
    the FastAPI event loop. Designed for sub-millisecond voice-turn admission control.
    """

    def __init__(self, rate_per_second: float = 20.0, burst_capacity: float = 40.0) -> None:
        self.rate_per_second = rate_per_second
        self.burst_capacity = burst_capacity
        self._buckets: dict[str, _Bucket] = {}
        self._tenant_overrides: dict[str, tuple[float, float]] = {}
        self._lock = asyncio.Lock()

    def configure_tenant(self, tenant_id: str, rate_per_second: float, burst_capacity: float) -> None:
        self._tenant_overrides[tenant_id] = (rate_per_second, burst_capacity)

    async def allow(self, tenant_id: str, cost: float = 1.0) -> RateLimitDecision:
        now = time.monotonic()
        rate, capacity = self._tenant_overrides.get(
            tenant_id, (self.rate_per_second, self.burst_capacity)
        )
        async with self._lock:
            bucket = self._buckets.get(tenant_id)
            if bucket is None:
                bucket = _Bucket(tokens=capacity, last_refill=now)
                self._buckets[tenant_id] = bucket
            else:
                elapsed = max(0.0, now - bucket.last_refill)
                bucket.tokens = min(capacity, bucket.tokens + elapsed * rate)
                bucket.last_refill = now

            if bucket.tokens >= cost:
                bucket.tokens -= cost
                return RateLimitDecision(
                    allowed=True,
                    remaining_tokens=round(bucket.tokens, 2),
                    retry_after_seconds=0.0,
                    limit_per_second=rate,
                    burst_capacity=capacity,
                )

            deficit = cost - bucket.tokens
            retry_after = deficit / rate if rate > 0 else 1.0
            return RateLimitDecision(
                allowed=False,
                remaining_tokens=round(bucket.tokens, 2),
                retry_after_seconds=round(retry_after, 3),
                limit_per_second=rate,
                burst_capacity=capacity,
            )

    async def reset(self, tenant_id: str | None = None) -> None:
        async with self._lock:
            if tenant_id is None:
                self._buckets.clear()
            else:
                self._buckets.pop(tenant_id, None)
