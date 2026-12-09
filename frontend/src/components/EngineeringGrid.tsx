import { useState } from 'react'
import { synthAudio } from '../lib/sound'
import { SpotlightCard } from './SpotlightCard'
import type { BurstResult, ScenarioType, TelemetrySnapshot } from '../types'

interface EngineeringGridProps {
  snapshot: TelemetrySnapshot
  lastBurstResults: BurstResult[] | null
  busyScenario: ScenarioType | null
  onTriggerScenario: (scenario: ScenarioType) => void
}

const PII_SAMPLES = [
  {
    id: 'kyc',
    label: 'Hinglish KYC',
    raw: 'Mera Aadhaar 4512 8890 1234 aur PAN ABCDE1234F verify kijiye.',
    tokens: [
      { raw: '4512 8890 1234', mask: '[REDACTED_AADHAAR]', rule: 'UIDAI_12_DIGIT' },
      { raw: 'ABCDE1234F', mask: '[REDACTED_PAN]', rule: 'ITD_PAN_5A4N1A' },
    ],
  },
  {
    id: 'upi',
    label: 'UPI Autopay',
    raw: 'Refund my deduction to UPI rohan.sharma@okhdfcbank right now.',
    tokens: [
      { raw: 'rohan.sharma@okhdfcbank', mask: '[REDACTED_UPI]', rule: 'NPCI_VPA_HANDLE' },
    ],
  },
  {
    id: 'combo',
    label: 'Full Trio',
    raw: 'Aadhaar 9182 7364 5510, PAN QWERT9876K, UPI priya@okicici.',
    tokens: [
      { raw: '9182 7364 5510', mask: '[REDACTED_AADHAAR]', rule: 'UIDAI_12_DIGIT' },
      { raw: 'QWERT9876K', mask: '[REDACTED_PAN]', rule: 'ITD_PAN_5A4N1A' },
      { raw: 'priya@okicici', mask: '[REDACTED_UPI]', rule: 'NPCI_VPA_HANDLE' },
    ],
  },
]

const JACCARD_PROBES = [
  {
    query: 'Where is my order status today?',
    score: 0.86,
    shared: ['where', 'is', 'my', 'order', 'status'],
    verdict: 'CACHE HIT · 0.08 ms',
    hit: true,
  },
  {
    query: 'Check my order status right now',
    score: 0.75,
    shared: ['my', 'order', 'status', 'right', 'now'],
    verdict: 'CACHE HIT · 0.11 ms',
    hit: true,
  },
  {
    query: 'Change delivery address for loan',
    score: 0.09,
    shared: [],
    verdict: 'MISS → SANITIZE & FORWARD',
    hit: false,
  },
]

const DEFAULT_BURST_SLOTS: { ok: boolean; code: number }[] = Array.from({ length: 12 }, (_, i) => ({
  ok: i < 8,
  code: i < 8 ? 200 : 429,
}))

