#!/usr/bin/env python3
"""Async HTTP load benchmark for Bolna Edge Shield (500 requests @ 25 concurrency)."""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import time
import urllib.request
from typing import Any


def _send_one(url: str, payload_bytes: bytes) -> tuple[bool, float]:
    req = urllib.request.Request(
        url,
        data=payload_bytes,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            resp.read()
            ok = resp.status == 200
    except Exception:
        ok = False
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return ok, elapsed_ms


async def run_benchmark(base_url: str, total_requests: int, concurrency: int) -> dict[str, Any]:
    url = f"{base_url.rstrip('/')}/api/v1/turns"
    sem = asyncio.Semaphore(concurrency)
    latencies: list[float] = []
    success_count = 0

    async def worker(idx: int) -> None:
        nonlocal success_count
        payload = json.dumps(
            {
                "call_id": f"bench-{idx}",
                "tenant_id": f"tenant-bench-{idx % concurrency}",
                "agent_id": "agent-support-in",
                "transcript": "Can you check my order status for delivery today?",
                "language": "en-IN",
                "stream": False,
            }
        ).encode("utf-8")
        async with sem:
            ok, ms = await asyncio.to_thread(_send_one, url, payload)
            latencies.append(ms)
            if ok:
                success_count += 1

    t_start = time.perf_counter()
    await asyncio.gather(*(worker(i) for i in range(total_requests)))
    total_sec = time.perf_counter() - t_start

    latencies.sort()
    p50 = latencies[int(0.50 * len(latencies))] if latencies else 0.0
    p95 = latencies[min(len(latencies) - 1, int(0.95 * len(latencies)))] if latencies else 0.0
    p99 = latencies[min(len(latencies) - 1, int(0.99 * len(latencies)))] if latencies else 0.0

    return {
        "total_requests": total_requests,
        "concurrency": concurrency,
        "success_count": success_count,
        "p50_ms": round(p50, 2),
        "p95_ms": round(p95, 2),
        "p99_ms": round(p99, 2),
        "mean_ms": round(statistics.mean(latencies), 2) if latencies else 0.0,
        "rps": round(total_requests / total_sec, 2) if total_sec > 0 else 0.0,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark Bolna Edge Shield /api/v1/turns")
    parser.add_argument("--url", default="http://127.0.0.1:8000", help="Base URL")
    parser.add_argument("--requests", type=int, default=500, help="Total requests")
    parser.add_argument("--concurrency", type=int, default=25, help="Concurrent workers")
    args = parser.parse_args()

    result = asyncio.run(run_benchmark(args.url, args.requests, args.concurrency))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
