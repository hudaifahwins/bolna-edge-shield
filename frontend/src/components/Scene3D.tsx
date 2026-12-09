import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { hasWebGL } from '../lib/topology'
import type { EventType, NodeStats, TelemetryEvent } from '../types'

interface Scene3DProps {
  statsRef: { current: NodeStats }
  lastEvent: TelemetryEvent | null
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

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uThreat;
  varying vec2 vUv;
  varying float vElev;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float wave1 = sin(pos.x * 2.2 + uTime * 2.8) * cos(pos.y * 2.6 - uTime * 1.9);
    float wave2 = sin(pos.x * 5.5 - uTime * 4.5) * 0.25;
    float spike = uThreat * sin(pos.x * 11.0 + uTime * 14.0) * 0.35;
    float elev = (wave1 * (0.32 + uEnergy * 0.55) + wave2 * (0.2 + uEnergy * 0.4) + spike);
    pos.z += elev;
    vElev = elev;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uThreat;
  uniform float uCacheHit;
  varying vec2 vUv;
  varying float vElev;

  void main() {
    vec3 baseOrange = vec3(1.0, 0.30, 0.0);
    vec3 phosphor   = vec3(0.0, 0.90, 0.46);
    vec3 crimson    = vec3(1.0, 0.16, 0.29);

    vec3 sig = mix(baseOrange, phosphor, uCacheHit);
    sig = mix(sig, crimson, uThreat);

    float gridX = smoothstep(0.95, 1.0, abs(sin(vUv.x * 48.0)));
    float gridY = smoothstep(0.95, 1.0, abs(sin(vUv.y * 24.0)));
    float grid = max(gridX, gridY);

    float crest = smoothstep(0.05, 0.65, abs(vElev));
    vec3 col = mix(vec3(0.06, 0.06, 0.07), sig, 0.28 + crest * 0.65 + grid * 0.35);
    float vignette = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x)
                   * smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
    gl_FragColor = vec4(col * (0.45 + 0.55 * vignette), 1.0);
  }
`

function SynthShaderField({ lastEvent }: { lastEvent: TelemetryEvent | null }) {
  const matRef = useRef<THREE.ShaderMaterial>(null)
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uEnergy: { value: 0.25 },
      uThreat: { value: 0 },
      uCacheHit: { value: 0 },
    }),
    [],
  )

  const lastId = useRef<string | null>(null)
  const energyRef = useRef(0.25)
  const threatRef = useRef(0)
  const cacheRef = useRef(0)

  if (lastEvent && lastEvent.event_id !== lastId.current) {
    lastId.current = lastEvent.event_id
    energyRef.current = 1.0
    threatRef.current =
      lastEvent.event_type === 'blocked_injection' || lastEvent.event_type === 'rate_limited' ? 1.0 : 0.0
    cacheRef.current = lastEvent.event_type === 'cache_hit' ? 1.0 : 0.0
  }

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    uniforms.uTime.value += dt
    energyRef.current = THREE.MathUtils.lerp(energyRef.current, 0.22, dt * 2.2)
    threatRef.current = THREE.MathUtils.lerp(threatRef.current, 0.0, dt * 1.8)
    cacheRef.current = THREE.MathUtils.lerp(cacheRef.current, 0.0, dt * 1.8)
    uniforms.uEnergy.value = energyRef.current
    uniforms.uThreat.value = threatRef.current
    uniforms.uCacheHit.value = cacheRef.current
  })

  return (
    <>
      <color attach="background" args={['#070708']} />
      <mesh rotation={[-0.78, 0, 0]} position={[0, -0.1, 0]}>
        <planeGeometry args={[10.5, 5.2, 64, 32]} />
        <shaderMaterial
          ref={matRef}
          vertexShader={VERTEX_SHADER}
          fragmentShader={FRAGMENT_SHADER}
          uniforms={uniforms}
          wireframe
        />
      </mesh>
      <OrbitControls enablePan={false} enableZoom={false} autoRotate autoRotateSpeed={0.35} />
    </>
  )
}

function SynthFallbackCanvas({ lastEvent }: { lastEvent: TelemetryEvent | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const eventRef = useRef<TelemetryEvent | null>(lastEvent)
  eventRef.current = lastEvent

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let t = 0
    const render = () => {
      raf = requestAnimationFrame(render)
      t += 0.03
      const w = canvas.clientWidth || 640
      const h = canvas.clientHeight || 220
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      ctx.clearRect(0, 0, w, h)

      const ev = eventRef.current?.event_type
      const col =
        ev === 'cache_hit'
          ? '#00E676'
          : ev === 'blocked_injection' || ev === 'rate_limited'
            ? '#FF2A4B'
            : '#FF4D00'

      for (let row = 0; row < 12; row++) {
        ctx.beginPath()
        ctx.strokeStyle = row === 6 ? col : 'rgba(255,255,255,0.12)'
        ctx.lineWidth = row === 6 ? 1.8 : 1
        for (let x = 0; x <= w; x += 6) {
          const nx = x / w
          const y =
            h * 0.5 +
            (row - 6) * 11 +
            Math.sin(nx * 10 + t * 2 + row * 0.4) * 10 +
            Math.cos(nx * 24 - t * 3) * 4
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
    }
    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [])

  return <canvas ref={ref} className="block h-full w-full" />
}

const STAGE_LABELS: { code: string; name: string; key: keyof NodeStats }[] = [
  { code: '01', name: 'ASR IN', key: 'total' },
  { code: '02', name: 'BUCKET', key: 'limited' },
  { code: '03', name: 'PII/GUARD', key: 'blocked' },
  { code: '04', name: 'CACHE', key: 'cached' },
]

export function Scene3D({ statsRef, lastEvent }: Scene3DProps) {
  const webglOk = useMemo(() => hasWebGL(), [])
  const [fallback, setFallback] = useState(!webglOk)
  const evType: EventType | null = lastEvent?.event_type ?? null
  const stats = statsRef.current

  return (
    <div className="op-panel flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span
            className="led"
            style={{
              background:
                evType === 'cache_hit'
                  ? 'var(--sig-green)'
                  : evType === 'blocked_injection' || evType === 'rate_limited'
                    ? 'var(--sig-red)'
                    : 'var(--sig-orange)',
            }}
          />
          <span className="op-label !text-[var(--ink-1)]">OP-1 // GLSL Acoustic Field Shader</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[10px] text-[var(--ink-3)]">
          {STAGE_LABELS.map((s) => (
            <span key={s.code} className="tabular-nums">
              {s.code}:{s.name} <strong className="text-[var(--ink-1)]">{stats[s.key]}</strong>
            </span>
          ))}
        </div>
      </div>

      <div className="swiss-grid relative flex-1 min-h-[195px] bg-[#070708]">
        {!fallback ? (
          <WebGLBoundary onError={() => setFallback(true)}>
            <Canvas camera={{ position: [0, 0.2, 5.2], fov: 46 }} dpr={[1, 1.5]}>
              <SynthShaderField lastEvent={lastEvent} />
            </Canvas>
          </WebGLBoundary>
        ) : (
          <SynthFallbackCanvas lastEvent={lastEvent} />
        )}
      </div>
    </div>
  )
}