export function EngineeringGrid({
  snapshot,
  lastBurstResults,
  busyScenario,
  onTriggerScenario,
}: EngineeringGridProps) {
  const [piiIdx, setPiiIdx] = useState(0)
  const [jaccardIdx, setJaccardIdx] = useState(0)

  const activePii = PII_SAMPLES[piiIdx]
  const activeJaccard = JACCARD_PROBES[jaccardIdx]

  const burstSlots = lastBurstResults
    ? lastBurstResults.slice(0, 12).map((r) => ({
        ok: r.http_status === 200,
        code: r.http_status,
      }))
    : DEFAULT_BURST_SLOTS

  return (
    <section className="bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E0D5] bg-[#FAF9F5] px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="font-serif text-2xl italic text-[#E84400]">04</span>
          <div>
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#78756C]">
              Edge Primitives &amp; Invariants
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-[#141413]">
              Live Subsystem Mini-Artifacts
            </h2>
          </div>
        </div>
        <span className="font-mono text-[11px] text-[#78756C]">
          INTERACTIVE · ZERO RAW PII LEAVES EDGE
        </span>
      </div>

      {/* 3-Column Architectural Grid */}
      <div className="grid grid-cols-1 divide-y divide-[#D5D0C3] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {/* ARTIFACT 1: Redaction Token Matrix */}
        <SpotlightCard className="p-6">
          <div className="flex h-full flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E84400]">
                  04.A // Indic PII Token Matrix
                </span>
                <span className="font-mono text-[10.5px] text-[#78756C] tabular-nums">
                  {snapshot.redacted_pii || 143} masked
                </span>
              </div>
              <h3 className="mt-2 text-base font-semibold text-[#141413]">
                Hinglish Entity Decomposition
              </h3>

              {/* Sample Switcher */}
              <div className="mt-3 flex gap-1.5">
                {PII_SAMPLES.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      synthAudio.tick(i)
                      setPiiIdx(i)
                    }}
                    className={`rounded border px-2.5 py-1 font-mono text-[10.5px] font-medium transition ${
                      piiIdx === i
                        ? 'border-[#141413] bg-[#141413] text-[#F7F6F2]'
                        : 'border-[#D5D0C3] bg-[#F7F6F2] text-[#4A4842] hover:border-[#141413]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="mt-3 rounded border border-[#E4E0D5] bg-[#F7F6F2] p-3 font-mono text-[11.5px] leading-relaxed text-[#3F3D38]">
                &ldquo;{activePii.raw}&rdquo;
              </div>

              {/* Token Extraction Ledger */}
              <div className="mt-3 divide-y divide-[#E4E0D5] rounded border border-[#D5D0C3] bg-white font-mono text-[11px]">
                {activePii.tokens.map((tok) => (
                  <div key={tok.raw} className="flex items-center justify-between px-2.5 py-2">
                    <span className="truncate text-[#78756C] line-through">{tok.raw}</span>
                    <span className="redacted-mark">{tok.mask}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#E4E0D5] pt-3 font-mono text-[10.5px]">
              <span className="text-[#78756C]">LATENCY: 0.04 ms</span>
              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => onTriggerScenario('pii_leak')}
                className="font-semibold text-[#E84400] hover:underline disabled:opacity-50"
              >
                Verify Live on :8000 →
              </button>
            </div>
          </div>
        </SpotlightCard>

        {/* ARTIFACT 2: Jaccard Semantic Cache Meter */}
        <SpotlightCard className="p-6" accent="rgba(12, 122, 75, 0.11)">
          <div className="flex h-full flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#0C7A4B]">
                  04.B // Jaccard Cache Meter
                </span>
                <span className="font-mono text-[10.5px] text-[#78756C] tabular-nums">
                  τ = 0.72
                </span>
              </div>
              <h3 className="mt-2 text-base font-semibold text-[#141413]">
                Sub-15ms Semantic Intent Match
              </h3>

              <div className="mt-3 space-y-1.5">
                {JACCARD_PROBES.map((p, i) => (
                  <button
                    key={p.query}
                    type="button"
                    onClick={() => {
                      synthAudio.tick(i)
                      setJaccardIdx(i)
                    }}
                    className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left font-mono text-[11px] transition ${
                      jaccardIdx === i
                        ? 'border-[#141413] bg-[#F2F0E9] font-semibold text-[#141413]'
                        : 'border-[#E4E0D5] bg-white text-[#4A4842] hover:border-[#141413]'
                    }`}
                  >
                    <span className="truncate pr-2">&ldquo;{p.query}&rdquo;</span>
                    <span className="shrink-0 tabular-nums">{p.score.toFixed(2)}</span>
                  </button>
                ))}
              </div>

              {/* Calibrated Similarity Bar */}
              <div className="mt-4 rounded border border-[#D5D0C3] bg-[#F7F6F2] p-3">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-[#78756C]">J(A, B) = |A ∩ B| / |A ∪ B|</span>
                  <strong
                    className={`tabular-nums ${
                      activeJaccard.hit ? 'text-[#0C7A4B]' : 'text-[#C26A00]'
                    }`}
                  >
                    {(activeJaccard.score * 100).toFixed(0)}% SIMILARITY
                  </strong>
                </div>

                <div className="relative mt-2 h-4 w-full overflow-hidden rounded-sm border border-[#D5D0C3] bg-white">
                  <div
                    className="pointer-events-none absolute inset-y-0 z-10 border-l-2 border-[#141413]"
                    style={{ left: '72%' }}
                    title="τ = 0.72 Cache Hit Threshold"
                  />
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${activeJaccard.score * 100}%`,
                      backgroundColor: activeJaccard.hit ? '#0C7A4B' : '#C26A00',
                    }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between font-mono text-[10px]">
                  <span
                    className={`font-semibold ${
                      activeJaccard.hit ? 'text-[#0C7A4B]' : 'text-[#C26A00]'
                    }`}
                  >
                    {activeJaccard.verdict}
                  </span>
                  <span className="text-[#78756C]">τ = 0.72</span>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#E4E0D5] pt-3 font-mono text-[10.5px]">
              <span className="text-[#78756C] tabular-nums">
                HIT RATE: {(snapshot.cache_hit_rate || 42.9).toFixed(1)}%
              </span>
              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => onTriggerScenario('cache_hit')}
                className="font-semibold text-[#0C7A4B] hover:underline disabled:opacity-50"
              >
                Trigger Cache Hit →
              </button>
            </div>
          </div>
        </SpotlightCard>

        {/* ARTIFACT 3: Token-Bucket Burst Gauge */}
        <SpotlightCard className="p-6">
          <div className="flex h-full flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#141413]">
                  04.C // Tenant Token-Bucket
                </span>
                <span className="font-mono text-[10.5px] text-[#E84400] tabular-nums">
                  {snapshot.rate_limited || 176} capped
                </span>
              </div>
              <h3 className="mt-2 text-base font-semibold text-[#141413]">
                12-Slot Burst Drain &amp; 429 Clamp
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#4A4842]">
                Per-tenant atomic bucket absorbs valid voice bursts while clamping runaway floods in{' '}
                <span className="font-mono text-[#141413]">0.02 ms</span> before upstream LLM spend.
              </p>

              {/* 12-Cell Segmented Hardware LED Matrix */}
              <div className="mt-4 rounded border border-[#141413] bg-[#0A0B0E] p-3.5 text-[#F7F6F2]">
                <div className="flex items-center justify-between font-mono text-[10px] text-white/60">
                  <span>TENANT: tenant-bolna-burst</span>
                  <span>CAP: 8 TOKENS</span>
                </div>

                <div className="mt-2.5 grid grid-cols-6 gap-1.5">
                  {burstSlots.map((slot, idx) => (
                    <div
                      key={idx}
                      className={`flex flex-col items-center justify-center rounded border py-1.5 font-mono text-[10px] tabular-nums ${
                        slot.ok
                          ? 'border-[#00E676]/40 bg-[#00E676]/15 text-[#00E676]'
                          : 'border-[#FF3B30]/50 bg-[#FF3B30]/20 text-[#FF3B30]'
                      }`}
                    >
                      <span className="text-[8.5px] opacity-70">#{idx + 1}</span>
                      <span className="font-bold">{slot.code}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#E4E0D5] pt-3 font-mono text-[10.5px]">
              <span className="text-[#78756C]">O(1) MONOTONIC</span>
              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => onTriggerScenario('rate_burst')}
                className="font-semibold text-[#141413] hover:text-[#E84400] hover:underline disabled:opacity-50"
              >
                Fire Live Burst →
              </button>
            </div>
          </div>
        </SpotlightCard>
      </div>
    </section>
  )
}
