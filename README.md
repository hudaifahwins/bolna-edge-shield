# Bolna Edge Shield

Drop-in async SSE/WebSocket voice-turn edge gateway for **Bolna AI**, featuring:
- **Tenant-scoped token-bucket rate limiting** (`backend/app/rate_limiter.py`)
- **Inline PII/secret redaction** (Aadhaar, PAN, UPI, phone, API keys) & **English/Hinglish prompt-injection firewall** (`backend/app/security.py`)
- **Sub-15ms multi-tenant semantic response cache** (`backend/app/cache.py`)
- **Drop-in Python SDK** (`sdk/bolna_edge_shield.py`)
- **Interactive 3D Neural/Pipeline Topology Dashboard** (`frontend/`) with `THREE.InstancedMesh`, `Cmd+K` command palette, and real-time WebSocket telemetry

## Quick Start

```bash
# Start backend (in-memory fallback enabled by default)
make up

# Run test suite
make test

# Run 500-request load benchmark
make bench

# Build frontend
make build-frontend
```

## Measured Local Benchmark (500 requests @ 25 concurrency, `USE_INMEMORY_FALLBACK=1`)

| Metric | Measured Value |
| :--- | ---: |
| Success Rate | 500 / 500 (100%) |
| Throughput | **1,443.18 req/s** |
| p50 Latency | **6.78 ms** |
| p95 Latency | **13.68 ms** |
| p99 Latency | **21.71 ms** |
