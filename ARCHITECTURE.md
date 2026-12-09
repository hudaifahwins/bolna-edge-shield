# Architecture — Bolna Edge Shield

## Data & Control Flow

```mermaid
flowchart LR
    Client["Bolna Voice Client / Telephony ASR"] --> RL["Tenant Token-Bucket Rate Limiter"]
    RL -->|429 Too Many Requests| Client
    RL -->|Allowed| FW["Inline PII Redactor & Prompt-Injection Firewall"]
    FW -->|Blocked Injection| SafeRefusal["Safe Voice Refusal (200)"]
    FW -->|Sanitized Transcript| Cache["Sub-15ms Edge Semantic Cache"]
    Cache -->|HIT <15ms| Client
    Cache -->|MISS| LLM["Upstream Voice LLM Inference"]
    LLM --> Cache
    LLM --> Client
    RL -.-> Hub["Live Telemetry Hub (WS /ws/telemetry)"]
    FW -.-> Hub
    Cache -.-> Hub
    Hub --> UI["React + Three.js 3D Pipeline Dashboard"]
```

## Components
- **Backend (`backend/app/`):** Python 3.12 + FastAPI async gateway with `USE_INMEMORY_FALLBACK=1` for zero-dependency local/CI execution and Redis/PostgreSQL Docker Compose support.
- **SDK (`sdk/bolna_edge_shield.py`):** Strongly typed drop-in `BolnaEdgeShieldClient` supporting synchronous turns, SSE streaming, and telemetry polling.
- **Frontend (`frontend/`):** React 19 + TypeScript + Tailwind CSS v4 + Three.js (`THREE.InstancedMesh` 3D neural pipeline topology) + `cmdk` (`Cmd+K`) command palette + `sonner` live alerts.
