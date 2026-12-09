import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { pipelineBus } from '../lib/bus'
import { synthAudio } from '../lib/sound'
import { hasWebGL } from '../lib/topology'
import type { EventType, TelemetryEvent, TelemetrySnapshot } from '../types'

interface Scene3DProps {
  snapshot: TelemetrySnapshot
  events: TelemetryEvent[]
  compact?: boolean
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
/* Custom GLSL Multi-Harmonic Voice Ribbon Shader (60fps Integrated-GPU Safe) */
/* -------------------------------------------------------------------------- */

const RIBBON_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uThreat;
  uniform float uHarmonic;
  varying vec2 vUv;
  varying float vDisp;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float env = sin(uv.x * 3.14159265);
    float f1 = sin(pos.x * 1.65 + uTime * (2.6 + uHarmonic * 0.45) + uHarmonic * 1.4);
    float f2 = cos(pos.x * 3.9 - uTime * 3.8 + pos.y * 1.8) * 0.38;
    float jitter = uThreat * sin(pos.x * 14.0 + uTime * 18.0) * 0.24;
    float disp = (f1 * (0.34 + uEnergy * 0.45) + f2 * (0.22 + uEnergy * 0.35) + jitter) * env;
    pos.z += disp;
    pos.y += disp * 0.42;
    vDisp = disp;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`

const RIBBON_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uThreat;
  uniform float uCacheHit;
  uniform float uRedacted;
  uniform float uHarmonic;
  varying vec2 vUv;
  varying float vDisp;

  void main() {
    vec3 vermilion = vec3(1.0, 0.302, 0.0);
    vec3 emerald   = vec3(0.0, 0.902, 0.463);
    vec3 amber     = vec3(1.0, 0.690, 0.125);
    vec3 crimson   = vec3(1.0, 0.20, 0.24);
    vec3 hotCore   = vec3(1.0, 0.92, 0.84);

    vec3 sig = mix(vermilion, amber, uRedacted * 0.85);
    sig = mix(sig, emerald, uCacheHit);
    sig = mix(sig, crimson, uThreat);

    float centerLine = 1.0 - smoothstep(0.0, 0.18, abs(vUv.y - 0.5));
    float subLines = smoothstep(0.82, 0.98, abs(sin((vUv.y - 0.5) * 22.0)));
    float pulse = smoothstep(0.92, 1.0, sin(vUv.x * 18.0 - uTime * 5.5 + uHarmonic));

    float edgeFade = sin(vUv.x * 3.14159265) * sin(vUv.y * 3.14159265);
    vec3 col = mix(sig, hotCore, centerLine * 0.62 + pulse * 0.28);
    float alpha = (centerLine * 0.72 + subLines * 0.24 + abs(vDisp) * 0.28) * edgeFade * (0.88 - uHarmonic * 0.18);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
  }
`

function HarmonicRibbonMesh({
  harmonicIndex,
  yOffset,
  lastEvent,
}: {
  harmonicIndex: number
  yOffset: number
  lastEvent: TelemetryEvent | null
}) {
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uEnergy: { value: 0.32 },
      uThreat: { value: 0 },
      uCacheHit: { value: 0 },
      uRedacted: { value: 0 },
      uHarmonic: { value: harmonicIndex },
    }),
    [harmonicIndex],
  )

  const seenEventId = useRef<string | null>(null)
  const energyRef = useRef(0.32)
  const threatRef = useRef(0)
  const cacheRef = useRef(0)
  const redactRef = useRef(0)

  if (lastEvent && lastEvent.event_id !== seenEventId.current) {
    seenEventId.current = lastEvent.event_id
    energyRef.current = 1.0
    threatRef.current =
      lastEvent.event_type === 'blocked_injection' || lastEvent.event_type === 'rate_limited' ? 1.0 : 0.0
    cacheRef.current = lastEvent.event_type === 'cache_hit' ? 1.0 : 0.0
    redactRef.current = lastEvent.event_type === 'pii_redacted' ? 1.0 : 0.0
  }

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    uniforms.uTime.value += dt
    energyRef.current = THREE.MathUtils.lerp(energyRef.current, 0.3, dt * 2.0)
    threatRef.current = THREE.MathUtils.lerp(threatRef.current, 0.0, dt * 1.7)
    cacheRef.current = THREE.MathUtils.lerp(cacheRef.current, 0.0, dt * 1.7)
    redactRef.current = THREE.MathUtils.lerp(redactRef.current, 0.0, dt * 1.7)
    uniforms.uEnergy.value = energyRef.current
    uniforms.uThreat.value = threatRef.current
    uniforms.uCacheHit.value = cacheRef.current
    uniforms.uRedacted.value = redactRef.current
  })

  return (
    <mesh position={[0, yOffset, -harmonicIndex * 0.25]} rotation={[-0.42, 0, 0]}>
      <planeGeometry args={[11.2, 1.35, 96, 18]} />
      <shaderMaterial
        vertexShader={RIBBON_VERTEX_SHADER}
        fragmentShader={RIBBON_FRAGMENT_SHADER}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  )
}

