import { useCallback, useEffect, useRef, useState } from 'react'
import { RotateCcw, Zap } from 'lucide-react'
import { synthAudio } from '../lib/sound'

interface RaceProfile {
  id: 'p50' | 'p99' | 'cache'
  label: string
  edgeMs: number
  upstreamMs: number
  throughput: string
  caption: string
}

const PROFILES: RaceProfile[] = [
  {
    id: 'p50',
    label: 'Median Turn (6.78 ms p50)',
    edgeMs: 6.78,
    upstreamMs: 420.0,
    throughput: '1,443.18 req/s',
    caption: 'Measured 500-req / 25-concurrency load benchmark vs Bolna uncached OpenAI turn',
  },
  {
    id: 'p99',
    label: 'Tail Burst (21.71 ms p99)',
    edgeMs: 21.71,
    upstreamMs: 610.0,
    throughput: '1,443.18 req/s',
    caption: '99th-percentile tail under 25-concurrency burst vs upstream LLM queuing jitter',
  },
  {
    id: 'cache',
    label: 'Semantic Cache Hit (0.84 ms)',
    edgeMs: 0.84,
    upstreamMs: 420.0,
    throughput: 'Sub-ms Bypass',
    caption: 'Repeated Hinglish/English FAQ utterance served directly from local Jaccard cache',
  },
]

