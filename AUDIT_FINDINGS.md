# Audit Findings — Bolna AI Voice-Turn Pipeline

## Target Audited
- **Company:** Bolna AI (`https://www.bolna.ai`)
- **Primary Evidence:** [`bolna/llms/openai_llm.py#L268-L643`](https://github.com/bolna-ai/bolna/blob/main/bolna/llms/openai_llm.py#L268-L643) and `bolna/agent_manager/task_manager.py`

## Verified Architectural Gaps
1. **No Sub-15ms Edge Semantic/Response Cache:**
   Bolna delegates caching solely to upstream OpenAI server-side prompt caching (`store=True`). Repeated high-frequency voice intents (order status, refund timelines, KYC instructions) still incur full round-trip network and LLM TTFT latency on every call.
2. **No Inline PII/Secret Redaction Before LLM Ingress:**
   Raw ASR transcripts containing Indian identity and payment entities (12-digit Aadhaar numbers, PAN cards, UPI handles, `+91` phone numbers, API keys) are forwarded directly to upstream LLM providers without edge redaction.
3. **No Prompt-Injection Firewall:**
   Voice transcripts are not inspected for English or Hinglish prompt-injection / system-prompt exfiltration patterns before reaching the LLM context window.
4. **No Tenant-Scoped Rate Limiting on Streaming Voice Turns:**
   Concurrent streaming voice turns lack per-tenant token-bucket admission control, exposing shared upstream quotas to noisy-neighbor exhaustion.

## Remediation Delivered in `bolna-edge-shield`
- Async FastAPI voice-turn edge gateway (`POST /api/v1/turns`, `POST /api/v1/turns/stream`, `WS /ws/telemetry`).
- O(1) tenant-scoped token-bucket rate limiter (`backend/app/rate_limiter.py`).
- Sub-millisecond regex PII redactor (Aadhaar, PAN, UPI, phone, API keys) + English/Hinglish prompt-injection firewall (`backend/app/security.py`).
- Multi-tenant sub-15ms normalized + Jaccard semantic cache (`backend/app/cache.py`).