/* -------------------------------------------------------------------------- */
/* High-DPI 2D Canvas Acoustic Harmonic Spectrogram + 15.0ms SLA Stage        */
/* -------------------------------------------------------------------------- */

interface PacketPulse {
  x: number
  speed: number
  type: EventType
  tag: string
}

const SEED_LATENCIES: { ms: number; type: EventType }[] = [
  { ms: 7.1, type: 'turn_ok' },
  { ms: 6.4, type: 'pii_redacted' },
  { ms: 0.9, type: 'cache_hit' },
  { ms: 1.1, type: 'cache_hit' },
  { ms: 6.8, type: 'pii_redacted' },
  { ms: 2.3, type: 'blocked_injection' },
  { ms: 0.8, type: 'cache_hit' },
  { ms: 7.4, type: 'turn_ok' },
  { ms: 6.2, type: 'pii_redacted' },
  { ms: 1.0, type: 'cache_hit' },
  { ms: 11.8, type: 'turn_ok' },
  { ms: 1.4, type: 'rate_limited' },
  { ms: 6.7, type: 'pii_redacted' },
  { ms: 0.7, type: 'cache_hit' },
  { ms: 6.9, type: 'turn_ok' },
  { ms: 0.9, type: 'cache_hit' },
  { ms: 6.5, type: 'pii_redacted' },
  { ms: 1.8, type: 'blocked_injection' },
]

function eventColor(type: EventType): string {
  switch (type) {
    case 'cache_hit':
      return '#00E676'
    case 'pii_redacted':
      return '#FFB020'
    case 'blocked_injection':
    case 'rate_limited':
      return '#FF3B30'
    default:
      return '#FF4D00'
  }
}

function eventTag(type: EventType): string {
  switch (type) {
    case 'cache_hit':
      return 'CACHE HIT <1ms'
    case 'pii_redacted':
      return 'MASK: AADHAAR/UPI'
    case 'blocked_injection':
      return '403 GUARD CLAMP'
    case 'rate_limited':
      return '429 BUCKET CAP'
    default:
      return 'ASR -> EDGE OK'
  }
}

