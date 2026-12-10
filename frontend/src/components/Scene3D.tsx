import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { pipelineBus } from '../lib/bus'
import { hasWebGL } from '../lib/topology'
import type { EventType, TelemetryEvent, TelemetrySnapshot } from '../types'

export interface Scene3DProps {
  snapshot: TelemetrySnapshot
  events: TelemetryEvent[]
  compact?: boolean
  children?: ReactNode
  onTriggerDefault?: () => void
}

class WebGLBoundary extends Component<
  { children: ReactNode; onError: () => void },
  { hasError: boolean }
> {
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

/* -------------------------------------------------------------------------- */
/* Custom GLSL Multi-Ribbon Voice Spectrum Shader (THREE.ShaderMaterial)      */
/* Inspired directly by live bolna.ai acoustic voice ribbons                  */
/* -------------------------------------------------------------------------- */

const BOLNA_RIBBON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uBand;
  uniform float uThreat;
  varying vec2 vUv;
  varying float vWave;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float arch = sin(uv.x * 3.14159265);
    float primary = sin(uv.x * 5.2 - uTime * (1.35 + uBand * 0.22) + uBand * 1.15);
    float harmonic = cos(uv.x * 9.4 + uTime * 1.9 - uBand * 0.8) * 0.34;
    float clampJitter = uThreat * sin(uv.x * 26.0 + uTime * 16.0) * 0.14;
    float disp = (primary * (0.46 + uEnergy * 0.38) + harmonic * (0.24 + uEnergy * 0.25) + clampJitter) * pow(arch, 0.75);
    pos.y += disp + (uBand - 1.0) * 0.22;
    pos.z += sin(uv.x * 3.14159265 + uBand) * 0.18;
    vWave = disp;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`

const BOLNA_RIBBON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uBand;
  uniform float uThreat;
  uniform float uCacheHit;
  uniform float uRedacted;
  varying vec2 vUv;
  varying float vWave;

  vec3 bolnaSpectrum(float t) {
    vec3 c0 = vec3(0.000, 0.451, 1.000); // #0073FF Bolna Blue
    vec3 c1 = vec3(0.314, 0.278, 0.773); // #5047C5 Indigo
    vec3 c2 = vec3(0.333, 0.765, 0.212); // #55C336 Voice Green
    vec3 c3 = vec3(1.000, 0.765, 0.176); // #FFC32D Warm Gold
    vec3 c4 = vec3(1.000, 0.486, 0.090); // #FF7C17 Tangerine
    vec3 c5 = vec3(0.996, 0.373, 0.373); // #FE5F5F Coral
    vec3 c6 = vec3(0.941, 0.412, 0.608); // #F0699B Rose

    float x = clamp(t, 0.0, 1.0) * 6.0;
    if (x < 1.0) return mix(c0, c1, x);
    if (x < 2.0) return mix(c1, c2, x - 1.0);
    if (x < 3.0) return mix(c2, c3, x - 2.0);
    if (x < 4.0) return mix(c3, c4, x - 3.0);
    if (x < 5.0) return mix(c4, c5, x - 4.0);
    return mix(c5, c6, x - 5.0);
  }

  void main() {
    float tCoord = clamp(vUv.x * 0.86 + uBand * 0.07 + sin(uTime * 0.45 + uBand) * 0.05, 0.0, 1.0);
    vec3 col = bolnaSpectrum(tCoord);

    vec3 emerald = vec3(0.094, 0.525, 0.294);
    vec3 amber   = vec3(0.961, 0.620, 0.043);
    vec3 crimson = vec3(0.851, 0.176, 0.125);

    col = mix(col, amber, uRedacted * 0.42);
    col = mix(col, emerald, uCacheHit * 0.62);
    col = mix(col, crimson, uThreat * 0.76);

    float crossFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
    float endFade = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
    float sheen = smoothstep(0.35, 0.52, vUv.y) * 0.16;
    float alpha = crossFade * endFade * (0.86 - uBand * 0.12);

    gl_FragColor = vec4(col + sheen, clamp(alpha, 0.0, 0.92));
  }
`

function SpectrumRibbonMesh({
  band,
  lastEvent,
}: {
  band: number
  lastEvent: TelemetryEvent | null
}) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BOLNA_RIBBON_VERT,
        fragmentShader: BOLNA_RIBBON_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0.34 },
          uBand: { value: band },
          uThreat: { value: 0 },
          uCacheHit: { value: 0 },
          uRedacted: { value: 0 },
        },
      }),
    [band],
  )

  useEffect(() => {
    return () => {
      material.dispose()
    }
  }, [material])

  const seenId = useRef<string | null>(null)
  const energyRef = useRef(0.34)
  const threatRef = useRef(0)
  const cacheRef = useRef(0)
  const redactRef = useRef(0)

  if (lastEvent && lastEvent.event_id !== seenId.current) {
    seenId.current = lastEvent.event_id
    energyRef.current = 1.0
    threatRef.current =
      lastEvent.event_type === 'blocked_injection' || lastEvent.event_type === 'rate_limited' ? 1.0 : 0.0
    cacheRef.current = lastEvent.event_type === 'cache_hit' ? 1.0 : 0.0
    redactRef.current = lastEvent.event_type === 'pii_redacted' ? 1.0 : 0.0
  }

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    material.uniforms.uTime.value += dt
    energyRef.current = THREE.MathUtils.lerp(energyRef.current, 0.32, dt * 2.1)
    threatRef.current = THREE.MathUtils.lerp(threatRef.current, 0.0, dt * 1.8)
    cacheRef.current = THREE.MathUtils.lerp(cacheRef.current, 0.0, dt * 1.8)
    redactRef.current = THREE.MathUtils.lerp(redactRef.current, 0.0, dt * 1.8)
    material.uniforms.uEnergy.value = energyRef.current
    material.uniforms.uThreat.value = threatRef.current
    material.uniforms.uCacheHit.value = cacheRef.current
    material.uniforms.uRedacted.value = redactRef.current
  })

  return (
    <mesh material={material} position={[0, -0.08, -band * 0.15]}>
      <planeGeometry args={[9.6, 0.46 - band * 0.06, 128, 12]} />
    </mesh>
  )
}

