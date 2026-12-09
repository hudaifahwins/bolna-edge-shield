import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Command } from 'cmdk'
import { Toaster, toast } from 'sonner'
import {
  Activity,
  Cpu,
  Flame,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react'
import { Scene3D } from './components/Scene3D'
import type { EventType, ScenarioType, TelemetrySnapshot } from './types'

const API_BASE = import.meta.env.VITE_API_BASE ?? ''

const EMPTY_SNAPSHOT: TelemetrySnapshot = {
  total_turns: 0,
  cache_hits: 0,
  blocked_injections: 0,
  redacted_pii: 0,
  rate_limited: 0,
  avg_latency_ms: 0,
  cache_hit_rate: 0,
  recent_events: [],
}

const TABS = [
  { id: 'topology', label: '3D Topology' },
  { id: 'events', label: 'Live Audit Feed' },
] as const

const SCENARIOS: {
  id: ScenarioType
  label: string
  hint: string
  tone: string
}[] = [
  { id: 'normal', label: 'Normal Turn', hint: 'Standard voice turn', tone: 'text-sky-400' },
  { id: 'cache_hit', label: 'Cache Hit', hint: 'Sub-15ms semantic hit', tone: 'text-emerald-400' },
  {
    id: 'prompt_injection',
    label: 'Prompt Injection',
    hint: 'Trigger firewall block',
    tone: 'text-rose-400',
  },
  { id: 'pii_leak', label: 'PII Leak', hint: 'Aadhaar / PAN / UPI redaction', tone: 'text-amber-400' },
  { id: 'rate_burst', label: 'Rate Burst', hint: 'Tenant token-bucket 429', tone: 'text-fuchsia-400' },
]

export default function App() {
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>(EMPTY_SNAPSHOT)
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]['id']>('topology')
  const [cmdOpen, setCmdOpen] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const [lastEventType, setLastEventType] = useState<EventType | null>(null)
  const [pulseKey, setPulseKey] = useState(0)
  const [busyScenario, setBusyScenario] = useState<ScenarioType | null>(null)

  const fetchTelemetry = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/telemetry`)
      if (res.ok) {
        const data = (await res.json()) as TelemetrySnapshot
        setSnapshot(data)
        if (data.recent_events[0]) {
          setLastEventType(data.recent_events[0].event_type)
        }
      }
    } catch {
      // Backend may be offline during static preview
    }
  }, [])

  useEffect(() => {
    void fetchTelemetry()
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = API_BASE
      ? API_BASE.replace(/^http/, 'ws') + '/ws/telemetry'
      : `${protocol}//${window.location.host}/ws/telemetry`

    let ws: WebSocket | null = null
    try {
      ws = new WebSocket(wsUrl)
      ws.onopen = () => setWsConnected(true)
      ws.onclose = () => setWsConnected(false)
      ws.onmessage = (msg) => {
        try {
          const payload = JSON.parse(msg.data)
          if (payload.snapshot) {
            setSnapshot(payload.snapshot as TelemetrySnapshot)
          }
          if (payload.event) {
            setLastEventType(payload.event.event_type as EventType)
            setPulseKey((k) => k + 1)
          }
        } catch {
          // ignore malformed frames
        }
      }
    } catch {
      setWsConnected(false)
    }

    return () => {
      ws?.close()
    }
  }, [fetchTelemetry])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const triggerScenario = useCallback(
    async (scenario: ScenarioType) => {
      setBusyScenario(scenario)
      setCmdOpen(false)
      try {
        const res = await fetch(`${API_BASE}/api/v1/simulate/${scenario}`, {
          method: 'POST',
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        await fetchTelemetry()
        setPulseKey((k) => k + 1)

        if (scenario === 'prompt_injection') {
          setLastEventType('blocked_injection')
          toast.error('Prompt injection blocked at edge firewall')
        } else if (scenario === 'cache_hit') {
          setLastEventType('cache_hit')
          toast.success('Sub-15ms semantic cache HIT served')
        } else if (scenario === 'pii_leak') {
          setLastEventType('pii_redacted')
          toast.warning('Aadhaar, PAN & UPI redacted before LLM ingress')
        } else if (scenario === 'rate_burst') {
          setLastEventType('rate_limited')
          toast.error('Tenant token-bucket rate limit enforced (HTTP 429)')
        } else {
          setLastEventType('turn_ok')
          toast.info('Voice turn processed & cached at edge')
        }
      } catch {
        toast.error(`Failed to run ${scenario} simulation (is backend running?)`)
      } finally {
        setBusyScenario(null)
      }
    },
    [fetchTelemetry],
  )

  const metrics = [
    {
      label: 'Total Turns',
      value: snapshot.total_turns.toLocaleString(),
      icon: Activity,
      accent: 'text-zinc-100',
    },
    {
      label: 'Edge Cache Hits',
      value: `${snapshot.cache_hits} (${snapshot.cache_hit_rate}%)`,
      icon: Zap,
      accent: 'text-emerald-400',
    },
    {
      label: 'Blocked Injections',
      value: snapshot.blocked_injections.toLocaleString(),
      icon: ShieldAlert,
      accent: 'text-rose-400',
    },
    {
      label: 'PII Redactions',
      value: snapshot.redacted_pii.toLocaleString(),
      icon: Lock,
      accent: 'text-amber-400',
    },
    {
      label: 'Rate Limited',
      value: snapshot.rate_limited.toLocaleString(),
      icon: Flame,
      accent: 'text-fuchsia-400',
    },
    {
      label: 'Avg Edge Latency',
      value: `${snapshot.avg_latency_ms.toFixed(2)} ms`,
      icon: Cpu,
      accent: 'text-sky-400',
    },
  ]

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <Toaster theme="dark" position="bottom-right" richColors />

      {/* Top Navigation */}
      <header className="border-b border-white/10 bg-[#09090B]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                Bolna Edge Shield
              </h1>
              <p className="font-mono text-[11px] text-zinc-500">
                Voice-Turn Edge Gateway · Semantic Cache · PII & Injection Firewall
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.02] px-3 py-1 font-mono text-[11px] text-zinc-400">
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'
                }`}
              />
              {wsConnected ? 'WS LIVE' : 'POLLING'}
            </span>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.06]"
            >
              <Search className="h-3.5 w-3.5 text-zinc-400" />
              <span>Command</span>
              <kbd className="rounded border border-white/10 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                ⌘K
              </kbd>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {/* Live Counters */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {metrics.map((m) => {
            const Icon = m.icon
            return (
              <div
                key={m.label}
                className="rounded-xl border border-white/10 bg-[#0d0d10] p-4"
              >
                <div className="flex items-center justify-between text-zinc-500">
                  <span className="text-[11px] font-medium uppercase tracking-wider">
                    {m.label}
                  </span>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <p className={`mt-2 font-mono text-xl font-semibold tabular-nums ${m.accent}`}>
                  {m.value}
                </p>
              </div>
            )
          })}
        </section>

        {/* 1-Click Simulation Controls + View Tabs */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#0d0d10] p-3">
          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#09090B] p-1">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  activeTab === tab.id ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {activeTab === tab.id && (
                  <motion.span
                    layoutId="activeTabPill"
                    className="absolute inset-0 rounded-md border border-white/10 bg-white/[0.07]"
                    transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-zinc-500">
              Simulate:
            </span>
            {SCENARIOS.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={busyScenario !== null}
                onClick={() => void triggerScenario(s.id)}
                className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-xs transition hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-50"
              >
                <span className={s.tone}>{s.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Primary Viewport */}
        {activeTab === 'topology' ? (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="h-[460px] lg:col-span-2">
              <Scene3D lastEventType={lastEventType} pulseKey={pulseKey} />
            </div>

            <div className="flex h-[460px] flex-col rounded-xl border border-white/10 bg-[#0d0d10]">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Recent Edge Events
                  </h2>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                  {snapshot.recent_events.length} events
                </span>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {snapshot.recent_events.length === 0 ? (
                  <p className="py-12 text-center font-mono text-xs text-zinc-600">
                    Trigger a simulation or press ⌘K to stream voice turns.
                  </p>
                ) : (
                  snapshot.recent_events.slice(0, 12).map((ev) => (
                    <div
                      key={ev.event_id}
                      className="rounded-lg border border-white/10 bg-[#09090B] p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase ${
                            ev.event_type === 'cache_hit'
                              ? 'text-emerald-400'
                              : ev.event_type === 'blocked_injection' ||
                                  ev.event_type === 'rate_limited'
                                ? 'text-rose-400'
                                : ev.event_type === 'pii_redacted'
                                  ? 'text-amber-400'
                                  : 'text-sky-400'
                          }`}
                        >
                          {ev.event_type}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                          {ev.latency_ms.toFixed(2)} ms
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-300">{ev.detail}</p>
                      <p className="mt-1 font-mono text-[10px] text-zinc-600">
                        {ev.tenant_id} · {ev.call_id}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className="rounded-xl border border-white/10 bg-[#0d0d10] p-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-white/10 text-[11px] uppercase text-zinc-500">
                  <tr>
                    <th className="py-2 pr-4">Event</th>
                    <th className="py-2 pr-4">Tenant</th>
                    <th className="py-2 pr-4">Call ID</th>
                    <th className="py-2 pr-4">Latency</th>
                    <th className="py-2">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {snapshot.recent_events.map((ev) => (
                    <tr key={ev.event_id} className="text-zinc-300">
                      <td className="py-2.5 pr-4 uppercase">{ev.event_type}</td>
                      <td className="py-2.5 pr-4 text-zinc-400">{ev.tenant_id}</td>
                      <td className="py-2.5 pr-4 text-zinc-500">{ev.call_id}</td>
                      <td className="py-2.5 pr-4 tabular-nums">{ev.latency_ms.toFixed(2)} ms</td>
                      <td className="py-2.5 text-zinc-400">{ev.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* Cmd+K Command Palette */}
      <Command.Dialog
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        label="Bolna Edge Shield Commands"
      >
        <div className="flex items-center border-b border-white/10 px-4">
          <Search className="mr-2 h-4 w-4 text-zinc-500" />
          <Command.Input
            placeholder="Run voice-turn simulation..."
            className="w-full bg-transparent py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
          />
        </div>
        <Command.List className="max-h-72 overflow-y-auto p-2">
          <Command.Empty className="py-6 text-center text-xs text-zinc-500">
            No matching command.
          </Command.Empty>
          <Command.Group heading="Edge Simulations" className="px-2 py-1 text-[11px] text-zinc-500">
            {SCENARIOS.map((s) => (
              <Command.Item
                key={s.id}
                value={`${s.id} ${s.label} ${s.hint}`}
                onSelect={() => void triggerScenario(s.id)}
                className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-xs text-zinc-200 aria-selected:bg-white/10"
              >
                <span className={`font-mono font-medium ${s.tone}`}>{s.label}</span>
                <span className="text-zinc-500">{s.hint}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </div>
  )
}
