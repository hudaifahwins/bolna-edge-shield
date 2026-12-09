import { Fragment, useState } from 'react'
import type { InspectorData } from '../types'

interface InspectorProps {
  data: InspectorData | null
}

function renderWithRedactions(text: string) {
  const parts = text.split(/(\[REDACTED_[A-Z0-9_]+\])/g)
  return parts.map((part, idx) =>
    /^\[REDACTED_[A-Z0-9_]+\]$/.test(part) ? (
      <span key={idx} className="redacted-chip mx-0.5">
        {part}
      </span>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  )
}

export function Inspector({ data }: InspectorProps) {
  const [view, setView] = useState<'transcript' | 'json'>('transcript')

  if (!data) {
    return (
      <div className="sheet flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2">
          <span className="micro-label !text-[var(--ink-1)]">Call Transcript &amp; Redaction Workbench</span>
          <span className="font-mono text-[10px] text-[var(--ink-3)]">NO SELECTION</span>
        </div>
        <div className="mm-grid flex flex-1 flex-col items-center justify-center p-6 text-center">
          <p className="font-mono text-xs text-[var(--ink-2)]">
            Depress keys <span className="keycap">1</span>–<span className="keycap">5</span> or send a live ASR turn
          </p>
          <p className="mt-1 font-mono text-[10.5px] text-[var(--ink-3)]">
            Inspects raw caller utterance, archival redaction chips, rule stamps &amp; sub-ms waterfall.
          </p>
        </div>
      </div>
    )
  }

  if (data.kind === 'burst') {
    const { response } = data
    return (
      <div className="sheet flex h-full flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2">
          <div className="flex items-center gap-2">
            <span className="led" style={{ background: 'var(--sig-orange)' }} />
            <span className="micro-label !text-[var(--ink-1)]">Token-Bucket Burst Trace</span>
          </div>
          <span className="font-mono text-[10px] text-[var(--ink-2)]">{response.tenant_id}</span>
        </div>
        <div className="scroll-clean flex-1 divide-y divide-[var(--rule)] overflow-y-auto">
          {response.results.map((r, i) => {
            const limited = r.http_status === 429
            return (
              <div key={r.turn_id} className="flex items-center justify-between px-3.5 py-2.5 font-mono text-[11px]">
                <span className="text-[var(--ink-2)]">
                  REQ #{i + 1} · <span className="text-[var(--ink-1)]">{r.turn_id.slice(0, 14)}</span>
                </span>
                <span
                  className="rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    color: limited ? 'var(--sig-red)' : 'var(--sig-green)',
                    borderColor: limited ? 'var(--sig-red)' : 'var(--sig-green)',
                  }}
                >
                  HTTP {r.http_status} · {r.status.toUpperCase()}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const { response, ingress } = data
  const { security, timing } = response
  const total = Math.max(timing.total_ms, 0.01)

  const stages = [
    { label: 'RATE', ms: timing.rate_limit_ms, color: 'var(--ink-2)' },
    { label: 'GUARD', ms: timing.security_ms, color: 'var(--sig-amber)' },
    { label: 'CACHE', ms: timing.cache_lookup_ms, color: 'var(--sig-green)' },
    { label: 'LLM', ms: timing.inference_ms, color: 'var(--sig-blue)' },
  ]
  let offset = 0

  return (
    <div className="sheet flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span
            className="led"
            style={{
              background: security.blocked
                ? 'var(--sig-red)'
                : security.pii_redacted
                  ? 'var(--sig-amber)'
                  : response.cache_hit
                    ? 'var(--sig-green)'
                    : 'var(--ink-1)',
            }}
          />
          <span className="micro-label !text-[var(--ink-1)]">Call Transcript &amp; Waterfall</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[10.5px] font-medium tabular-nums text-[var(--ink-1)]">
            {timing.total_ms.toFixed(2)} ms
          </span>
          <div className="well flex items-center gap-0.5 p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setView('transcript')}
              className={`rounded-sm px-1.5 py-0.5 ${view === 'transcript' ? 'bg-[var(--bg-sheet)] font-semibold text-[var(--ink-1)]' : 'text-[var(--ink-3)]'}`}
            >
              TRACE
            </button>
            <button
              type="button"
              onClick={() => setView('json')}
              className={`rounded-sm px-1.5 py-0.5 ${view === 'json' ? 'bg-[var(--bg-sheet)] font-semibold text-[var(--ink-1)]' : 'text-[var(--ink-3)]'}`}
            >
              JSON
            </button>
          </div>
        </div>
      </div>

      {view === 'json' ? (
        <pre className="well scroll-clean m-3 flex-1 overflow-auto p-3 font-mono text-[10.5px] leading-relaxed text-[var(--ink-1)]">
          {JSON.stringify(response, null, 2)}
        </pre>
      ) : (
        <div className="scroll-clean flex-1 space-y-2.5 overflow-y-auto p-3">
          {/* Caller Utterance -> Sanitized Payload */}
          <div className="well overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--rule)] px-3 py-1.5 font-mono text-[10px] text-[var(--ink-3)]">
              <span>CALLER ASR → EDGE SANITIZED</span>
              <span>{response.call_id}</span>
            </div>
            <div className="divide-y divide-[var(--rule)] bg-[var(--bg-sheet)] px-3 py-2 font-mono text-[11px] leading-relaxed">
              <div className="pb-2 text-[var(--ink-2)]">
                <span className="mr-2 text-[10px] font-semibold text-[var(--ink-3)]">RAW</span>
                {ingress}
              </div>
              <div className="pt-2 text-[var(--ink-1)]">
                <span className="mr-2 text-[10px] font-semibold" style={{ color: security.blocked ? 'var(--sig-red)' : 'var(--sig-green)' }}>
                  OUT
                </span>
                {renderWithRedactions(security.sanitized_transcript)}
              </div>
            </div>
            {(security.redacted_entities.length > 0 || security.injection_rules_triggered.length > 0 || response.cache_similarity !== null) && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--rule)] px-3 py-1.5 font-mono text-[10px]">
                {security.redacted_entities.map((e) => (
                  <span key={e} className="rounded-sm border border-[var(--sig-amber)] px-1.5 py-0.5 font-medium" style={{ color: 'var(--sig-amber)' }}>
                    MASKED: {e}
                  </span>
                ))}
                {security.injection_rules_triggered.map((r) => (
                  <span key={r} className="rounded-sm border border-[var(--sig-red)] px-1.5 py-0.5 font-semibold" style={{ color: 'var(--sig-red)' }}>
                    INTERCEPTED: {r}
                  </span>
                ))}
                {response.cache_similarity !== null && (
                  <span className="rounded-sm border border-[var(--sig-green)] px-1.5 py-0.5 font-medium" style={{ color: 'var(--sig-green)' }}>
                    CACHE SIM {(response.cache_similarity * 100).toFixed(0)}%
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Agent Reply */}
          <div className="well px-3 py-2">
            <div className="micro-label mb-1">Edge / Agent Response</div>
            <p className="text-xs leading-relaxed text-[var(--ink-1)]">{response.response_text}</p>
          </div>

          {/* Calibrated Waterfall */}
          <div className="well p-2.5">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--ink-3)]">
              <span>PIPELINE TIMING WATERFALL</span>
              <span className="tabular-nums text-[var(--ink-1)]">{timing.total_ms.toFixed(2)} ms</span>
            </div>
            <div className="space-y-1.5 font-mono text-[10px]">
              {stages.map((st) => {
                const leftPct = (offset / total) * 100
                const widthPct = Math.max((st.ms / total) * 100, st.ms > 0 ? 2 : 0)
                offset += st.ms
                return (
                  <div key={st.label} className="grid grid-cols-[54px_1fr_54px] items-center gap-2">
                    <span className="text-[var(--ink-2)]">{st.label}</span>
                    <div className="relative h-2 w-full rounded-xs bg-[var(--bg-sheet)] border border-[var(--rule)]">
                      <div
                        className="absolute top-0 h-full"
                        style={{
                          left: `${Math.min(leftPct, 98)}%`,
                          width: `${Math.min(widthPct, 100 - leftPct)}%`,
                          background: st.color,
                        }}
                      />
                    </div>
                    <span className="text-right tabular-nums text-[var(--ink-1)]">{st.ms.toFixed(2)}ms</span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