/* -------------------------------------------------------------------------- */
/* Calibrated High-DPI 60fps 2D Canvas Multi-Ribbon Voice Stage (Fallback)    */
/* Renders silky bolna.ai spectrum ribbons + subtle formant pulse bars        */
/* -------------------------------------------------------------------------- */

function Ribbon2DStage({
  events,
  compact,
}: {
  events: TelemetryEvent[]
  compact?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const energyRef = useRef(0.45)
  const modeRef = useRef<EventType>('pii_redacted')

  useEffect(() => {
    const unsub = pipelineBus.on((type) => {
      energyRef.current = 1.0
      modeRef.current = type
    })
    return unsub
  }, [])

  useEffect(() => {
    if (events[0]) {
      modeRef.current = events[0].event_type
    }
  }, [events])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    let t = 1.4

    const drawRibbon = (
      w: number,
      h: number,
      phase: number,
      ampScale: number,
      thickness: number,
      stops: Array<[number, string]>,
      alpha: number,
      yOffset: number,
    ) => {
      const steps = 84
      const topPts: Array<[number, number]> = []
      const botPts: Array<[number, number]> = []
      const centerY = h * 0.54 + yOffset

      for (let i = 0; i <= steps; i++) {
        const u = i / steps
        const x = u * w
        const env = Math.pow(Math.sin(u * Math.PI), 0.82)
        const wave1 = Math.sin(u * 5.1 - t * 1.45 + phase) * (h * 0.21 * ampScale)
        const wave2 = Math.cos(u * 8.6 + t * 1.1 - phase * 0.7) * (h * 0.08 * ampScale)
        const y = centerY - (wave1 + wave2) * env
        const halfT = thickness * (0.42 + 0.68 * env)
        topPts.push([x, y - halfT])
        botPts.push([x, y + halfT])
      }

      const grad = ctx.createLinearGradient(0, 0, w, 0)
      for (const [pos, col] of stops) {
        grad.addColorStop(pos, col)
      }

      ctx.save()
      ctx.globalAlpha = alpha
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(topPts[0][0], topPts[0][1])
      for (let i = 1; i < topPts.length; i++) {
        ctx.lineTo(topPts[i][0], topPts[i][1])
      }
      for (let i = botPts.length - 1; i >= 0; i--) {
        ctx.lineTo(botPts[i][0], botPts[i][1])
      }
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = canvas.getBoundingClientRect()
      const w = Math.max(320, Math.floor(rect.width))
      const h = Math.max(140, Math.floor(rect.height))
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr)
        canvas.height = Math.floor(h * dpr)
      }

      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, w, h)

      t += 0.022
      energyRef.current += (0.42 - energyRef.current) * 0.045
      const e = energyRef.current
      const mode = modeRef.current

      // Subtle paper dot grid inside stage
      ctx.fillStyle = 'rgba(17, 17, 17, 0.075)'
      const step = 20
      for (let gx = 16; gx < w - 12; gx += step) {
        for (let gy = 16; gy < h - 12; gy += step) {
          const fade = Math.sin((gx / w) * Math.PI) * Math.sin((gy / h) * Math.PI)
          if (fade > 0.18) {
            ctx.beginPath()
            ctx.arc(gx, gy, 1.05, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }

      // 15.0 ms SLA reference hairline
      const slaY = h * 0.22
      ctx.save()
      ctx.strokeStyle = 'rgba(17, 17, 17, 0.11)'
      ctx.setLineDash([4, 5])
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(20, slaY)
      ctx.lineTo(w - 20, slaY)
      ctx.stroke()
      ctx.restore()

      ctx.font = '500 10.5px "JetBrains Mono Variable", monospace'
      ctx.fillStyle = 'rgba(17, 17, 17, 0.45)'
      ctx.fillText('15.0 ms voice-turn SLA budget', 22, slaY - 6)

      // Subtle baseline acoustic formant ticks
      const barCount = compact ? 36 : 52
      const padX = 28
      const usableW = w - padX * 2
      for (let i = 0; i < barCount; i++) {
        const u = i / (barCount - 1)
        const bx = padX + u * usableW
        const env = Math.sin(u * Math.PI)
        const bh = (4 + Math.abs(Math.sin(u * 13 + t * 2.4)) * 14 * (0.6 + e * 0.6)) * env
        ctx.fillStyle = 'rgba(17, 17, 17, 0.09)'
        ctx.fillRect(bx, h - 18 - bh, 2, bh)
      }

      const isBlocked = mode === 'blocked_injection' || mode === 'rate_limited'
      const isCached = mode === 'cache_hit'

      const primaryStops: Array<[number, string]> = isBlocked
        ? [
            [0.0, '#5047C5'],
            [0.32, '#FF7C17'],
            [0.64, '#E4474D'],
            [1.0, '#F0699B'],
          ]
        : isCached
          ? [
              [0.0, '#0073FF'],
              [0.35, '#219E61'],
              [0.7, '#55C336'],
              [1.0, '#0073FF'],
            ]
          : [
              [0.0, '#3587E8'],
              [0.18, '#5047C5'],
              [0.38, '#67CB4C'],
              [0.58, '#FECB4A'],
              [0.76, '#FF8F36'],
              [0.9, '#FE7475'],
              [1.0, '#F0699B'],
            ]

      const secondaryStops: Array<[number, string]> = [
        [0.0, '#0073FF'],
        [0.28, '#55C336'],
        [0.58, '#FFC32D'],
        [0.82, '#FF7C17'],
        [1.0, '#FE5F5F'],
      ]

      const tertiaryStops: Array<[number, string]> = [
        [0.0, '#5047C5'],
        [0.34, '#0073FF'],
        [0.68, '#55C336'],
        [1.0, '#F0699B'],
      ]

      const baseThick = compact ? 11 : 15
      drawRibbon(w, h, 2.35, 0.82 + e * 0.25, baseThick * 0.78, tertiaryStops, 0.72, 12)
      drawRibbon(w, h, 0.95, 1.02 + e * 0.34, baseThick, secondaryStops, 0.85, -4)
      drawRibbon(w, h, 0.0, 0.92 + e * 0.3, baseThick * 0.92, primaryStops, 0.92, 5)

      ctx.restore()
      raf = window.requestAnimationFrame(render)
    }

    render()
    return () => window.cancelAnimationFrame(raf)
  }, [compact])

  return (
    <canvas
      ref={canvasRef}
      aria-label="Bolna live multi-ribbon voice harmonic stage"
      className="block h-full w-full"
    />
  )
}

