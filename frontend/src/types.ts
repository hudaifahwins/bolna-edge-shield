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

export type TurnStatus = 'ok' | 'cached' | 'blocked_injection' | 'rate_limited'

export interface TimingBreakdown {
  rate_limit_ms: number
  security_ms: number
  cache_lookup_ms: number
  inference_ms: number
  total_ms: number
}

export interface SecurityReport {
  blocked: boolean
  injection_detected: boolean
  injection_rules_triggered: string[]
  pii_redacted: boolean
  redacted_entities: string[]
  sanitized_transcript: string
}

export interface VoiceTurnResponse {
  turn_id: string
  call_id: string
  tenant_id: string
  agent_id: string
  status: TurnStatus
  response_text: string
  cache_hit: boolean
  cache_similarity: number | null
  security: SecurityReport
  timing: TimingBreakdown
  timestamp: string
}

export interface BurstResult {
  http_status: number
  status: TurnStatus
  turn_id: string
}

export interface BurstResponse {
  scenario: 'rate_burst'
  tenant_id: string
  results: BurstResult[]
}

export type InspectorData =
  | { kind: 'turn'; scenario: ScenarioType; ingress: string; response: VoiceTurnResponse; receivedAt: number }
  | { kind: 'burst'; scenario: 'rate_burst'; response: BurstResponse; receivedAt: number }

export interface HistoryPoint {
  t: number
  total: number
  cached: number
  blocked: number
  pii: number
  limited: number
  latency: number
}

export interface NodeStats {
  total: number
  cached: number
  blocked: number
  pii: number
  limited: number
}
