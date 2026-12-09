import { Component, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Html, Line, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { BURSTS, hasWebGL, NODES, PATHS, PATH_END, pathPoint, samplePath, type FlowMode } from '../lib/topology'
import type { EventType, NodeStats, TelemetryEvent } from '../types'

interface Scene3DProps {
  statsRef: { current: NodeStats }
  lastEvent: TelemetryEvent | null
  theme: 'light' | 'dark'
}

class WebGLBoundary extends Component<{ children: ReactNode; onError: () => void }, { hasError: boolean }> {
  state = { hasError: false }
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }
  componentDidCatch(): void {
    this.props.onError()
  }
  render(): ReactNode {
    return this.state.hasError ? null : this.props.children
  }
}

const PACKETS = 120

interface PacketState {
  path: number
  u: number
  speed: number
  dir: number
  mode: FlowMode
  stopAt: number
  color: THREE.Color
  ambient: boolean
  scale: number
}

function resetAmbient(p: PacketState, dark: boolean): void {
  p.path = Math.floor(Math.random() * PATHS.length)
  p.u = -Math.random() * 2.5
  p.speed = 0.55 + Math.random() * 0.35
  p.dir = 1
  p.mode = 'pass'
  p.stopAt = PATH_END
  p.color.set(dark ? '#6c6a61' : '#85837a')
  p.ambient = true
  p.scale = 0.032
}