export function Scene3D({ snapshot, events, compact = false, children }: Scene3DProps) {
  const [webglOk, setWebglOk] = useState<boolean>(() => hasWebGL())
  const lastEvent = events[0] ?? null

  const badgeMeta = useMemo(() => {
    if (!lastEvent) {
      return {
        dot: '#0073FF',
        text: `6.78 ms p50 · ${snapshot.total_turns.toLocaleString()} turns processed`,
      }
    }
    switch (lastEvent.event_type) {
      case 'pii_redacted':
        return {
          dot: '#D97706',
          text: `Indic PII masked · ${lastEvent.latency_ms.toFixed(2)} ms`,
        }
      case 'cache_hit':
        return {
          dot: '#18864B',
          text: `Semantic cache hit · ${lastEvent.latency_ms.toFixed(2)} ms`,
        }
      case 'blocked_injection':
        return {
          dot: '#D92D20',
          text: `Injection clamped (403) · ${lastEvent.latency_ms.toFixed(2)} ms`,
        }
      case 'rate_limited':
        return {
          dot: '#D92D20',
          text: `Burst throttled (429) · ${lastEvent.latency_ms.toFixed(2)} ms`,
        }
      default:
        return {
          dot: '#0073FF',
          text: `Sanitized turn forwarded · ${lastEvent.latency_ms.toFixed(2)} ms`,
        }
    }
  }, [lastEvent, snapshot.total_turns])

  return (
    <div
      className={`relative w-full overflow-hidden rounded-[20px] border border-[#E6E6E4] bg-gradient-to-b from-[#FFFFFF] via-[#FAFAFA] to-[#F5F5F3] ${
        compact ? 'h-[196px]' : 'h-[248px]'
      }`}
    >
      {/* Top subtle studio status bar */}
      <div className="pointer-events-none absolute inset-x-4 top-3.5 z-10 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#E6E6E4] bg-white/90 px-3 py-1 text-[11.5px] font-medium whitespace-nowrap text-[#111111] shadow-2xs backdrop-blur-xs">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: badgeMeta.dot }}
          />
          <span className="font-mono-num">{badgeMeta.text}</span>
        </div>

        <div className="hidden items-center gap-2 rounded-full border border-[#E6E6E4] bg-white/90 px-2.5 py-1 text-[11px] whitespace-nowrap text-[#717178] backdrop-blur-xs sm:inline-flex">
          <span className="font-mono-num">en-IN · hi-IN</span>
          <span className="text-[#D4D4D0]">·</span>
          <span className="font-mono-num">{webglOk ? 'GLSL 60fps' : 'Acoustic 60fps'}</span>
        </div>
      </div>

      {/* Render Custom GLSL THREE.ShaderMaterial when WebGL is available, else High-DPI 2D Ribbon */}
      {webglOk ? (
        <WebGLBoundary onError={() => setWebglOk(false)}>
          <div className="bolna-dot-backdrop absolute inset-0 opacity-60" />
          <Canvas
            dpr={[1, 2]}
            camera={{ position: [0, 0, 3.3], fov: 36 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
            onCreated={({ gl }) => {
              if (!gl.getContext()) setWebglOk(false)
            }}
          >
            <SpectrumRibbonMesh band={0} lastEvent={lastEvent} />
            <SpectrumRibbonMesh band={1} lastEvent={lastEvent} />
            <SpectrumRibbonMesh band={2} lastEvent={lastEvent} />
          </Canvas>
        </WebGLBoundary>
      ) : (
        <Ribbon2DStage events={events} compact={compact} />
      )}

      {/* Optional centered floating Bolna Mic Capsule overlay */}
      {children ? (
        <div className="pointer-events-auto absolute inset-x-0 bottom-3.5 z-10 flex justify-center px-4">
          {children}
        </div>
      ) : null}
    </div>
  )
}
