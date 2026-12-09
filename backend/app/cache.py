from __future__ import annotations

import asyncio
import hashlib
import re
import time
from collections import OrderedDict
from dataclasses import dataclass

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _normalize_text(text: str) -> str:
    tokens = _TOKEN_RE.findall(text.lower())
    return " ".join(tokens)


def _token_set(normalized: str) -> frozenset[str]:
    return frozenset(normalized.split()) if normalized else frozenset()


def _jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    union = len(a | b)
    return inter / union if union else 0.0


@dataclass
class _CacheEntry:
    key: str
    tenant_id: str
    agent_id: str
    language: str
    normalized_text: str
    tokens: frozenset[str]
    response_text: str
    expires_at: float


@dataclass(frozen=True)
class CacheLookupResult:
    hit: bool
    response_text: str | None = None
    similarity: float | None = None


class EdgeSemanticCache:
    """Sub-15ms normalized + token-Jaccard semantic response cache.

    Scoped by (tenant_id, agent_id, language) to guarantee strict multi-tenant
    isolation. Uses exact normalized hash lookup first (O(1)) and falls back to
    bounded token-set Jaccard similarity for near-duplicate voice transcripts.
    """

    def __init__(
        self,
        max_entries: int = 2048,
        ttl_seconds: float = 300.0,
        similarity_threshold: float = 0.78,
    ) -> None:
        self.max_entries = max_entries
        self.ttl_seconds = ttl_seconds
        self.similarity_threshold = similarity_threshold
        self._entries: OrderedDict[str, _CacheEntry] = OrderedDict()
        self._lock = asyncio.Lock()

    def _make_key(self, tenant_id: str, agent_id: str, language: str, normalized: str) -> str:
        raw = f"{tenant_id}:{agent_id}:{language}:{normalized}".encode("utf-8")
        return hashlib.sha256(raw).hexdigest()

    async def get(
        self, tenant_id: str, agent_id: str, language: str, transcript: str
    ) -> CacheLookupResult:
        normalized = _normalize_text(transcript)
        if not normalized:
            return CacheLookupResult(hit=False)

        key = self._make_key(tenant_id, agent_id, language, normalized)
        now = time.monotonic()

        async with self._lock:
            exact = self._entries.get(key)
            if exact is not None:
                if exact.expires_at > now:
                    self._entries.move_to_end(key)
                    return CacheLookupResult(hit=True, response_text=exact.response_text, similarity=1.0)
                self._entries.pop(key, None)

            # Bounded semantic fallback within same tenant + agent + language
            query_tokens = _token_set(normalized)
            best_score = 0.0
            best_entry: _CacheEntry | None = None
            expired_keys: list[str] = []

            for k, entry in self._entries.items():
                if entry.expires_at <= now:
                    expired_keys.append(k)
                    continue
                if (
                    entry.tenant_id == tenant_id
                    and entry.agent_id == agent_id
                    and entry.language == language
                ):
                    score = _jaccard(query_tokens, entry.tokens)
                    if score >= self.similarity_threshold and score > best_score:
                        best_score = score
                        best_entry = entry

            for k in expired_keys:
                self._entries.pop(k, None)

            if best_entry is not None:
                self._entries.move_to_end(best_entry.key)
                return CacheLookupResult(
                    hit=True,
                    response_text=best_entry.response_text,
                    similarity=round(best_score, 3),
                )

            return CacheLookupResult(hit=False)

    async def set(
        self,
        tenant_id: str,
        agent_id: str,
        language: str,
        transcript: str,
        response_text: str,
    ) -> None:
        normalized = _normalize_text(transcript)
        if not normalized:
            return
        key = self._make_key(tenant_id, agent_id, language, normalized)
        entry = _CacheEntry(
            key=key,
            tenant_id=tenant_id,
            agent_id=agent_id,
            language=language,
            normalized_text=normalized,
            tokens=_token_set(normalized),
            response_text=response_text,
            expires_at=time.monotonic() + self.ttl_seconds,
        )
        async with self._lock:
            self._entries[key] = entry
            self._entries.move_to_end(key)
            while len(self._entries) > self.max_entries:
                self._entries.popitem(last=False)

    async def clear(self) -> None:
        async with self._lock:
            self._entries.clear()
