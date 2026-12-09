export type EventType =
  | 'turn_ok'
  | 'cache_hit'
  | 'blocked_injection'
  | 'pii_redacted'
  | 'rate_limited'

export interface TelemetryEvent {
  event_id: string
  timestamp: string
  event_type: EventType
  call_id: string
  tenant_id: string
  agent_id: string
  latency_ms: number
  detail: string
  entities: string[]
}

export interface TelemetrySnapshot {
  total_turns: number
  cache_hits: number
  blocked_injections: number
  redacted_pii: number
  rate_limited: number
  avg_latency_ms: number
  cache_hit_rate: number
  recent_events: TelemetryEvent[]
}

export type ScenarioType =
  | 'normal'
  | 'cache_hit'
  | 'prompt_injection'
  | 'pii_leak'
  | 'rate_burst'
