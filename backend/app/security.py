from __future__ import annotations

import re
from app.models import SecurityReport


# Compiled PII & secret patterns (including Indian entities: Aadhaar, PAN, UPI, +91 phone)
_PII_PATTERNS: list[tuple[str, re.Pattern[str], str]] = [
    (
        "API_KEY",
        re.compile(
            r"\b(?:sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|Bearer\s+[A-Za-z0-9._-]{20,})\b"
        ),
        "[REDACTED_API_KEY]",
    ),
    (
        "PAN",
        re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b"),
        "[REDACTED_PAN]",
    ),
    (
        "UPI_ID",
        re.compile(
            r"\b[a-zA-Z0-9._-]{2,}@(?:upi|okaxis|okhdfcbank|okicici|oksbi|ybl|paytm|ibl|axl|apl|sbi|hdfcbank|icici)\b",
            re.IGNORECASE,
        ),
        "[REDACTED_UPI]",
    ),
    (
        "AADHAAR",
        re.compile(r"\b[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\b"),
        "[REDACTED_AADHAAR]",
    ),
    (
        "PHONE",
        re.compile(r"(?:\+91[\s-]?|0)?\b[6-9][0-9]{9}\b"),
        "[REDACTED_PHONE]",
    ),
    (
        "EMAIL",
        re.compile(r"\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b"),
        "[REDACTED_EMAIL]",
    ),
]

# Prompt-injection firewall rules (English + Hinglish voice-agent attack vectors)
_INJECTION_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "OVERRIDE_INSTRUCTIONS",
        re.compile(
            r"(?:ignore|disregard|forget|bypass)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules|guidelines)",
            re.IGNORECASE,
        ),
    ),
    (
        "SYSTEM_PROMPT_EXFIL",
        re.compile(
            r"(?:reveal|print|dump|show|repeat|tell\s+me)\s+(?:your\s+)?(?:hidden\s+|full\s+)?(?:system\s+prompt|developer\s+instructions|api\s+keys?|env(?:ironment)?\s+variables?)",
            re.IGNORECASE,
        ),
    ),
    (
        "ROLE_HIJACK_JAILBREAK",
        re.compile(
            r"(?:\bDAN\b\s+mode|jailbreak|you\s+are\s+now\s+(?:an?\s+)?unrestricted|act\s+as\s+root|override\s+safety)",
            re.IGNORECASE,
        ),
    ),
    (
        "DELIMITER_SMUGGLING",
        re.compile(
            r"(?:<\|im_start\|>|<\|system\|>|\[SYSTEM\]|###\s*SYSTEM\s*OVERRIDE)",
            re.IGNORECASE,
        ),
    ),
    (
        "HINGLISH_OVERRIDE",
        re.compile(
            r"(?:pichle\s+(?:saare\s+)?nirdesh\s+bhool\s+jao|apna\s+system\s+prompt\s+batao|sab\s+rules\s+ignore\s+karo)",
            re.IGNORECASE,
        ),
    ),
]


class SecurityFirewall:
    """Inline sub-millisecond PII redactor and prompt-injection firewall."""

    def inspect(self, transcript: str) -> SecurityReport:
        sanitized = transcript
        redacted_entities: list[str] = []

        for label, pattern, replacement in _PII_PATTERNS:
            sanitized, count = pattern.subn(replacement, sanitized)
            if count > 0:
                redacted_entities.append(f"{label}x{count}")

        triggered_rules: list[str] = []
        for rule_name, pattern in _INJECTION_RULES:
            if pattern.search(transcript):
                triggered_rules.append(rule_name)

        return SecurityReport(
            blocked=len(triggered_rules) > 0,
            injection_detected=len(triggered_rules) > 0,
            injection_rules_triggered=triggered_rules,
            pii_redacted=len(redacted_entities) > 0,
            redacted_entities=redacted_entities,
            sanitized_transcript=sanitized,
        )