function WebGLScene({ lastEvent, dark }: { lastEvent: TelemetryEvent | null; dark: boolean }) {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const curves = useMemo(() => PATHS.map((p) => samplePath(p, 64).map((v) => new THREE.Vector3(v.x, v.y, v.z))), [])
  const lastId = useRef<string | null>(null)
  const cursor = useRef(0)

  const packets = useMemo<PacketState[]>(() => {
    return Array.from({ length: PACKETS }, () => {
      const p: PacketState = { path: 0, u: 0, speed: 0.6, dir: 1, mode: 'pass', stopAt: PATH_END, color: new THREE.Color('#85837a'), ambient: true, scale: 0.032 }
      resetAmbient(p, dark)
      p.u = Math.random() * PATH_END
      return p
    })
  }, [dark])

  if (lastEvent && lastEvent.event_id !== lastId.current) {
    lastId.current = lastEvent.event_id
    const spec = BURSTS[lastEvent.event_type]
    const base = Math.floor(Math.random() * PATHS.length)
    for (let i = 0; i < spec.count; i++) {
      const p = packets[cursor.current]
      cursor.current = (cursor.current + 1) % PACKETS
      p.path = spec.mode === 'pass' || spec.mode === 'redact' ? (base + i) % PATHS.length : base
      p.u = -i * 0.05
      p.speed = spec.speed
      p.dir = 1
      p.mode = spec.mode
      p.stopAt = spec.stopAt
      p.color.set(spec.color)
      p.ambient = false
      p.scale = 0.06
    }
  }

  useFrame((_, delta) => {
    const mesh = meshRef.current
    if (!mesh) return
    const dt = Math.min(delta, 0.05)
    for (let i = 0; i < PACKETS; i++) {
      const p = packets[i]
      p.u += p.speed * p.dir * dt
      if (p.mode === 'block' && p.u >= p.stopAt) resetAmbient(p, dark)
      else if (p.mode === 'bounce' && p.dir === 1 && p.u >= p.stopAt) p.dir = -1
      else if (p.mode === 'bounce' && p.dir === -1 && p.u <= 0) resetAmbient(p, dark)
      else if (p.u >= PATH_END) resetAmbient(p, dark)
      if (p.mode === 'redact' && p.u >= 2) p.color.set('#b86200')

      const pos = pathPoint(PATHS[p.path], Math.max(0, p.u))
      dummy.position.set(pos.x, pos.y, pos.z)
      dummy.scale.setScalar(p.u >= 0 ? p.scale : 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, p.color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  return (
    <>
      <color attach="background" args={[dark ? '#1a1917' : '#faf9f6']} />
      <ambientLight intensity={0.7} />
      <gridHelper args={[16, 32, dark ? '#2a2925' : '#c4c1b5', dark ? '#22211e' : '#e6e4dc']} position={[0, -2.2, 0]} />
      {curves.map((pts, idx) => (
        <Line key={idx} points={pts} color={dark ? '#3e3c36' : '#c4c1b5'} lineWidth={1.25} />
      ))}
      {NODES.map((n, idx) => (
        <group key={n.id} position={[n.pos.x, n.pos.y, n.pos.z]}>
          <mesh>
            <boxGeometry args={[n.radius * 0.85, n.radius * 0.85, n.radius * 0.85]} />
            <meshStandardMaterial color={idx === 2 ? '#e84400' : dark ? '#a3a196' : '#161614'} wireframe />
          </mesh>
          <Html center position={[0, -n.radius - 0.35, 0]} style={{ pointerEvents: 'none' }}>
            <div className="whitespace-nowrap font-mono text-[9px] font-medium tracking-wider" style={{ color: dark ? '#a3a196' : '#52514b' }}>
              {n.label}
            </div>
          </Html>
        </group>
      ))}
      <instancedMesh ref={meshRef} args={[undefined, undefined, PACKETS]} frustumCulled={false}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <OrbitControls enablePan={false} minDistance={6} maxDistance={16} />
    </>
  )
}

interface StageBlock {
  idx: number
  code: string
  title: string
  sub: string
  metric: (s: NodeStats) => string
  activeOn: EventType[]
}

const STAGES: StageBlock[] = [
  { idx: 0, code: '01', title: 'VOICE INGRESS', sub: 'BOLNA ASR · EN/HI', metric: (s) => `${s.total} TURNS`, activeOn: ['turn_ok', 'cache_hit', 'blocked_injection', 'pii_redacted', 'rate_limited'] },
  { idx: 1, code: '02', title: 'TOKEN BUCKET', sub: 'PER-TENANT 429', metric: (s) => `${s.limited} 429s`, activeOn: ['rate_limited'] },
  { idx: 2, code: '03', title: 'PII + FIREWALL', sub: 'AADHAAR · PAN · UPI', metric: (s) => `${s.blocked} BLK / ${s.pii} PII`, activeOn: ['blocked_injection', 'pii_redacted'] },
  { idx: 3, code: '04', title: 'SEMANTIC CACHE', sub: 'JACCARD <15ms', metric: (s) => `${s.cached} HITS`, activeOn: ['cache_hit'] },
  { idx: 4, code: '05', title: 'LLM UPSTREAM', sub: 'ASYNC SSE POOL', metric: () => '3 REPLICAS', activeOn: ['turn_ok', 'pii_redacted'] },
]

export function Scene3D({ statsRef, lastEvent, theme }: Scene3DProps) {
  const webglOk = useMemo(() => hasWebGL(), [])
  const [view, setView] = useState<'schematic' | 'webgl'>('schematic')
  const stats = statsRef.current
  const evType = lastEvent?.event_type ?? null
  const dark = theme === 'dark'

  const stopIdx =
    evType === 'rate_limited'
      ? 1
      : evType === 'blocked_injection'
        ? 2
        : evType === 'cache_hit'
          ? 3
          : 4

  const sigColor =
    evType === 'cache_hit'
      ? 'var(--sig-green)'
      : evType === 'blocked_injection'
        ? 'var(--sig-red)'
        : evType === 'rate_limited'
          ? 'var(--sig-orange)'
          : evType === 'pii_redacted'
            ? 'var(--sig-amber)'
            : 'var(--ink-1)'

  return (
    <div className="sheet flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="led" style={{ background: sigColor }} />
          <span className="micro-label !text-[var(--ink-1)]">Signal-Routing Bus Schematic</span>
          {lastEvent && (
            <span className="well px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
              {lastEvent.event_type.toUpperCase()} · {lastEvent.latency_ms.toFixed(2)} ms
            </span>
          )}
        </div>
        <div className="well flex items-center gap-0.5 p-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setView('schematic')}
            className={`rounded-sm px-2 py-0.5 transition ${view === 'schematic' ? 'bg-[var(--bg-sheet)] font-semibold text-[var(--ink-1)] shadow-xs' : 'text-[var(--ink-3)] hover:text-[var(--ink-1)]'}`}
          >
            SCHEMATIC
          </button>
          <button
            type="button"
            disabled={!webglOk}
            title={webglOk ? 'Interactive Three.js InstancedMesh view' : 'WebGL disabled in headless browser'}
            onClick={() => setView('webgl')}
            className={`rounded-sm px-2 py-0.5 transition ${view === 'webgl' ? 'bg-[var(--bg-sheet)] font-semibold text-[var(--ink-1)] shadow-xs' : 'text-[var(--ink-3)] hover:text-[var(--ink-1)]'} disabled:cursor-not-allowed disabled:opacity-40`}
          >
            3D MESH
          </button>
        </div>
      </div>

      <div className="mm-grid relative flex-1 min-h-[195px]">
        {view === 'webgl' && webglOk ? (
          <WebGLBoundary onError={() => setView('schematic')}>
            <Canvas camera={{ position: [0, 2.2, 10.5], fov: 44 }} dpr={[1, 2]}>
              <WebGLScene lastEvent={lastEvent} dark={dark} />
            </Canvas>
          </WebGLBoundary>
        ) : (
          <div className="flex h-full flex-col justify-between p-4">
            {/* Orthogonal PCB Signal Bus */}
            <svg viewBox="0 0 920 155" className="my-auto w-full overflow-visible">
              {/* Main forward trace */}
              <line x1="85" y1="62" x2="835" y2="62" stroke="var(--rule-strong)" strokeWidth="2" />
              {/* Active travel trace up to stopIdx */}
              <line
                x1="85"
                y1="62"
                x2={85 + stopIdx * 185}
                y2="62"
                stroke={sigColor}
                strokeWidth="2.5"
              />

              {/* Cache-hit short-circuit return bus */}
              <path
                d="M 640 100 L 640 138 L 85 138 L 85 100"
                fill="none"
                stroke={evType === 'cache_hit' ? 'var(--sig-green)' : 'var(--rule)'}
                strokeWidth={evType === 'cache_hit' ? 2 : 1}
                strokeDasharray="4 4"
              />
              <text x="362" y="133" textAnchor="middle" fill={evType === 'cache_hit' ? 'var(--sig-green)' : 'var(--ink-3)'} fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
                CACHE SHORT-CIRCUIT RETURN BUS (&lt;15 ms · 0 UPSTREAM CALLS)
              </text>

              {STAGES.map((st, i) => {
                const x = 10 + i * 185
                const reached = i <= stopIdx
                const isTerminal =
                  (evType === 'rate_limited' && i === 1) ||
                  (evType === 'blocked_injection' && i === 2) ||
                  (evType === 'cache_hit' && i === 3) ||
                  (evType === 'pii_redacted' && i === 2)

                const stroke = isTerminal ? sigColor : reached ? 'var(--ink-2)' : 'var(--rule)'
                return (
                  <g key={st.code} transform={`translate(${x}, 18)`} opacity={reached ? 1 : 0.45}>
                    <rect
                      width="156"
                      height="86"
                      rx="3"
                      fill="var(--bg-sheet)"
                      stroke={stroke}
                      strokeWidth={isTerminal ? 1.75 : 1}
                    />
                    <line x1="0" y1="22" x2="156" y2="22" stroke="var(--rule)" strokeWidth="1" />
                    <text x="10" y="15" fill="var(--ink-3)" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
                      {st.code}
                    </text>
                    <circle
                      cx="143"
                      cy="11"
                      r="3.2"
                      fill={isTerminal ? sigColor : reached ? 'var(--ink-2)' : 'var(--rule-strong)'}
                    />
                    <text x="10" y="40" fill="var(--ink-1)" fontSize="11" fontWeight="600" fontFamily="Space Grotesk Variable, sans-serif">
                      {st.title}
                    </text>
                    <text x="10" y="54" fill="var(--ink-3)" fontSize="8.8" fontFamily="IBM Plex Mono, monospace">
                      {st.sub}
                    </text>
                    <text x="10" y="75" fill={isTerminal ? sigColor : 'var(--ink-2)'} fontSize="10.5" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
                      {st.metric(stats)}
                    </text>
                  </g>
                )
              })}
            </svg>

            <div className="flex items-center justify-between border-t border-[var(--rule)] pt-2 font-mono text-[10px] text-[var(--ink-2)]">
              <span>
                {evType === 'cache_hit'
                  ? 'BUS STATUS: SHORT-CIRCUITED AT STAGE 04 (SEMANTIC CACHE HIT)'
                  : evType === 'blocked_injection'
                    ? 'BUS STATUS: TERMINATED AT STAGE 03 (INJECTION FIREWALL)'
                    : evType === 'rate_limited'
                      ? 'BUS STATUS: THROTTLED AT STAGE 02 (TOKEN BUCKET 429)'
                      : evType === 'pii_redacted'
                        ? 'BUS STATUS: MASKED AT STAGE 03 (PII ENTITIES STRIPPED)'
                        : 'BUS STATUS: STANDBY — PRESS KEYS 1–5 TO TRIGGER SIGNAL'}
              </span>
              <span className="text-[var(--ink-3)]">UNIT-01 // AP-SOUTH-1</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
