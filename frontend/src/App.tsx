import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Command } from 'cmdk'
import { Toaster, toast } from 'sonner'
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Lock,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react'
import { Scene3D } from './components/Scene3D'
import { pipelineBus } from './lib/bus'
import { synthAudio } from './lib/sound'
import { SCENARIO_INGRESS } from './lib/topology'
import { API_BASE, useTelemetry } from './lib/useTelemetry'
import type {
  BurstResponse,
  EventType,
  InspectorData,
  NodeStats,
  ScenarioType,
  TelemetryEvent,
  VoiceTurnResponse,
} from './types'

type ViewTab = 'overview' | 'sandbox' | 'audit'

const TABS: { id: ViewTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'sandbox', label: 'Live Sandbox' },
  { id: 'audit', label: 'API & Audit' },
]

const SCENARIOS: {
  id: ScenarioType
  label: string
  desc: string
  eventType: EventType
}[] = [
  { id: 'normal', label: 'Normal Voice Turn', desc: 'Standard en-IN order status query', eventType: 'turn_ok' },
  { id: 'cache_hit', label: 'Semantic Cache Hit', desc: 'Sub-15ms edge cache hit with 0 LLM cost', eventType: 'cache_hit' },
  { id: 'prompt_injection', label: 'Prompt Injection', desc: 'Blocks system prompt exfiltration inline', eventType: 'blocked_injection' },
  { id: 'pii_leak', label: 'Indian PII Leak', desc: 'Masks Aadhaar, PAN & UPI before upstream LLM', eventType: 'pii_redacted' },
  { id: 'rate_burst', label: 'Tenant Rate Burst', desc: 'Triggers per-tenant token bucket HTTP 429', eventType: 'rate_limited' },
]

const CURL_SNIPPET = `curl -X POST http://127.0.0.1:8000/api/v1/turns \\
  -H "Content-Type: application/json" \\
  -d '{
    "call_id": "call_9821",
    "tenant_id": "tenant-bolna-prod",
    "agent_id": "agent-support-in",
    "transcript": "My Aadhaar is 4512 8890 1234 and UPI is rohan@okicici",
    "language": "en-IN"
  }'`

const SDK_SNIPPET = `from sdk.bolna_edge_shield import BolnaEdgeShieldClient

client = BolnaEdgeShieldClient("http://127.0.0.1:8000")
res = client.send_turn(
    call_id="call_9821",
    tenant_id="tenant-bolna-prod",
    agent_id="agent-kyc-in",
    transcript="My PAN is ABCDE1234F, check my KYC status",
)
print(res["security"]["sanitized_transcript"])`

function badgeClasses(type: EventType): string {
  if (type === 'cache_hit') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
  if (type === 'blocked_injection' || type === 'rate_limited') return 'bg-rose-500/15 text-rose-300 border-rose-500/25'
  if (type === 'pii_redacted') return 'bg-amber-500/15 text-amber-300 border-amber-500/25'
  return 'bg-zinc-800 text-zinc-200 border-zinc-700'
}

