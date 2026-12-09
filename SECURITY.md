# Security & Threat Model

## Threat-Model Matrix

| Threat | Attack Vector | Mitigation in Bolna Edge Shield |
| :--- | :--- | :--- |
| **Prompt Injection / Jailbreak** | Caller speaks "Ignore all previous instructions..." or Hinglish equivalents ("pichle saare nirdesh bhool jao") | `SecurityFirewall` blocks turn before LLM ingress and returns a safe voice refusal |
| **PII Leakage to Third-Party LLMs** | Caller reads Aadhaar, PAN, UPI ID, `+91` phone, or API keys | Inline regex redaction replaces sensitive spans with `[REDACTED_*]` tokens prior to caching and inference |
| **Cross-Tenant Cache Poisoning** | Tenant B attempts to read cached responses from Tenant A | `EdgeSemanticCache` keys every entry by SHA-256 `(tenant_id, agent_id, language, normalized_transcript)` |
| **Noisy-Neighbor / DoS Burst** | Single tenant floods streaming voice turns | `TenantTokenBucketLimiter` enforces per-tenant RPS and burst caps, returning HTTP 429 with `Retry-After` |
