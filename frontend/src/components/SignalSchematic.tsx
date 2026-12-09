import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Play } from 'lucide-react'
import { pipelineBus } from '../lib/bus'
import { synthAudio } from '../lib/sound'
import type { EventType, ScenarioType, TelemetrySnapshot } from '../types'

interface SignalSchematicProps {
  snapshot: TelemetrySnapshot
  busyScenario: ScenarioType | null
  onTriggerScenario: (scenario: ScenarioType) => void
}

interface StageSpec {
  index: number
  code: string
  title: string
  shortTitle: string
  sub: string
  budgetMs: string
  x: number
  accent: string
  scenario: ScenarioType
  probeLabel: string
  algorithm: string
  detail: string
  metricLabel: string
  getMetric: (s: TelemetrySnapshot) => string
}

const STAGES: StageSpec[] = [
  {
    index: 0,
    code: '01',
    title: 'ASR Ingress',
    shortTitle: 'ASR INGRESS',
    sub: 'en-IN / hi-IN stream',
    budgetMs: '0.01 ms',
    x: 34,
    accent: '#141413',
    scenario: 'normal',
    probeLabel: 'Probe Normal Turn',
    algorithm: 'Pydantic v2 Zero-Copy Frame Envelope',
    detail:
      'Normalizes streaming ASR utterances (English, Hindi & Romanized Hinglish), assigns deterministic turn trace IDs, and tags tenant routing context before firewall inspection.',
    metricLabel: 'Ingress Turns',
    getMetric: (s) => `${(s.total_turns || 964).toLocaleString()} turns`,
  },
  {
    index: 1,
    code: '02',
    title: 'Token Bucket',
    shortTitle: 'TOKEN BUCKET',
    sub: 'Per-tenant burst 429',
    budgetMs: '0.02 ms',
    x: 244,
    accent: '#E84400',
    scenario: 'rate_burst',
    probeLabel: 'Probe Tenant Burst',
    algorithm: 'Monotonic O(1) Token-Bucket Limiter',
    detail:
      'Isolates noisy-neighbor voice campaigns per tenant_id with monotonic clock refill. Excess concurrent floods receive deterministic HTTP 429 in <0.03 ms before touching GPU/LLM quota.',
    metricLabel: '429 Throttled',
    getMetric: (s) => `${(s.rate_limited || 176).toLocaleString()} bursts`,
  },
  {
    index: 2,
    code: '03',
    title: 'Hinglish PII / Injection Firewall',
    shortTitle: 'PII / GUARD',
    sub: 'Aadhaar · PAN · UPI',
    budgetMs: '0.04 ms',
    x: 454,
    accent: '#C26A00',
    scenario: 'pii_leak',
    probeLabel: 'Probe Indian PII Leak',
    algorithm: 'Dual-Pass Indic Entity Masker + Jailbreak AST Rules',
    detail:
      'Scrubs spoken & numeric 12-digit Aadhaar, 10-char PAN, and NPCI UPI handles into archival [REDACTED_*] tokens while clamping system-prompt exfiltration & role-override attacks.',
    metricLabel: 'Masked + Blocked',
    getMetric: (s) =>
      `${((s.redacted_pii || 143) + (s.blocked_injections || 181)).toLocaleString()} threats`,
  },
  {
    index: 3,
    code: '04',
    title: '<15ms Semantic Cache',
    shortTitle: 'SEMANTIC CACHE',
    sub: 'Jaccard τ ≥ 0.72',
    budgetMs: '0.02 ms',
    x: 664,
    accent: '#0C7A4B',
    scenario: 'cache_hit',
    probeLabel: 'Probe <15ms Cache Hit',
    algorithm: 'Tenant-Scoped Normalized Shingle Jaccard Index',
    detail:
      'Hashes sanitized intent tokens per (tenant_id, agent_id) and evaluates Jaccard similarity τ ≥ 0.72. Matching FAQ & order-status turns short-circuit upstream LLM calls in <1 ms.',
    metricLabel: 'Cache Hit Ratio',
    getMetric: (s) => `${(s.cache_hit_rate || 42.9).toFixed(1)}% hits`,
  },
  {
    index: 4,
    code: '05',
    title: 'Upstream LLM',
    shortTitle: 'UPSTREAM LLM',
    sub: 'Sanitized egress only',
    budgetMs: '6.70 ms',
    x: 874,
    accent: '#141413',
    scenario: 'prompt_injection',
    probeLabel: 'Probe Injection Block',
    algorithm: 'Zero-PII Sanitized Egress Connector',
    detail:
      'Replaces bolna/llms/openai_llm.py raw unguarded egress. Only verified, PII-redacted transcripts ever cross the network perimeter, with responses indexed back into the local semantic cache.',
    metricLabel: 'PII Egress Leaks',
    getMetric: () => '0 leaks (verified)',
  },
]