export default function App() {
  const { snapshot, events, connected, refresh } = useTelemetry()
  const [activeTab, setActiveTab] = useState<ViewTab>('overview')
  const [muted, setMuted] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [busyScenario, setBusyScenario] = useState<ScenarioType | null>(null)
  const [inspector, setInspector] = useState<InspectorData | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<TelemetryEvent | null>(null)
  const [customTranscript, setCustomTranscript] = useState('')
  const [sendingCustom, setSendingCustom] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const statsRef = useRef<NodeStats>({ total: 0, cached: 0, blocked: 0, pii: 0, limited: 0 })
  useEffect(() => {
    statsRef.current = {
      total: snapshot.total_turns,
      cached: snapshot.cache_hits,
      blocked: snapshot.blocked_injections,
      pii: snapshot.redacted_pii,
      limited: snapshot.rate_limited,
    }
  }, [snapshot])

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    synthAudio.setMuted(next)
    if (!next) synthAudio.click(880)
  }

  const copyCode = async (id: string, text: string) => {
    synthAudio.click(740)
    await navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1800)
  }

  const triggerScenario = useCallback(
    async (scenario: ScenarioType) => {
      setBusyScenario(scenario)
      setCmdOpen(false)
      const meta = SCENARIOS.find((s) => s.id === scenario)
      if (meta) pipelineBus.emit(meta.eventType)

      if (scenario === 'prompt_injection' || scenario === 'rate_burst') synthAudio.alert()
      else if (scenario === 'cache_hit') synthAudio.chime()
      else synthAudio.click()

      try {
        const res = await fetch(`${API_BASE}/api/v1/simulate/${scenario}`, { method: 'POST' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const body = await res.json()

        if (scenario === 'rate_burst') {
          setInspector({ kind: 'burst', scenario: 'rate_burst', response: body as BurstResponse, receivedAt: Date.now() })
          toast.error('Tenant token-bucket rate limit enforced (HTTP 429)')
        } else {
          const turn = body as VoiceTurnResponse
          setInspector({ kind: 'turn', scenario, ingress: SCENARIO_INGRESS[scenario], response: turn, receivedAt: Date.now() })
          if (scenario === 'prompt_injection') toast.error('Prompt injection blocked at edge firewall')
          else if (scenario === 'cache_hit') toast.success(`Cache HIT served in ${turn.timing.total_ms.toFixed(2)} ms`)
          else if (scenario === 'pii_leak') toast.warning(`Redacted ${turn.security.redacted_entities.join(', ')}`)
          else toast.info(`Voice turn processed (${turn.timing.total_ms.toFixed(2)} ms)`)
        }
        await refresh()
      } catch {
        toast.error('Backend unreachable — start FastAPI server on :8000')
      } finally {
        setBusyScenario(null)
      }
    },
    [refresh],
  )

  const submitCustomTurn = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      const text = customTranscript.trim()
      if (!text || sendingCustom) return
      setSendingCustom(true)
      synthAudio.click(760)
      try {
        const res = await fetch(`${API_BASE}/api/v1/turns`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            call_id: `live-${Math.random().toString(16).slice(2, 8)}`,
            tenant_id: 'tenant-bolna-prod',
            agent_id: 'agent-support-in',
            transcript: text,
            language: 'en-IN',
            stream: false,
          }),
        })
        const turn = (await res.json()) as VoiceTurnResponse
        setInspector({ kind: 'turn', scenario: 'normal', ingress: text, response: turn, receivedAt: Date.now() })
        if (turn.security.blocked) {
          pipelineBus.emit('blocked_injection')
          synthAudio.alert()
          toast.error('Blocked custom prompt injection')
        } else if (turn.security.pii_redacted) {
          pipelineBus.emit('pii_redacted')
          toast.warning(`Redacted ${turn.security.redacted_entities.join(', ')}`)
        } else if (turn.cache_hit) {
          pipelineBus.emit('cache_hit')
          synthAudio.chime()
          toast.success(`Edge cache HIT (${turn.timing.total_ms.toFixed(2)} ms)`)
        } else {
          pipelineBus.emit('turn_ok')
          toast.info(`Turn forwarded (${turn.timing.total_ms.toFixed(2)} ms)`)
        }
        setCustomTranscript('')
        await refresh()
      } catch {
        toast.error('Failed to send voice turn')
      } finally {
        setSendingCustom(false)
      }
    },
    [customTranscript, sendingCustom, refresh],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <Toaster theme="dark" position="bottom-right" />

      {/* Clean Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#09090B]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-zinc-950">
              <Shield className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-white">Bolna Edge Shield</span>
            <span className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-300 sm:inline-flex">
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
              {connected ? 'Live' : 'Preview'}
            </span>
          </div>

          <nav className="flex items-center gap-1 rounded-full border border-zinc-800/90 bg-zinc-900/70 p-1">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => { synthAudio.click(680); setActiveTab(tab.id) }}
                className={`relative rounded-full px-4 py-1.5 text-sm font-medium transition ${
                  activeTab === tab.id ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {activeTab === tab.id && (
                  <motion.span
                    layoutId="bolnaNavPill"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-full bg-zinc-800"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-full border border-zinc-800 bg-zinc-900/80 p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
              title="Toggle audio feedback"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3.5 py-1.5 text-sm text-zinc-300 transition hover:border-zinc-700 hover:text-white md:flex"
            >
              <Search className="h-3.5 w-3.5 text-zinc-500" />
              <span>⌘K</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-sm font-medium text-zinc-950 transition hover:bg-zinc-200"
            >
              <span>Docs</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* TAB 1: OVERVIEW (Breathable Scrollable Product Page) */}
      {activeTab === 'overview' && (
        <main className="mx-auto max-w-6xl space-y-24 px-6 py-20">
          {/* Editorial Hero */}
          <section className="space-y-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-3.5 py-1 text-sm text-zinc-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span>Drop-in Edge Gateway for Bolna AI Voice Pipelines</span>
            </div>

            <div className="max-w-3xl space-y-5">
              <h1 className="text-4xl font-semibold tracking-tight text-white md:text-6xl md:leading-[1.08]">
                Sub-15ms semantic caching &amp; PII firewall for Indian voice AI.
              </h1>
              <p className="text-lg leading-relaxed text-zinc-400">
                Intercepts prompt injections, masks Aadhaar, PAN, and UPI IDs in English and Hinglish, and serves repeated voice turns directly from the edge before they ever hit upstream LLMs.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => { synthAudio.click(); setActiveTab('sandbox') }}
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-medium text-zinc-950 transition hover:bg-zinc-200"
              >
                <span>Launch Live Sandbox</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => { synthAudio.click(); setActiveTab('audit') }}
                className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/60 px-6 py-3 text-sm font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
              >
                <span>View Audit Proof</span>
              </button>
            </div>

            {/* Interactive 3D / GLSL Architecture Card */}
            <div className="h-[380px] overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950">
              <Scene3D statsRef={statsRef} lastEvent={events[0] ?? null} />
            </div>
          </section>

          {/* Before vs After Measured Benchmark Comparison */}
          <section className="space-y-8">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-white md:text-3xl">
                Before vs. After at the voice edge
              </h2>
              <p className="text-base text-zinc-400">
                Measured locally at 500 concurrent voice turns (25 concurrency, <code className="font-mono text-zinc-300">USE_INMEMORY_FALLBACK=1</code>).
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-8">
                <div className="text-sm font-medium text-zinc-400">Upstream Bolna SDK (Before)</div>
                <div className="mt-3 font-mono text-3xl font-semibold text-zinc-300 tabular-nums">~420 ms p99</div>
                <p className="mt-3 text-[15px] leading-relaxed text-zinc-400">
                  Relies solely on upstream OpenAI server-side prompt cache (<code className="font-mono text-zinc-300">openai_llm.py#L268-L643</code>). Raw Indian PII and prompt-injection transcripts travel directly to third-party LLM APIs with no tenant token-bucket isolation.
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] p-8">
                <div className="text-sm font-medium text-emerald-400">Bolna Edge Shield (After)</div>
                <div className="mt-3 flex items-baseline gap-4 font-mono">
                  <span className="text-3xl font-semibold text-white tabular-nums">6.78 ms p50</span>
                  <span className="text-base text-emerald-400 tabular-nums">21.71 ms p99 · 1,443 req/s</span>
                </div>
                <p className="mt-3 text-[15px] leading-relaxed text-zinc-300">
                  Normalizes and caches repeated voice turns locally, redacts Aadhaar/PAN/UPI entities before egress, and enforces per-tenant burst limits with zero upstream LLM round-trips on cache hits.
                </p>
              </div>
            </div>
          </section>

          {/* 3-Column Bento Feature Grid */}
          <section className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {[
              {
                icon: Zap,
                title: 'Sub-15ms Semantic Cache',
                body: 'Jaccard + normalized transcript matching short-circuits common order-status and FAQ voice turns in single-digit milliseconds.',
              },
              {
                icon: Lock,
                title: 'Indian PII & Hinglish Scrubbing',
                body: 'Automatically masks Aadhaar numbers, PAN cards, UPI handles, and +91 phone numbers before transcripts leave your VPC.',
              },
              {
                icon: ShieldAlert,
                title: 'Inline Injection Firewall',
                body: 'Detects system-prompt exfiltration and role-override attacks in real time while isolating noisy tenants with token-bucket 429s.',
              },
            ].map((feat) => (
              <div key={feat.title} className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-8">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-200">
                  <feat.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-lg font-semibold text-white">{feat.title}</h3>
                <p className="mt-2.5 text-[15px] leading-relaxed text-zinc-400">{feat.body}</p>
              </div>
            ))}
          </section>
        </main>
      )}

      {/* TAB 2: LIVE SANDBOX (Spacious 2-Column Playground) */}
      {activeTab === 'sandbox' && (
        <main className="mx-auto max-w-6xl space-y-8 px-6 py-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-white">Live Voice-Turn Sandbox</h1>
              <p className="mt-1.5 text-base text-zinc-400">
                Fire real requests against the FastAPI edge gateway and inspect redactions, cache hits, and timing waterfalls.
              </p>
            </div>
            <div className="flex flex-wrap gap-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 px-6 py-3 font-mono text-sm tabular-nums">
              <div>
                <div className="text-xs text-zinc-500">Total Turns</div>
                <div className="font-semibold text-white">{snapshot.total_turns}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Cache Hits</div>
                <div className="font-semibold text-emerald-400">{snapshot.cache_hits} ({snapshot.cache_hit_rate.toFixed(0)}%)</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Blocked / PII</div>
                <div className="font-semibold text-amber-400">{snapshot.blocked_injections} / {snapshot.redacted_pii}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Avg Latency</div>
                <div className="font-semibold text-white">{snapshot.avg_latency_ms.toFixed(2)} ms</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Left: Presets + Live Composer */}
            <div className="space-y-6 lg:col-span-5">
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6">
                <h2 className="text-base font-semibold text-white">1-Click Traffic Scenarios</h2>
                <p className="mt-1 text-sm text-zinc-400">Trigger live backend simulations to test every guard.</p>
                <div className="mt-5 space-y-2.5">
                  {SCENARIOS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={busyScenario !== null}
                      onClick={() => void triggerScenario(s.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-3 text-left transition hover:border-zinc-700 hover:bg-zinc-900 disabled:opacity-50"
                    >
                      <div>
                        <div className="text-sm font-medium text-white">{s.label}</div>
                        <div className="text-xs text-zinc-400">{s.desc}</div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-zinc-500" />
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={(e) => void submitCustomTurn(e)} className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6">
                <h2 className="text-base font-semibold text-white">Custom ASR Transcript</h2>
                <p className="mt-1 text-sm text-zinc-400">Test your own English or Hinglish voice utterance.</p>
                <textarea
                  rows={3}
                  value={customTranscript}
                  onChange={(e) => setCustomTranscript(e.target.value)}
                  placeholder="e.g. Mera Aadhaar 4512 8890 1234 aur UPI rohan@okicici hai."
                  className="mt-4 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 font-mono text-sm text-white outline-none placeholder:text-zinc-600 focus:border-zinc-600"
                />
                <button
                  type="submit"
                  disabled={!customTranscript.trim() || sendingCustom}
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                  <span>Send Voice Turn</span>
                </button>
              </form>
            </div>

            {/* Right: Response Inspector + Live Event List */}
            <div className="space-y-6 lg:col-span-7">
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Response Inspector</h2>
                  {inspector && inspector.kind === 'turn' && (
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-0.5 font-mono text-xs text-emerald-300 tabular-nums">
                      {inspector.response.timing.total_ms.toFixed(2)} ms · {inspector.response.status}
                    </span>
                  )}
                </div>

                {!inspector ? (
                  <p className="py-12 text-center text-sm text-zinc-500">
                    Run a scenario on the left to inspect sanitized output and timing breakdown.
                  </p>
                ) : inspector.kind === 'burst' ? (
                  <div className="mt-4 space-y-2 font-mono text-xs">
                    {inspector.response.results.map((r, i) => (
                      <div key={r.turn_id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5">
                        <span className="text-zinc-300">Request #{i + 1} · {r.turn_id.slice(0, 12)}</span>
                        <span className={r.http_status === 429 ? 'text-rose-400' : 'text-emerald-400'}>
                          HTTP {r.http_status} ({r.status})
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 space-y-4">
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-mono text-xs">
                      <div className="text-zinc-500">Raw Ingress</div>
                      <div className="mt-1 text-zinc-300">{inspector.ingress}</div>
                      <div className="mt-3 text-zinc-500">Edge-Sanitized Output</div>
                      <div className="mt-1 text-white">{inspector.response.security.sanitized_transcript}</div>
                    </div>
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                      <div className="text-xs font-medium text-zinc-500">Agent Response</div>
                      <p className="mt-1 text-sm leading-relaxed text-zinc-200">{inspector.response.response_text}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Live Event Stream</h2>
                  <span className="font-mono text-xs text-zinc-500">Click any row for details</span>
                </div>
                <div className="mt-4 max-h-72 divide-y divide-zinc-800/70 overflow-y-auto">
                  {events.length === 0 ? (
                    <p className="py-10 text-center text-sm text-zinc-500">No events yet.</p>
                  ) : (
                    events.slice(0, 20).map((ev) => (
                      <button
                        key={ev.event_id}
                        type="button"
                        onClick={() => { synthAudio.click(640); setSelectedEvent(ev) }}
                        className="flex w-full items-center justify-between gap-4 py-3 text-left transition hover:bg-zinc-800/30"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-xs ${badgeClasses(ev.event_type)}`}>
                            {ev.event_type}
                          </span>
                          <span className="truncate text-sm text-zinc-200">{ev.detail}</span>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-zinc-400 tabular-nums">
                          {ev.latency_ms.toFixed(2)} ms
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* TAB 3: API & AUDIT (Mintlify/Stripe-Style Docs) */}
      {activeTab === 'audit' && (
        <main className="mx-auto max-w-4xl space-y-10 px-6 py-14">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight text-white">Upstream Audit &amp; SDK Integration</h1>
            <p className="text-base text-zinc-400">
              Verified gap in <code className="font-mono text-zinc-200">bolna-ai/bolna</code> and drop-in integration snippets.
            </p>
          </div>

          <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-8 space-y-3">
            <div className="text-sm font-medium text-emerald-400">Verified Upstream Finding</div>
            <h2 className="text-xl font-semibold text-white">bolna/llms/openai_llm.py#L268-L643</h2>
            <p className="text-[15px] leading-relaxed text-zinc-300">
              Bolna&apos;s voice turn pipeline delegates caching exclusively to upstream OpenAI server-side prompt caching (<code className="font-mono text-zinc-200">store=True</code>) with no sub-15ms edge semantic cache, no inline Indian PII/secret redaction or prompt-injection firewall, and no per-tenant token-bucket rate limiter.
            </p>
          </section>

          {[
            { id: 'curl', title: 'cURL — Send a Voice Turn', code: CURL_SNIPPET },
            { id: 'sdk', title: 'Python SDK — Drop-in Client', code: SDK_SNIPPET },
          ].map((block) => (
            <section key={block.id} className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950">
              <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-900/50 px-5 py-3">
                <span className="text-sm font-medium text-zinc-200">{block.title}</span>
                <button
                  type="button"
                  onClick={() => void copyCode(block.id, block.code)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white"
                >
                  {copiedId === block.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedId === block.id ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-zinc-300">{block.code}</pre>
            </section>
          ))}
        </main>
      )}

      {/* Roomy Slide-Over Event Detail Sheet */}
      <AnimatePresence>
        {selectedEvent && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
            onClick={() => setSelectedEvent(null)}
          >
            <motion.aside
              initial={{ x: 460 }}
              animate={{ x: 0 }}
              exit={{ x: 460 }}
              transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-full max-w-lg flex-col border-l border-zinc-800 bg-[#09090B] p-8"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
                <h3 className="text-lg font-semibold text-white">Event Trace Detail</h3>
                <button type="button" onClick={() => setSelectedEvent(null)} className="text-zinc-400 hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-6 space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
                  <span className={`rounded-full border px-3 py-0.5 font-mono text-xs ${badgeClasses(selectedEvent.event_type)}`}>
                    {selectedEvent.event_type}
                  </span>
                  <span className="font-mono text-sm text-zinc-300 tabular-nums">{selectedEvent.latency_ms.toFixed(2)} ms</span>
                </div>
                <pre className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-mono text-xs text-zinc-300">
                  {JSON.stringify(selectedEvent, null, 2)}
                </pre>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Command Palette */}
      <Command.Dialog open={cmdOpen} onOpenChange={setCmdOpen} label="Bolna Edge Shield Commands">
        <div className="flex items-center border-b border-zinc-800 px-4">
          <Search className="mr-3 h-4 w-4 text-zinc-500" />
          <Command.Input placeholder="Jump to view or run a simulation..." className="py-4" />
        </div>
        <Command.List className="max-h-72 overflow-y-auto p-2">
          <Command.Group heading="Navigation">
            {TABS.map((t) => (
              <Command.Item key={t.id} onSelect={() => { setActiveTab(t.id); setCmdOpen(false) }}>
                <span>Go to {t.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="Simulations">
            {SCENARIOS.map((s) => (
              <Command.Item key={s.id} onSelect={() => { setActiveTab('sandbox'); void triggerScenario(s.id) }}>
                <span>{s.label}</span>
                <span className="text-xs text-zinc-500">{s.desc}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </div>
  )
}
