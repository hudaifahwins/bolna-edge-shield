import { Fragment, useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Command } from 'cmdk'
import { Toaster, toast } from 'sonner'
import { ArrowRight, Check, Copy, Search, Send, Volume2, VolumeX, X } from 'lucide-react'
import { pipelineBus } from './lib/bus'
import { synthAudio } from './lib/sound'
import { SCENARIO_INGRESS } from './lib/topology'
import { API_BASE, useTelemetry } from './lib/useTelemetry'
import type { BurstResponse, EventType, InspectorData, ScenarioType, TelemetryEvent, VoiceTurnResponse } from './types'

type ViewTab = 'overview' | 'sandbox' | 'audit'

const TABS: { id: ViewTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'sandbox', label: 'Live Sandbox' },
  { id: 'audit', label: 'API & Audit' },
]

const SCENARIOS: { id: ScenarioType; label: string; desc: string; eventType: EventType }[] = [
  { id: 'pii_leak', label: 'Indian PII Leak', desc: 'Aadhaar, PAN & UPI scrubbing', eventType: 'pii_redacted' },
  { id: 'cache_hit', label: 'Semantic Cache Hit', desc: 'Sub-15ms edge cache hit', eventType: 'cache_hit' },
  { id: 'prompt_injection', label: 'Prompt Injection', desc: 'Blocks system prompt exfiltration', eventType: 'blocked_injection' },
  { id: 'normal', label: 'Normal Voice Turn', desc: 'Standard en-IN order query', eventType: 'turn_ok' },
  { id: 'rate_burst', label: 'Tenant Rate Burst', desc: 'Per-tenant token-bucket 429', eventType: 'rate_limited' },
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

function renderRedacted(text: string) {
  return text.split(/(\[REDACTED_[A-Z0-9_]+\])/g).map((part, i) =>
    /^\[REDACTED_[A-Z0-9_]+\]$/.test(part) ? (
      <span key={i} className="redacted-mark mx-0.5">{part}</span>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  )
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
          if (scenario === 'prompt_injection') toast.error('Prompt injection blocked at edge')
          else if (scenario === 'cache_hit') toast.success(`Cache HIT served in ${turn.timing.total_ms.toFixed(2)} ms`)
          else if (scenario === 'pii_leak') toast.warning(`Masked ${turn.security.redacted_entities.join(', ')}`)
          else toast.info(`Voice turn processed (${turn.timing.total_ms.toFixed(2)} ms)`)
        }
        await refresh()
      } catch {
        toast.error('Backend unreachable — start FastAPI on :8000')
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
        if (turn.security.blocked) { synthAudio.alert(); toast.error('Prompt injection blocked') }
        else if (turn.security.pii_redacted) toast.warning(`Masked ${turn.security.redacted_entities.join(', ')}`)
        else if (turn.cache_hit) { synthAudio.chime(); toast.success(`Cache HIT (${turn.timing.total_ms.toFixed(2)} ms)`) }
        else toast.info(`Forwarded (${turn.timing.total_ms.toFixed(2)} ms)`)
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
    <div className="min-h-screen bg-[#F7F6F2] text-[#141413]">
      <Toaster theme="light" position="bottom-right" />

      {/* Warm Editorial Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-[#E6E3DA] bg-[#F7F6F2]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <span className="h-3 w-3 rounded-full bg-[#E84400]" />
            <span className="text-[15px] font-semibold tracking-tight">Bolna Edge Shield</span>
            <span className="hidden items-center gap-1.5 rounded-full border border-[#E6E3DA] bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#57544D] sm:inline-flex">
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-[#0C7A4B]' : 'bg-[#A8A49B]'}`} />
              {connected ? 'Live :8000' : 'Preview'}
            </span>
          </div>

          <nav className="flex items-center gap-6 text-sm">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { synthAudio.click(680); setActiveTab(t.id) }}
                className={`relative py-1 font-medium transition ${
                  activeTab === t.id ? 'text-[#141413]' : 'text-[#78756C] hover:text-[#141413]'
                }`}
              >
                {t.label}
                {activeTab === t.id && (
                  <motion.span layoutId="bolnaUnderline" className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-[#141413]" />
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-full border border-[#E6E3DA] bg-white p-2 text-[#57544D] transition hover:border-[#141413] hover:text-[#141413]"
              title="Toggle audio feedback"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden items-center gap-1.5 rounded-full border border-[#E6E3DA] bg-white px-3 py-1.5 font-mono text-xs text-[#57544D] transition hover:border-[#141413] md:flex"
            >
              <Search className="h-3.5 w-3.5" />
              <span>⌘K</span>
            </button>
          </div>
        </div>
      </header>

      {/* TAB 1: EDITORIAL OVERVIEW */}
      {activeTab === 'overview' && (
        <main className="mx-auto max-w-6xl space-y-24 px-6 py-20">
          {/* Split Editorial Hero with LIVE Interactive Redaction Artifact */}
          <section className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="space-y-7 lg:col-span-6">
              <div className="font-mono text-xs uppercase tracking-[0.14em] text-[#E84400]">
                Voice-Turn Edge Gateway · Bolna AI
              </div>
              <h1 className="text-5xl font-medium leading-[1.04] tracking-tight text-[#141413] md:text-[62px]">
                Keep Indian voice PII <span className="font-serif italic font-normal text-[#E84400]">out of</span> upstream LLMs.
              </h1>
              <p className="text-lg leading-relaxed text-[#57544D]">
                A drop-in FastAPI edge gateway that masks Aadhaar, PAN, and UPI IDs in English &amp; Hinglish, blocks prompt injections inline, and serves repeated turns in 6.78 ms p50.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => { synthAudio.click(); setActiveTab('sandbox') }}
                  className="inline-flex items-center gap-2 rounded-full bg-[#141413] px-6 py-3 text-sm font-medium text-[#F7F6F2] transition hover:bg-[#2C2B28]"
                >
                  <span>Open Live Sandbox</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => { synthAudio.click(); setActiveTab('audit') }}
                  className="inline-flex items-center gap-2 rounded-full border border-[#D8D4C8] bg-white px-6 py-3 text-sm font-medium text-[#141413] transition hover:border-[#141413]"
                >
                  <span>Read Audit Proof</span>
                </button>
              </div>
            </div>

            {/* Bespoke Interactive Hero Artifact: Live Voice Redaction Proof */}
            <div className="paper-card rounded-2xl p-7 lg:col-span-6">
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-4">
                <div>
                  <div className="text-sm font-semibold text-[#141413]">Live Edge Redaction Proof</div>
                  <div className="font-mono text-xs text-[#78756C]">Click any button to fire a real turn</div>
                </div>
                <span className="rounded-full bg-[#ECFDF5] px-3 py-1 font-mono text-xs font-medium text-[#0C7A4B] tabular-nums">
                  {snapshot.avg_latency_ms > 0 ? `${snapshot.avg_latency_ms.toFixed(2)} ms avg` : '6.78 ms p50'}
                </span>
              </div>

              <div className="mt-5 space-y-4">
                <div className="rounded-xl bg-[#F7F6F2] p-4">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#78756C]">Caller Utterance (ASR)</div>
                  <p className="mt-1.5 font-mono text-[13px] leading-relaxed text-[#3F3D38]">
                    {inspector && inspector.kind === 'turn'
                      ? inspector.ingress
                      : 'My Aadhaar is 4512 8890 1234, PAN is ABCDE1234F, and UPI is rohan.sharma@okhdfcbank.'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E3DA] bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#0C7A4B]">Sanitized Payload → LLM</span>
                    {inspector && inspector.kind === 'turn' && (
                      <span className="font-mono text-xs text-[#57544D] tabular-nums">
                        {inspector.response.timing.total_ms.toFixed(2)} ms
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 font-mono text-[13px] leading-relaxed text-[#141413]">
                    {renderRedacted(
                      inspector && inspector.kind === 'turn'
                        ? inspector.response.security.sanitized_transcript
                        : 'My Aadhaar is [REDACTED_AADHAAR], PAN is [REDACTED_PAN], and UPI is [REDACTED_UPI].',
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {SCENARIOS.slice(0, 3).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={busyScenario !== null}
                      onClick={() => void triggerScenario(s.id)}
                      className="rounded-full border border-[#D8D4C8] bg-[#F7F6F2] px-3.5 py-1.5 text-xs font-medium text-[#141413] transition hover:border-[#141413] hover:bg-white disabled:opacity-50"
                    >
                      Try {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Editorial Benchmark Ledger (Zero Icon-in-a-Box Slop) */}
          <section className="border-t border-[#E6E3DA] pt-16">
            <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
              {[
                { num: '1,443', unit: 'req/s', label: 'Sustained throughput at 25 concurrency' },
                { num: '6.78', unit: 'ms', label: 'Median p50 edge turn latency' },
                { num: '21.71', unit: 'ms', label: 'Tail p99 latency under 500-req load' },
                { num: '0', unit: 'leaks', label: 'Aadhaar, PAN & UPI masked pre-egress' },
              ].map((stat) => (
                <div key={stat.label}>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-sans text-4xl font-semibold tracking-tight text-[#141413] tabular-nums">{stat.num}</span>
                    <span className="font-mono text-sm text-[#E84400]">{stat.unit}</span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#57544D]">{stat.label}</p>
                </div>
              ))}
            </div>
          </section>
        </main>
      )}

      {/* TAB 2: LIVE SANDBOX */}
      {activeTab === 'sandbox' && (
        <main className="mx-auto max-w-6xl space-y-8 px-6 py-12">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Live Voice-Turn Sandbox</h1>
            <p className="mt-1.5 text-base text-[#57544D]">
              Test Indian PII redaction, prompt-injection blocking, semantic caching, and tenant rate limiting live.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-5">
              <div className="paper-card rounded-2xl p-6">
                <h2 className="text-base font-semibold">Traffic Presets</h2>
                <div className="mt-4 space-y-2">
                  {SCENARIOS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={busyScenario !== null}
                      onClick={() => void triggerScenario(s.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-[#E6E3DA] bg-[#F7F6F2]/70 px-4 py-3 text-left transition hover:border-[#141413] hover:bg-white"
                    >
                      <div>
                        <div className="text-sm font-medium text-[#141413]">{s.label}</div>
                        <div className="text-xs text-[#78756C]">{s.desc}</div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-[#78756C]" />
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={(e) => void submitCustomTurn(e)} className="paper-card rounded-2xl p-6">
                <h2 className="text-base font-semibold">Custom ASR Transcript</h2>
                <textarea
                  rows={3}
                  value={customTranscript}
                  onChange={(e) => setCustomTranscript(e.target.value)}
                  placeholder="Mera Aadhaar 4512 8890 1234 aur UPI rohan@okicici hai."
                  className="mt-3 w-full rounded-xl border border-[#D8D4C8] bg-[#F7F6F2] p-3.5 font-mono text-sm text-[#141413] outline-none focus:border-[#141413]"
                />
                <button
                  type="submit"
                  disabled={!customTranscript.trim() || sendingCustom}
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#141413] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#2C2B28] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                  <span>Send Voice Turn</span>
                </button>
              </form>
            </div>

            <div className="space-y-6 lg:col-span-7">
              <div className="paper-card rounded-2xl p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold">Live Event Stream</h2>
                  <span className="font-mono text-xs text-[#78756C]">{events.length} turns · click to inspect</span>
                </div>
                <div className="mt-4 max-h-[500px] divide-y divide-[#EFECE4] overflow-y-auto">
                  {events.length === 0 ? (
                    <p className="py-12 text-center text-sm text-[#78756C]">Run a preset on the left to stream events.</p>
                  ) : (
                    events.slice(0, 20).map((ev) => (
                      <button
                        key={ev.event_id}
                        type="button"
                        onClick={() => { synthAudio.click(640); setSelectedEvent(ev) }}
                        className="flex w-full items-center justify-between gap-4 py-3 text-left transition hover:bg-[#F7F6F2]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="shrink-0 rounded-full border border-[#E6E3DA] bg-[#F7F6F2] px-2.5 py-0.5 font-mono text-xs font-medium text-[#141413]">
                            {ev.event_type}
                          </span>
                          <span className="truncate text-sm text-[#3F3D38]">{ev.detail}</span>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-[#78756C] tabular-nums">{ev.latency_ms.toFixed(2)} ms</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* TAB 3: API & AUDIT */}
      {activeTab === 'audit' && (
        <main className="mx-auto max-w-4xl space-y-10 px-6 py-14">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight">Upstream Audit &amp; SDK Integration</h1>
            <p className="text-base text-[#57544D]">Verified gap in <code className="font-mono">bolna-ai/bolna</code> and drop-in snippets.</p>
          </div>

          <section className="paper-card rounded-2xl p-8 space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#E84400]">Verified Upstream Finding</div>
            <h2 className="text-xl font-semibold">bolna/llms/openai_llm.py#L268-L643</h2>
            <p className="text-[15px] leading-relaxed text-[#57544D]">
              Bolna&apos;s voice turn pipeline delegates caching solely to upstream OpenAI server-side prompt caching (<code className="font-mono text-[#141413]">store=True</code>) with no local sub-15ms semantic cache, no inline Indian PII/prompt-injection firewall, and no per-tenant token-bucket rate limiting.
            </p>
          </section>

          {[
            { id: 'curl', title: 'cURL — Send a Voice Turn', code: CURL_SNIPPET },
            { id: 'sdk', title: 'Python SDK — Drop-in Client', code: SDK_SNIPPET },
          ].map((block) => (
            <section key={block.id} className="paper-card overflow-hidden rounded-2xl">
              <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#F7F6F2] px-5 py-3">
                <span className="text-sm font-medium">{block.title}</span>
                <button
                  type="button"
                  onClick={() => void copyCode(block.id, block.code)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C8] bg-white px-3 py-1 text-xs font-medium transition hover:border-[#141413]"
                >
                  {copiedId === block.id ? <Check className="h-3.5 w-3.5 text-[#0C7A4B]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedId === block.id ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="overflow-x-auto bg-[#141413] p-5 font-mono text-xs leading-relaxed text-[#F7F6F2]">{block.code}</pre>
            </section>
          ))}
        </main>
      )}

      <AnimatePresence>
        {selectedEvent && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-xs"
            onClick={() => setSelectedEvent(null)}
          >
            <motion.aside
              initial={{ x: 460 }}
              animate={{ x: 0 }}
              exit={{ x: 460 }}
              transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-full max-w-lg flex-col border-l border-[#E6E3DA] bg-white p-8"
            >
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-4">
                <h3 className="text-lg font-semibold">Event Trace Detail</h3>
                <button type="button" onClick={() => setSelectedEvent(null)} className="text-[#78756C] hover:text-[#141413]">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <pre className="mt-6 overflow-x-auto rounded-xl bg-[#141413] p-4 font-mono text-xs text-[#F7F6F2]">
                {JSON.stringify(selectedEvent, null, 2)}
              </pre>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <Command.Dialog open={cmdOpen} onOpenChange={setCmdOpen} label="Bolna Commands">
        <div className="flex items-center border-b border-[#EFECE4] px-4">
          <Search className="mr-3 h-4 w-4 text-[#78756C]" />
          <Command.Input placeholder="Jump to view or trigger simulation..." className="py-4" />
        </div>
        <Command.List className="max-h-72 overflow-y-auto p-2">
          <Command.Group heading="Navigation">
            {TABS.map((t) => (
              <Command.Item key={t.id} onSelect={() => { setActiveTab(t.id); setCmdOpen(false) }}>
                <span>Go to {t.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </div>
  )
}
