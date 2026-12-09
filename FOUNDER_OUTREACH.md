# Founder / CTO Outreach — Bolna AI

**To:** Prateek Sachan (Co-founder & CTO) & Maitreya Wagh (Co-founder & CEO), Bolna AI

---

Hi Prateek — I audited `bolna-ai/bolna` (`bolna/llms/openai_llm.py#L268-L643`) and noticed voice turns rely on upstream OpenAI server-side prompt caching (`store=True`) without a local sub-15ms edge cache, inline Indian PII/prompt-injection firewall (Aadhaar/PAN/UPI/Hinglish), or per-tenant token-bucket rate limiting.
I built **Bolna Edge Shield**, a drop-in FastAPI SSE/WebSocket edge gateway + Python SDK + 3D WebGL pipeline telemetry UI that slots right in front of Bolna's voice turn stream.
In local 500-request @ 25-concurrency benchmarks (`USE_INMEMORY_FALLBACK=1`), it hits **1,443.18 req/s** with **6.78 ms p50** and **21.71 ms p99** (500/500 OK, 8/8 pytest passing).
Happy to share the repo or walk through how this cuts p99 turn latency and blocks PII leaks before upstream LLM calls—open to a quick 10-minute chat this week?