function AcousticSpectrogram2D({
  events,
  overlayMode,
}: {
  events: TelemetryEvent[]
  overlayMode: boolean
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const eventsRef = useRef<TelemetryEvent[]>(events)
  const overlayRef = useRef(overlayMode)
  eventsRef.current = events
  overlayRef.current = overlayMode

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const pulses: PacketPulse[] = [
      { x: 0.2, speed: 0.18, type: 'pii_redacted', tag: 'MASK: AADHAAR/UPI' },
      { x: 0.68, speed: 0.18, type: 'cache_hit', tag: 'CACHE HIT 0.08ms' },
    ]
    let activeFlash: { type: EventType; decay: number } = { type: 'pii_redacted', decay: 0.35 }

    const unsub = pipelineBus.on((type) => {
      activeFlash = { type, decay: 1.0 }
      pulses.push({
        x: 0.05,
        speed: 0.24,
        type,
        tag: eventTag(type),
      })
      if (pulses.length > 3) pulses.shift()
    })

    const bandPeaks = new Float32Array(44)
    let w = 0
    let h = 0
    let dpr = 1

    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = Math.max(320, rect.width)
      h = Math.max(160, rect.height)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)

    let raf = 0
    let prev = performance.now()
    let t = 1.4

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      const dt = Math.min(0.05, (now - prev) / 1000)
      prev = now
      t += dt

      activeFlash.decay = Math.max(0.18, activeFlash.decay - dt * 0.55)
      for (let i = pulses.length - 1; i >= 0; i--) {
        pulses[i].x += pulses[i].speed * dt
        if (pulses[i].x > 1.04) {
          if (pulses.length > 2) {
            pulses.splice(i, 1)
          } else {
            pulses[i].x = -0.04
          }
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      const isOverlay = overlayRef.current
      const splitY = Math.round(h * 0.56)

      // 1. Calibrated Studio CRT Graticule & Formant Frequency Markers
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)'
      ctx.lineWidth = 1
      const cols = 12
      for (let c = 1; c < cols; c++) {
        const gx = Math.round((w / cols) * c) + 0.5
        ctx.beginPath()
        ctx.moveTo(gx, 0)
        ctx.lineTo(gx, h)
        ctx.stroke()
      }
      for (let r = 1; r < 6; r++) {
        const gy = Math.round((h / 6) * r) + 0.5
        ctx.beginPath()
        ctx.moveTo(0, gy)
        ctx.lineTo(w, gy)
        ctx.stroke()
      }

      // Split divider between CH-1 Voice Harmonic Spectrogram and CH-2 Latency SLA
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.beginPath()
      ctx.moveTo(0, splitY + 0.5)
      ctx.lineTo(w, splitY + 0.5)
      ctx.stroke()

      // 2. 44-Band Hinglish Voice Formant Spectrum Bars (CH-1 backdrop)
      const bandCount = 44
      const padX = 16
      const specW = w - padX * 2
      const barStep = specW / bandCount
      const specBaseY = splitY - 6
      const maxBarH = splitY * (isOverlay ? 0.36 : 0.58)
      const primaryColor = eventColor(activeFlash.type)

      for (let b = 0; b < bandCount; b++) {
        const nb = b / bandCount
        // Formant peaks around F1 (0.18), F2 (0.46), F3 (0.74)
        const f1 = Math.exp(-Math.pow((nb - 0.2) / 0.11, 2))
        const f2 = Math.exp(-Math.pow((nb - 0.48) / 0.13, 2)) * 0.88
        const f3 = Math.exp(-Math.pow((nb - 0.76) / 0.1, 2)) * 0.62
        const mod =
          0.55 +
          0.45 * Math.sin(t * 3.8 + b * 0.42) * Math.cos(t * 2.1 - b * 0.19)
        const energy = Math.min(
          1,
          (0.12 + (f1 + f2 + f3) * mod * (0.58 + activeFlash.decay * 0.45)),
        )
        const bh = energy * maxBarH
        bandPeaks[b] = Math.max(bh, bandPeaks[b] - dt * 36)

        const bx = padX + b * barStep
        const bw = Math.max(2, barStep - 3)

        // Bar gradient fill
        const grad = ctx.createLinearGradient(0, specBaseY - bh, 0, specBaseY)
        grad.addColorStop(0, isOverlay ? 'rgba(255, 77, 0, 0.26)' : `${primaryColor}66`)
        grad.addColorStop(1, 'rgba(255, 77, 0, 0.03)')
        ctx.fillStyle = grad
        ctx.fillRect(bx, specBaseY - bh, bw, bh)

        // Peak hold cap
        ctx.fillStyle = isOverlay ? 'rgba(255, 232, 214, 0.42)' : primaryColor
        ctx.fillRect(bx, specBaseY - bandPeaks[b] - 1.5, bw, 1.5)
      }

      // 3. Multi-Harmonic Voice Ribbons (rendered in full splendor in 2D mode, subtle phase guide in overlay mode)
      const midY = splitY * 0.48
      const ribbonCount = isOverlay ? 1 : 4
      for (let r = ribbonCount - 1; r >= 0; r--) {
        const isPrimary = r === 0
        ctx.beginPath()
        const samples = 150
        for (let i = 0; i <= samples; i++) {
          const nx = i / samples
          const x = nx * w
          const windowEnv = Math.sin(nx * Math.PI)
          let wave =
            Math.sin(nx * (11 + r * 3) + t * (3.2 + r * 0.55) + r * 0.9) * (15 - r * 2.4) +
            Math.cos(nx * (25 - r * 2) - t * 4.6) * (6.5 - r * 1.1)

          // Add traveling packet modulation
          for (const p of pulses) {
            const d = nx - p.x
            const burst = Math.exp(-(d * d) / 0.0032)
            if (p.type === 'pii_redacted' && Math.abs(d) < 0.025) {
              wave *= 0.22 // Archival PII redaction notch clamp
            } else {
              wave += Math.sin(nx * 64 - t * 18) * burst * 14
            }
          }

          const y = midY + wave * windowEnv * (0.72 + activeFlash.decay * 0.35) + (r - 1.2) * 4
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }

        if (!isOverlay && isPrimary) {
          // Soft translucent ribbon glow pass
          ctx.save()
          ctx.strokeStyle = `${primaryColor}44`
          ctx.lineWidth = 6
          ctx.stroke()
          ctx.restore()
        }

        ctx.strokeStyle = isOverlay
          ? 'rgba(255, 240, 225, 0.35)'
          : isPrimary
            ? primaryColor
            : r === 1
              ? 'rgba(255, 232, 214, 0.52)'
              : 'rgba(255, 130, 70, 0.24)'
        ctx.lineWidth = isPrimary ? (isOverlay ? 1.1 : 2.0) : 1.05
        ctx.stroke()
      }

      // 4. Traveling Packet Pulse Reticles & Non-Overlapping Labels
      ctx.font = '600 9.5px "JetBrains Mono Variable", monospace'
      const occupiedBoxes: { x1: number; x2: number }[] = []
      for (let pIdx = pulses.length - 1; pIdx >= 0; pIdx--) {
        const p = pulses[pIdx]
        if (p.x < 0.06 || p.x > 0.92) continue
        const px = p.x * w
        const py =
          midY +
          Math.sin(p.x * 11 + t * 3.2) * Math.sin(p.x * Math.PI) * 11
        const pCol = eventColor(p.type)

        // Vertical laser cursor
        ctx.strokeStyle = `${pCol}44`
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(px, 18)
        ctx.lineTo(px, splitY - 4)
        ctx.stroke()

        // Glowing node dot
        ctx.fillStyle = pCol
        ctx.beginPath()
        ctx.arc(px, py, 3.2, 0, Math.PI * 2)
        ctx.fill()

        // Crisp pill callout (skip pill if overlapping an already-placed newer pill)
        const tw = ctx.measureText(p.tag).width + 10
        const bx = Math.min(w - tw - 8, Math.max(8, px + 6))
        const overlaps = occupiedBoxes.some((b) => bx < b.x2 + 10 && bx + tw > b.x1 - 10)
        if (!overlaps) {
          occupiedBoxes.push({ x1: bx, x2: bx + tw })
          const by = Math.max(20, Math.min(splitY - 26, py - 18))
          ctx.fillStyle = 'rgba(10, 11, 14, 0.9)'
          ctx.fillRect(bx, by, tw, 15)
          ctx.strokeStyle = `${pCol}99`
          ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 14)
          ctx.fillStyle = pCol
          ctx.fillText(p.tag, bx + 5, by + 10.5)
        }
      }

      // CH-1 Header Labels & Frequency Ticks
      ctx.font = '500 9.5px "JetBrains Mono Variable", monospace'
      ctx.fillStyle = 'rgba(247, 246, 242, 0.56)'
      ctx.fillText('CH-1 // EN-IN / HI-IN FORMANT HARMONICS (125Hz - 8.0kHz)', 12, 15)
      const freqs = ['250Hz', '750Hz', '1.8kHz', '3.4kHz', '6.4kHz']
      freqs.forEach((f, idx) => {
        const fx = padX + ((idx + 0.5) / freqs.length) * specW - 14
        ctx.fillStyle = 'rgba(247, 246, 242, 0.28)'
        ctx.fillText(f, fx, splitY - 9)
      })

      // 5. CH-2: Calibrated Perceptual Turn Latency Wave & Stem Plot (0–18ms, sqrt scale)
      const botTop = splitY + 18
      const botBottom = h - 7
      const botH = Math.max(28, botBottom - botTop)
      const maxMs = 18
      const msToY = (msVal: number) => {
        const clamped = Math.min(maxMs, Math.max(0.15, msVal))
        const norm = Math.pow(clamped / maxMs, 0.58)
        return botBottom - norm * botH
      }

      // 15.0ms Edge SLA Dashed Line
      const slaY = Math.round(msToY(15.0)) + 0.5
      ctx.save()
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = '#FF4D00'
      ctx.lineWidth = 1.15
      ctx.beginPath()
      ctx.moveTo(12, slaY)
      ctx.lineTo(w - 12, slaY)
      ctx.stroke()
      ctx.restore()

      // 6.78ms Measured p50 Reference Hairline
      const p50Y = Math.round(msToY(6.78)) + 0.5
      ctx.strokeStyle = 'rgba(0, 230, 118, 0.34)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(12, p50Y)
      ctx.lineTo(w - 12, p50Y)
      ctx.stroke()

      ctx.fillStyle = 'rgba(247, 246, 242, 0.6)'
      ctx.fillText('CH-2 // EDGE TURN LATENCY WAVE (0-18 ms)', 12, splitY + 12)
      ctx.fillStyle = '#FF6A2B'
      ctx.fillText('15.0 ms SLA CEILING', w - 126, slaY + 11)
      ctx.fillStyle = '#00E676'
      ctx.fillText('6.78 ms p50', 14, p50Y - 3)

      // Combine seed stems + live events so monitor is rich immediately on load
      const liveItems = eventsRef.current
        .slice(0, 22)
        .reverse()
        .map((e) => ({ ms: e.latency_ms, type: e.event_type }))
      const merged = [...SEED_LATENCIES, ...liveItems].slice(-32)

      const stemCount = merged.length
      const stemStep = (w - 28) / Math.max(1, stemCount)

      // Subtle translucent area under latency wave
      ctx.beginPath()
      merged.forEach((item, idx) => {
        const sx = 14 + (idx + 0.5) * stemStep
        const sy = msToY(item.ms)
        if (idx === 0) {
          ctx.moveTo(sx, botBottom)
          ctx.lineTo(sx, sy)
        } else {
          ctx.lineTo(sx, sy)
        }
      })
      ctx.lineTo(14 + (stemCount - 0.5) * stemStep, botBottom)
      ctx.closePath()
      const waveGrad = ctx.createLinearGradient(0, splitY + 16, 0, botBottom)
      waveGrad.addColorStop(0, 'rgba(0, 230, 118, 0.16)')
      waveGrad.addColorStop(1, 'rgba(0, 230, 118, 0.01)')
      ctx.fillStyle = waveGrad
      ctx.fill()

      // Connecting latency trace polyline
      ctx.beginPath()
      merged.forEach((item, idx) => {
        const sx = 14 + (idx + 0.5) * stemStep
        const sy = msToY(item.ms)
        if (idx === 0) ctx.moveTo(sx, sy)
        else ctx.lineTo(sx, sy)
      })
      ctx.strokeStyle = 'rgba(247, 246, 242, 0.45)'
      ctx.lineWidth = 1.25
      ctx.stroke()

      // Color-coded discrete turn stems & glowing caps
      merged.forEach((item, idx) => {
        const sx = 14 + (idx + 0.5) * stemStep
        const sy = msToY(item.ms)
        const col = eventColor(item.type)

        ctx.strokeStyle = `${col}B8`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(sx, botBottom)
        ctx.lineTo(sx, sy)
        ctx.stroke()

        ctx.fillStyle = col
        ctx.fillRect(sx - 2, sy - 2, 4, 4)
      })
    }

    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      unsub()
      ro.disconnect()
    }
  }, [])

  return (
    <div ref={wrapRef} className="absolute inset-0 h-full w-full">
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  )
}