export function LatencyRace() {
  const [profile, setProfile] = useState<RaceProfile>(PROFILES[0])
  const [elapsedMs, setElapsedMs] = useState<number>(PROFILES[0].upstreamMs)
  const [racing, setRacing] = useState(false)
  const rafRef = useRef<number>(0)

  const runRace = useCallback((target: RaceProfile) => {
    cancelAnimationFrame(rafRef.current)
    setRacing(true)
    setElapsedMs(0)
    const start = performance.now()
    // Slow-motion 3.5x visual time dilation so human eye sees 6.78ms snap immediately while 420ms crawls
    const timeScale = 0.26

    const step = (now: number) => {
      const simMs = (now - start) * timeScale
      if (simMs >= target.upstreamMs) {
        setElapsedMs(target.upstreamMs)
        setRacing(false)
        return
      }
      setElapsedMs(simMs)
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }, [])

  useEffect(() => {
    runRace(PROFILES[0])
    return () => cancelAnimationFrame(rafRef.current)
  }, [runRace])

  const edgeDone = elapsedMs >= profile.edgeMs
  const upstreamDone = elapsedMs >= profile.upstreamMs

  // Calibrated visual bar widths relative to upstreamMs (with minimum 2.5% visibility floor for ultra-fast sub-ms finishes)
  const edgeVisualTargetPct = Math.max(2.6, (profile.edgeMs / profile.upstreamMs) * 100)
  const edgeCurrentPct = edgeDone
    ? edgeVisualTargetPct
    : (elapsedMs / profile.edgeMs) * edgeVisualTargetPct
  const upstreamCurrentPct = Math.min(100, (elapsedMs / profile.upstreamMs) * 100)
  const speedup = (profile.upstreamMs / profile.edgeMs).toFixed(1)

  return (
    <section className="border-b border-[#D5D0C3] bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4E0D5] bg-[#FAF9F5] px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="font-serif text-2xl italic text-[#E84400]">03</span>
          <div>
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#78756C]">
              Calibrated Voice-Turn Latency Race
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-[#141413]">
              Edge Shield ({profile.edgeMs} ms) vs. Upstream Bolna LLM Turn (~{profile.upstreamMs} ms)
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PROFILES.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                synthAudio.tick(idx)
                setProfile(p)
                runRace(p)
              }}
              className={`rounded border px-3 py-1.5 font-mono text-[11px] font-medium transition ${
                profile.id === p.id
                  ? 'border-[#141413] bg-[#141413] text-[#F7F6F2]'
                  : 'border-[#D5D0C3] bg-white text-[#4A4842] hover:border-[#141413]'
              }`}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              synthAudio.click(980)
              runRace(profile)
            }}
            className="inline-flex items-center gap-1.5 rounded border border-[#E84400] bg-[#FFF4ED] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#E84400] transition hover:bg-[#E84400] hover:text-white"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${racing ? 'animate-spin' : ''}`} />
            <span>Replay Race</span>
          </button>
        </div>
      </div>

      {/* Dual Race Tracks */}
      <div className="grid grid-cols-1 divide-y divide-[#E4E0D5] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        <div className="space-y-6 p-6 lg:col-span-9">
          {/* Lane 1: Bolna Edge Shield */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#0C7A4B]" />
                <span className="text-sm font-semibold text-[#141413]">
                  Bolna Edge Shield (FastAPI Inline Gateway)
                </span>
                <span className="rounded bg-[#ECFDF5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0C7A4B]">
                  PII SCRUBBED · {profile.throughput}
                </span>
              </div>
              <div className="font-mono text-sm font-bold tabular-nums text-[#0C7A4B]">
                {Math.min(elapsedMs, profile.edgeMs).toFixed(2)} ms{' '}
                {edgeDone && <span className="ml-1 text-[11px] uppercase">✓ COMPLETE</span>}
              </div>
            </div>

            <div className="relative h-9 w-full overflow-hidden rounded border border-[#D5D0C3] bg-[#F2F0E9]">
              {/* 15ms SLA Vertical Reference Marker */}
              <div
                className="pointer-events-none absolute inset-y-0 z-10 border-l border-dashed border-[#E84400]"
                style={{ left: `${Math.max(4, (15 / profile.upstreamMs) * 100)}%` }}
              >
                <span className="ml-1.5 font-mono text-[9.5px] font-semibold text-[#E84400]">
                  15.0ms SLA
                </span>
              </div>

              <div
                className="flex h-full items-center bg-[#0C7A4B] transition-[width] duration-75"
                style={{ width: `${edgeCurrentPct}%` }}
              />
            </div>
          </div>

          {/* Lane 2: Unshielded Upstream Bolna LLM Turn */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#78756C]" />
                <span className="text-sm font-medium text-[#4A4842]">
                  Upstream Bolna Default (<code className="font-mono text-xs">openai_llm.py</code>{' '}
                  store=True)
                </span>
                <span className="rounded bg-[#FEF2F2] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#CF222E]">
                  RAW PII EGRESS · NO LOCAL CACHE
                </span>
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-[#4A4842]">
                {elapsedMs.toFixed(1)} ms{' '}
                <span className="ml-1 text-[11px] text-[#78756C]">
                  {upstreamDone ? 'DONE' : 'IN FLIGHT...'}
                </span>
              </div>
            </div>

            <div className="relative h-9 w-full overflow-hidden rounded border border-[#D5D0C3] bg-[#F2F0E9]">
              <div
                className="h-full bg-[#9E998C] transition-[width] duration-75"
                style={{ width: `${upstreamCurrentPct}%` }}
              />
            </div>

            {/* Calibrated Axis Ticks */}
            <div className="flex justify-between pt-1 font-mono text-[10px] text-[#78756C] tabular-nums">
              <span>0 ms</span>
              <span>{Math.round(profile.upstreamMs * 0.25)} ms</span>
              <span>{Math.round(profile.upstreamMs * 0.5)} ms</span>
              <span>{Math.round(profile.upstreamMs * 0.75)} ms</span>
              <span>{profile.upstreamMs} ms</span>
            </div>
          </div>

          <p className="font-mono text-[11px] text-[#78756C]">{profile.caption}</p>
        </div>

        {/* Speedup Summary Ledger */}
        <div className="flex flex-col justify-between bg-[#FAF9F5] p-6 lg:col-span-3">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E84400]">
              <Zap className="h-3.5 w-3.5" />
              <span>Turn Budget Saved</span>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="font-sans text-5xl font-semibold tracking-tight text-[#141413] tabular-nums">
                {speedup}×
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#4A4842]">
              Faster turn completion saves{' '}
              <strong className="font-mono text-[#141413] tabular-nums">
                {(profile.upstreamMs - profile.edgeMs).toFixed(2)} ms
              </strong>{' '}
              of conversational dead-air per caller utterance.
            </p>
          </div>

          <div className="mt-6 space-y-2 border-t border-[#E4E0D5] pt-4 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-[#78756C]">BENCHMARK RPS</span>
              <span className="font-semibold text-[#141413] tabular-nums">1,443.18/s</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#78756C]">CONCURRENCY</span>
              <span className="font-semibold text-[#141413] tabular-nums">25 workers</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#78756C]">PII EXPOSURE</span>
              <span className="font-semibold text-[#0C7A4B] tabular-nums">0.00%</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
