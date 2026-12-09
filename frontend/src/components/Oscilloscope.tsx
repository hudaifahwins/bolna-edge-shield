import { useEffect, useRef } from 'react'
import { pipelineBus } from '../lib/bus'
import type { EventType, TelemetryEvent } from '../types'

interface OscilloscopeProps {
  events: TelemetryEvent[]
  theme: 'light' | 'dark'
  avgLatencyMs: number
}

interface PulseWave {
  type: EventType
  age: number
  duration: number
}

function signalColor(type: EventType, dark: boolean): string {
  if (type === 'cache_hit') return dark ? '#22c57e' : '#0c7a4b'
  if (type === 'blocked_injection') return dark ? '#ef4b42' : '#c9241b'
  if (type === 'pii_redacted') return dark ? '#f09c2b' : '#b86200'
  if (type === 'rate_limited') return dark ? '#ff5714' : '#e84400'
  return dark ? '#f0efe9' : '#161614'
}

export function Oscilloscope({ events, theme, avgLatencyMs }: OscilloscopeProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const eventsRef = useRef<TelemetryEvent[]>(events)
  const themeRef = useRef(theme)
  eventsRef.current = events
  themeRef.current = theme

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const waves: PulseWave[] = []
    const unsub = pipelineBus.on((type) => {
      waves.push({ type, age: 0, duration: type === 'cache_hit' ? 0.9 : 1.45 })
    })

    let w = 0
    let h = 0
    let dpr = 1
    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = Math.max(1, rect.width)
      h = Math.max(1, rect.height)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)

    let raf = 0
    let last = performance.now()
    let clock = 0

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      clock += dt

      for (let i = waves.length - 1; i >= 0; i--) {
        waves[i].age += dt
        if (waves[i].age >= waves[i].duration) waves.splice(i, 1)
      }

      const dark = themeRef.current === 'dark'
      const ink = dark ? '#f0efe9' : '#161614'
      const inkMuted = dark ? 'rgba(240,239,233,0.34)' : 'rgba(22,22,20,0.36)'
      const slaColor = dark ? '#ff5714' : '#e84400'
      const axisColor = dark ? 'rgba(240,239,233,0.12)' : 'rgba(22,22,20,0.12)'

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      const splitY = Math.round(h * 0.56)

      ctx.strokeStyle = axisColor
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, splitY + 0.5)
      ctx.lineTo(w, splitY + 0.5)
      ctx.stroke()

      // CH-1: Voice-Turn Acoustic Envelope
      const midY = splitY * 0.52
      ctx.strokeStyle = axisColor
      ctx.beginPath()
      ctx.moveTo(0, midY)
      ctx.lineTo(w, midY)
      ctx.stroke()

      const activeWave = waves[waves.length - 1]
      const traceColor = activeWave ? signalColor(activeWave.type, dark) : ink

      ctx.strokeStyle = traceColor
      ctx.lineWidth = 1.5
      ctx.beginPath()
      const samples = Math.min(260, Math.max(120, Math.floor(w / 2.5)))
      for (let i = 0; i <= samples; i++) {
        const nx = i / samples
        const x = nx * w
        let y = Math.sin(nx * 22 + clock * 4.2) * 1.4 + Math.sin(nx * 53 - clock * 7) * 0.6

        for (const wv of waves) {
          const progress = wv.age / wv.duration
          const center = 0.12 + progress * 0.82
          const dist = nx - center
          const env = Math.exp(-(dist * dist) / 0.0085) * (1 - progress * 0.75)

          if (wv.type === 'blocked_injection' || wv.type === 'rate_limited') {
            const sq = Math.sign(Math.sin(nx * 95 + clock * 26))
            y += sq * env * (splitY * 0.34)
          } else if (wv.type === 'cache_hit') {
            y += Math.sin(nx * 60 - clock * 18) * Math.exp(-(dist * dist) / 0.0025) * (1 - progress) * (splitY * 0.32)
          } else if (wv.type === 'pii_redacted') {
            const notch = Math.abs(dist) < 0.03 ? 0.12 : 1
            y += Math.sin(nx * 44 + clock * 14) * env * notch * (splitY * 0.3)
          } else {
            y += (Math.sin(nx * 36 + clock * 12) * 0.7 + Math.sin(nx * 74 - clock * 19) * 0.3) * env * (splitY * 0.28)
          }
        }
        if (i === 0) ctx.moveTo(x, midY + y)
        else ctx.lineTo(x, midY + y)
      }
      ctx.stroke()

      ctx.font = '500 9.5px "IBM Plex Mono", monospace'
      ctx.fillStyle = inkMuted
      ctx.fillText('CH-1 // VOICE TURN ENVELOPE (ASR INGRESS)', 10, 16)
      ctx.fillText(activeWave ? `TRIG: ${activeWave.type.toUpperCase()}` : 'TRIG: ARMED', w - 154, 16)

      // CH-2: Calibrated 0-20ms Stem Plot with 15ms SLA Ceiling
      const botTop = splitY + 18
      const botBottom = h - 14
      const botH = Math.max(20, botBottom - botTop)
      const maxMs = 20
      const slaY = botBottom - (15 / maxMs) * botH

      ctx.save()
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = slaColor
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, slaY)
      ctx.lineTo(w, slaY)
      ctx.stroke()
      ctx.restore()

      ctx.font = '500 9.5px "IBM Plex Mono", monospace'
      ctx.fillStyle = slaColor
      ctx.fillText('15.0 ms EDGE SLA', w - 108, slaY - 4)
      ctx.fillStyle = inkMuted
      ctx.fillText('CH-2 // TURN LATENCY (ms)', 10, splitY + 14)

      const recent = eventsRef.current.slice(0, 36).reverse()
      const slotCount = 36
      const padX = 12
      const usableW = w - padX * 2
      const step = usableW / slotCount

      recent.forEach((ev, idx) => {
        const x = padX + (slotCount - recent.length + idx + 0.5) * step
        const clamped = Math.min(maxMs, Math.max(0.2, ev.latency_ms))
        const barH = (clamped / maxMs) * botH
        const yTop = botBottom - barH
        const col = signalColor(ev.event_type, dark)

        ctx.strokeStyle = col
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(x, botBottom)
        ctx.lineTo(x, yTop)
        ctx.stroke()

        ctx.fillStyle = col
        ctx.fillRect(x - 2, yTop - 2, 4, 4)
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
    <div className="sheet flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--rule)] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="led" style={{ background: 'var(--sig-orange)' }} />
          <span className="micro-label !text-[var(--ink-1)]">Acoustic &amp; Latency Oscilloscope</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
          <span>AVG {avgLatencyMs.toFixed(2)} ms</span>
          <span className="text-[var(--ink-3)]">|</span>
          <span>SCALE 0–20 ms</span>
        </div>
      </div>
      <div ref={wrapRef} className="mm-grid relative flex-1 min-h-[175px]">
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </div>
  )
}