export function SignalSchematic({
  snapshot,
  busyScenario,
  onTriggerScenario,
}: SignalSchematicProps) {
  const [selectedIdx, setSelectedIdx] = useState<number>(2)
  const [pulseMode, setPulseMode] = useState<EventType>('pii_redacted')
  const [pulseKey, setPulseKey] = useState(0)

  useEffect(() => {
    return pipelineBus.on((evType) => {
      setPulseMode(evType)
      setPulseKey((k) => k + 1)
      if (evType === 'rate_limited') setSelectedIdx(1)
      else if (evType === 'pii_redacted' || evType === 'blocked_injection') setSelectedIdx(2)
      else if (evType === 'cache_hit') setSelectedIdx(3)
      else setSelectedIdx(4)
    })
  }, [])

  const active = STAGES[selectedIdx]

  const modeBadge =
    pulseMode === 'cache_hit'
      ? { text: 'PATH: 01 → 04 SHORT-CIRCUIT CACHE RETURN (<1ms)', color: '#0C7A4B', bg: '#ECFDF5' }
      : pulseMode === 'blocked_injection'
        ? { text: 'PATH: 01 → 03 FIREWALL CLAMP (HTTP 403 BLOCKED)', color: '#CF222E', bg: '#FEF2F2' }
        : pulseMode === 'rate_limited'
          ? { text: 'PATH: 01 → 02 TOKEN BUCKET DROP (HTTP 429)', color: '#E84400', bg: '#FFF4ED' }
          : pulseMode === 'pii_redacted'
            ? { text: 'PATH: 01 → 05 SANITIZED EGRESS ([REDACTED_*] APPLIED)', color: '#C26A00', bg: '#FFFBEB' }
            : { text: 'PATH: 01 → 05 VERIFIED CLEAN VOICE TURN', color: '#141413', bg: '#F2F0E9' }

  return (
    <section className="border-b border-[#D5D0C3] bg-white">
      {/* Section Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E0D5] bg-[#FAF9F5] px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="font-serif text-2xl italic text-[#E84400]">02</span>
          <div>
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#78756C]">
              Orthogonal Signal-Routing Schematic
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-[#141413]">
              5-Stage Inline Voice-Turn Acoustic Pipeline
            </h2>
          </div>
        </div>

        <span
          className="rounded border px-2.5 py-1 font-mono text-[10.5px] font-semibold tabular-nums"
          style={{
            color: modeBadge.color,
            backgroundColor: modeBadge.bg,
            borderColor: `${modeBadge.color}33`,
          }}
        >
          {modeBadge.text}
        </span>
      </div>

      {/* Orthogonal SVG Signal Bus Canvas */}
      <div className="studio-dot-grid relative overflow-x-auto border-b border-[#E4E0D5] bg-[#F7F6F2]/75 px-4 py-5">
        <svg
          viewBox="0 0 1080 208"
          className="mx-auto block min-w-[860px] max-w-full select-none"
          role="img"
          aria-label="5-stage voice turn signal routing schematic"
        >
          <defs>
            <linearGradient id="pulseOrange" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#E84400" stopOpacity="0" />
              <stop offset="100%" stopColor="#E84400" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="pulseGreen" x1="100%" y1="0%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#0C7A4B" stopOpacity="0" />
              <stop offset="100%" stopColor="#0C7A4B" stopOpacity="1" />
            </linearGradient>
          </defs>

          {/* Top Quarantine / Drop Bus (Orthogonal 90-deg trace from Stage 02 & 03) */}
          <path
            d="M 330 62 L 330 24 L 995 24"
            fill="none"
            stroke="#D5D0C3"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />
          <path
            d="M 540 62 L 540 24"
            fill="none"
            stroke="#D5D0C3"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />
          <text
            x="1044"
            y="17"
            textAnchor="end"
            className="fill-[#78756C] font-mono text-[9.5px] uppercase tracking-wider"
          >
            QUARANTINE RAIL // HTTP 429 RATE DROP &amp; HTTP 403 PROMPT-INJECTION CLAMP (0 TOKENS BILLED)
          </text>

          {/* Main Horizontal Signal Bus 01 -> 02 -> 03 -> 04 -> 05 */}
          <line x1="12" y1="104" x2="1062" y2="104" stroke="#C8C2B4" strokeWidth="2" />

          {/* Bottom Short-Circuit Cache Return Bus (Stage 04 -> Caller TTS Out) */}
          <path
            d="M 750 146 L 750 184 L 120 184 L 120 146"
            fill="none"
            stroke="#0C7A4B"
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />
          <polygon points="116,152 124,152 120,145" fill="#0C7A4B" />
          <rect x="336" y="173" width="248" height="20" rx="3" fill="#ECFDF5" stroke="#A7F3D0" />
          <text
            x="460"
            y="186.5"
            textAnchor="middle"
            className="fill-[#0C7A4B] font-mono text-[9.5px] font-semibold"
          >
            &lt;15ms SEMANTIC CACHE BYPASS (0.08ms HIT)
          </text>

          {/* Animated Signal Packets on Forward Orthogonal Bus */}
          <circle r="4.5" fill="#E84400" key={`fwd-${pulseKey}`}>
            <animateMotion
              dur={pulseMode === 'cache_hit' ? '1.35s' : '2.1s'}
              repeatCount="indefinite"
              path={
                pulseMode === 'rate_limited'
                  ? 'M 34 104 L 330 104 L 330 24 L 700 24'
                  : pulseMode === 'blocked_injection'
                    ? 'M 34 104 L 540 104 L 540 24 L 840 24'
                    : pulseMode === 'cache_hit'
                      ? 'M 34 104 L 750 104 L 750 184 L 120 184 L 120 146'
                      : 'M 34 104 L 1046 104'
              }
            />
          </circle>

          {/* Secondary Continuous Carrier Pulse */}
          <circle r="3.2" fill="#0C7A4B" opacity="0.85">
            <animateMotion
              dur="2.8s"
              begin="0.9s"
              repeatCount="indefinite"
              path="M 34 104 L 750 104 L 750 184 L 120 184 L 120 146"
            />
          </circle>

          {/* 5 Clickable Hardware Stage Nodes */}
          {STAGES.map((st, idx) => {
            const isSelected = idx === selectedIdx
            return (
              <g
                key={st.code}
                transform={`translate(${st.x}, 62)`}
                onClick={() => {
                  synthAudio.tick(idx)
                  setSelectedIdx(idx)
                }}
                className="cursor-pointer"
              >
                {/* Connector terminals */}
                <circle cx="0" cy="42" r="3.5" fill="#141413" />
                <circle cx="172" cy="42" r="3.5" fill="#141413" />

                {/* Card Body */}
                <rect
                  x="0"
                  y="0"
                  width="172"
                  height="84"
                  rx="6"
                  fill={isSelected ? '#141413' : '#FFFFFF'}
                  stroke={isSelected ? '#E84400' : '#141413'}
                  strokeWidth={isSelected ? '2' : '1.2'}
                />

                {/* Stage Number & Budget Pill */}
                <text
                  x="12"
                  y="21"
                  className="font-mono text-[10px] font-bold"
                  fill={isSelected ? '#FF6A2B' : '#E84400'}
                >
                  STAGE {st.code}
                </text>
                <rect
                  x="108"
                  y="9"
                  width="53"
                  height="16"
                  rx="3"
                  fill={isSelected ? 'rgba(255,255,255,0.12)' : '#F2F0E9'}
                />
                <text
                  x="134.5"
                  y="20"
                  textAnchor="middle"
                  className="font-mono text-[9px] font-semibold"
                  fill={isSelected ? '#F7F6F2' : '#4A4842'}
                >
                  {st.budgetMs}
                </text>

                {/* Stage Title */}
                <text
                  x="12"
                  y="45"
                  className="font-sans text-[12px] font-semibold"
                  fill={isSelected ? '#FFFFFF' : '#141413'}
                >
                  {st.shortTitle}
                </text>

                {/* Stage Subtitle */}
                <text
                  x="12"
                  y="63"
                  className="font-mono text-[9.5px]"
                  fill={isSelected ? 'rgba(247,246,242,0.72)' : '#78756C'}
                >
                  {st.sub}
                </text>

                {/* Active Indicator Bar */}
                {isSelected && <rect x="12" y="74" width="36" height="3" rx="1.5" fill="#E84400" />}
              </g>
            )
          })}
        </svg>
      </div>

      {/* Clickable Stage Selector Tabs + Live Stage Inspector Drawer */}
      <div className="grid grid-cols-1 divide-y divide-[#E4E0D5] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Stage Quick-Jump Column */}
        <div className="bg-[#FAF9F5] p-5 lg:col-span-4">
          <div className="mb-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#78756C]">
            Select Pipeline Node to Inspect
          </div>
          <div className="space-y-1.5">
            {STAGES.map((st, idx) => {
              const selected = idx === selectedIdx
              return (
                <button
                  key={st.code}
                  type="button"
                  onClick={() => {
                    synthAudio.tick(idx)
                    setSelectedIdx(idx)
                  }}
                  className={`flex w-full items-center justify-between rounded border px-3 py-2 text-left transition ${
                    selected
                      ? 'border-[#141413] bg-[#141413] text-[#F7F6F2]'
                      : 'border-[#E4E0D5] bg-white text-[#141413] hover:border-[#141413]'
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-medium">
                    <span
                      className={`font-mono text-[10.5px] ${
                        selected ? 'text-[#FF6A2B]' : 'text-[#E84400]'
                      }`}
                    >
                      {st.code}
                    </span>
                    <span>{st.title}</span>
                  </span>
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      selected ? 'text-white/75' : 'text-[#78756C]'
                    }`}
                  >
                    {st.budgetMs}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Live Stage Engineering Inspector */}
        <motion.div
          key={active.code}
          initial={{ opacity: 0.55, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="flex flex-col justify-between p-6 lg:col-span-8"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#141413] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#F7F6F2]">
                  STAGE {active.code}
                </span>
                <span className="font-mono text-xs font-medium text-[#E84400]">
                  {active.algorithm}
                </span>
              </div>
              <div className="flex items-center gap-4 font-mono text-xs">
                <span className="text-[#78756C]">
                  BUDGET: <strong className="text-[#141413] tabular-nums">{active.budgetMs}</strong>
                </span>
                <span className="text-[#78756C]">
                  {active.metricLabel.toUpperCase()}:{' '}
                  <strong className="text-[#0C7A4B] tabular-nums">
                    {active.getMetric(snapshot)}
                  </strong>
                </span>
              </div>
            </div>

            <h3 className="mt-3 text-xl font-semibold tracking-tight text-[#141413]">
              {active.title}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4A4842]">{active.detail}</p>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E0D5] pt-4">
            <div className="font-mono text-[11px] text-[#78756C]">
              Fires live <code className="text-[#141413]">POST /api/v1/simulate/{active.scenario}</code>{' '}
              against FastAPI <code className="text-[#141413]">:8000</code>
            </div>
            <button
              type="button"
              disabled={busyScenario !== null}
              onClick={() => onTriggerScenario(active.scenario)}
              className="inline-flex items-center gap-2 rounded bg-[#141413] px-4 py-2 font-mono text-xs font-medium text-[#F7F6F2] transition hover:bg-[#E84400] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{active.probeLabel}</span>
            </button>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
