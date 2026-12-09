import { useCallback, useEffect, useRef, useState } from 'react'
import { pipelineBus } from './bus'
import type { HistoryPoint, TelemetryEvent, TelemetrySnapshot } from '../types'

export const API_BASE: string = import.meta.env.VITE_API_BASE ?? ''

export const EMPTY_SNAPSHOT: TelemetrySnapshot = {
  total_turns: 0,
  cache_hits: 0,
  blocked_injections: 0,
  redacted_pii: 0,
  rate_limited: 0,
  avg_latency_ms: 0,
  cache_hit_rate: 0,
  recent_events: [],
}

const MAX_EVENTS = 120
const MAX_HISTORY = 48

interface WsSnapshotFrame {
  type: 'snapshot'
  snapshot: TelemetrySnapshot
}

interface WsEventFrame {
  type: 'telemetry_event'
  event: TelemetryEvent
  snapshot: TelemetrySnapshot
}

type WsFrame = WsSnapshotFrame | WsEventFrame

function isFrame(value: unknown): value is WsFrame {
  if (typeof value !== 'object' || value === null) return false
  const t = (value as { type?: unknown }).type
  return t === 'snapshot' || t === 'telemetry_event'
}

export interface TelemetryState {
  snapshot: TelemetrySnapshot
  events: TelemetryEvent[]
  history: HistoryPoint[]
  connected: boolean
  refresh: () => Promise<void>
}

export function useTelemetry(): TelemetryState {
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>(EMPTY_SNAPSHOT)
  const [events, setEvents] = useState<TelemetryEvent[]>([])
  const [history, setHistory] = useState<HistoryPoint[]>([])
  const [connected, setConnected] = useState(false)
  const snapRef = useRef<TelemetrySnapshot>(EMPTY_SNAPSHOT)

  const applySnapshot = useCallback((snap: TelemetrySnapshot) => {
    snapRef.current = snap
    setSnapshot(snap)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/telemetry`)
      if (!res.ok) return
      const data = (await res.json()) as TelemetrySnapshot
      applySnapshot(data)
      setEvents((prev) => (prev.length === 0 ? data.recent_events.slice(0, MAX_EVENTS) : prev))
    } catch {
      setConnected(false)
    }
  }, [applySnapshot])

  useEffect(() => {
    let disposed = false
    let ws: WebSocket | null = null
    let retry: number | undefined

    const connect = () => {
      if (disposed) return
      const wsUrl = API_BASE
        ? `${API_BASE.replace(/^http/, 'ws')}/ws/telemetry`
        : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/telemetry`
      ws = new WebSocket(wsUrl)
      ws.onopen = () => {
        if (!disposed) setConnected(true)
      }
      ws.onclose = () => {
        if (disposed) return
        setConnected(false)
        retry = window.setTimeout(connect, 1500)
      }
      ws.onerror = () => ws?.close()
      ws.onmessage = (msg: MessageEvent<string>) => {
        let parsed: unknown
        try {
          parsed = JSON.parse(msg.data)
        } catch {
          return
        }
        if (!isFrame(parsed)) return
        applySnapshot(parsed.snapshot)
        if (parsed.type === 'snapshot') {
          setEvents(parsed.snapshot.recent_events.slice(0, MAX_EVENTS))
        } else {
          const ev = parsed.event
          setEvents((prev) => [ev, ...prev.filter((p) => p.event_id !== ev.event_id)].slice(0, MAX_EVENTS))
          pipelineBus.emit(ev.event_type)
        }
      }
    }

    void refresh()
    connect()

    const sampler = window.setInterval(() => {
      const s = snapRef.current
      setHistory((prev) =>
        [
          ...prev,
          {
            t: Date.now(),
            total: s.total_turns,
            cached: s.cache_hits,
            blocked: s.blocked_injections,
            pii: s.redacted_pii,
            limited: s.rate_limited,
            latency: s.avg_latency_ms,
          },
        ].slice(-MAX_HISTORY),
      )
    }, 1000)

    return () => {
      disposed = true
      window.clearTimeout(retry)
      window.clearInterval(sampler)
      ws?.close()
    }
  }, [applySnapshot, refresh])

  return { snapshot, events, history, connected, refresh }
}