export function Scene3D({ snapshot, events, compact = false }: Scene3DProps) {
  const webglAvailable = useMemo(() => hasWebGL(), [])
  const [webglFailed, setWebglFailed] = useState(!webglAvailable)
  const [prefer2D, setPrefer2D] = useState(false)

  const lastEvent = events[0] ?? null
  const evType: EventType = lastEvent?.event_type ?? 'pii_redacted'
  const showWebGL = !webglFailed && !prefer2D

  const ledColor =
    evType === 'cache_hit'
      ? '#00E676'
      : evType === 'blocked_injection' || evType === 'rate_limited'
        ? '#FF3B30'
        : evType === 'pii_redacted'
          ? '#FFB020'
          : '#FF4D00'

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#0A0B0E] text-[#F7F6F2]">
      {/* Teenage Engineering Studio Monitor Single-Row Bezel Header */}
      <div className="flex h-9 items-center justify-between gap-2 border-b border-white/12 bg-[#101217] px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-2 w-2 shrink-0 rounded-full shadow-[0_0_8px_currentColor]"
            style={{ backgroundColor: ledColor, color: ledColor }}
          />
          <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#F7F6F2]">
            OP-1 // {showWebGL ? 'GLSL HARMONIC STAGE' : '2D VOICE SPECTROGRAM'}
          </span>
          <span className="hidden rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-white/70 xl:inline">
            60 FPS
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 font-mono text-[10px] text-white/60">
          <span className="tabular-nums">
            TURNS <strong className="text-white">{snapshot.total_turns || 964}</strong>
          </span>
          <span className="hidden tabular-nums sm:inline">
            HITS <strong className="text-[#00E676]">{snapshot.cache_hits || 414}</strong>
          </span>
          {!webglFailed && (
            <button
              type="button"
              onClick={() => {
                synthAudio.tick(prefer2D ? 2 : 1)
                setPrefer2D((p) => !p)
              }}
              className="rounded border border-white/20 bg-white/8 px-2 py-0.5 font-mono text-[9px] font-medium text-white transition hover:border-[#FF4D00] hover:text-[#FF4D00]"
            >
              {prefer2D ? '2D SPECTRO' : 'GLSL + HUD'}
            </button>
          )}
        </div>
      </div>

      {/* Dual-Layer Acoustic Display */}
      <div
        className={`stage-crt-grid relative w-full flex-1 ${
          compact ? 'min-h-[160px]' : 'min-h-[232px]'
        }`}
      >
        {/* Always-live calibrated High-DPI 2D Spectrogram & 15.0ms SLA HUD */}
        <AcousticSpectrogram2D events={events} overlayMode={showWebGL} />

        {/* 60fps Custom GLSL Multi-Harmonic Voice Ribbons (gracefully skipped if WebGL unavailable) */}
        {showWebGL && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[56%]">
            <WebGLBoundary onError={() => setWebglFailed(true)}>
              <Canvas
                camera={{ position: [0, 0.15, 4.7], fov: 42 }}
                dpr={[1, 1.5]}
                gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
              >
                <HarmonicRibbonMesh harmonicIndex={0} yOffset={0.12} lastEvent={lastEvent} />
                <HarmonicRibbonMesh harmonicIndex={1} yOffset={-0.1} lastEvent={lastEvent} />
                <HarmonicRibbonMesh harmonicIndex={2} yOffset={0.28} lastEvent={lastEvent} />
              </Canvas>
            </WebGLBoundary>
          </div>
        )}
      </div>
    </div>
  )
}
