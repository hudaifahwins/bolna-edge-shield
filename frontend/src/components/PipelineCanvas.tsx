import { useEffect, useRef } from 'react'
import { pipelineBus } from '../lib/bus'
import {
  BURSTS,
  COLORS,
  LLM_NODE_OFFSET,
  NODES,
  PATHS,
  PATH_END,
  pathPoint,
  samplePath,
  type FlowMode,
  type Vec3,
} from '../lib/topology'
import type { EventType, NodeStats } from '../types'

interface PipelineCanvasProps {
  statsRef: { current: NodeStats }
  onFps?: (fps: number) => void
}

interface Particle {
  path: number
  u: number
  speed: number
  dir: number
  color: string
  size: number
  stopAt: number
  mode: FlowMode
  ambient: boolean
  lead: boolean
  recolored: boolean
  trail: number[]
  alive: boolean
}

interface Spark {
  p: Vec3
  v: Vec3
  life: number
  max: number
  color: string
  px: number
  py: number
  hasPrev: boolean
}

interface Shock {
  p: Vec3
  color: string
  age: number
  max: number
  radius: number
}

interface Projected {
  x: number
  y: number
  f: number
  d: number
}

const rgbCache = new Map<string, [number, number, number]>()

function rgba(hex: string, alpha: number): string {
  let c = rgbCache.get(hex)
  if (!c) {
    const h = hex.replace('#', '')
    c = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    rgbCache.set(hex, c)
  }
  const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha
  return `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`
}

const spriteCache = new Map<string, HTMLCanvasElement>()

function glowSprite(color: string): HTMLCanvasElement {
  const cached = spriteCache.get(color)
  if (cached) return cached
  const size = 64
  const sprite = document.createElement('canvas')
  sprite.width = size
  sprite.height = size
  const sctx = sprite.getContext('2d')
  if (sctx) {
    const g = sctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    g.addColorStop(0, rgba(color, 1))
    g.addColorStop(0.18, rgba(color, 0.55))
    g.addColorStop(0.5, rgba(color, 0.12))
    g.addColorStop(1, rgba(color, 0))
    sctx.fillStyle = g
    sctx.fillRect(0, 0, size, size)
  }
  spriteCache.set(color, sprite)
  return sprite
}

const CUBE_VERTS: Vec3[] = [
  { x: -1, y: -1, z: -1 }, { x: 1, y: -1, z: -1 }, { x: 1, y: 1, z: -1 }, { x: -1, y: 1, z: -1 },
  { x: -1, y: -1, z: 1 }, { x: 1, y: -1, z: 1 }, { x: 1, y: 1, z: 1 }, { x: -1, y: 1, z: 1 },
]
const CUBE_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7],
]
const TOKEN_CAPACITY = 12
const FLOOR_Y = -2.45

export function PipelineCanvas({ statsRef, onFps }: PipelineCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const onFpsRef = useRef(onFps)
  onFpsRef.current = onFps

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const textCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string }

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

    const pathSamples = PATHS.map((p) => samplePath(p, 140))
    const particles: Particle[] = []
    const sparks: Spark[] = []
    const shocks: Shock[] = []
    const flashes = NODES.map((n) => ({ v: 0, color: n.color }))
    let tokens = TOKEN_CAPACITY
    let activity = 0
    let ambientAcc = 0
    let time = 0

    const cam = { dragYaw: 0, dragPitch: 0, targetYaw: 0, targetPitch: 0 }

    const flash = (idx: number, color: string, amount: number) => {
      const f = flashes[idx]
      f.v = Math.min(1.5, f.v + amount)
      f.color = color
    }
    const addShock = (p: Vec3, color: string, radius: number, max: number) => {
      shocks.push({ p: { ...p }, color, age: 0, max, radius })
    }
    const addSparks = (p: Vec3, color: string, n: number, power: number) => {
      for (let i = 0; i < n; i++) {
        const th = Math.random() * Math.PI * 2
        const ph = (Math.random() - 0.5) * Math.PI
        const sp = power * (0.6 + Math.random())
        sparks.push({
          p: { ...p },
          v: { x: Math.cos(th) * Math.cos(ph) * sp, y: Math.sin(ph) * sp, z: Math.sin(th) * Math.cos(ph) * sp },
          life: 0,
          max: 0.45 + Math.random() * 0.6,
          color,
          px: 0,
          py: 0,
          hasPrev: false,
        })
      }
    }

    const spawnBurst = (type: EventType) => {
      const spec = BURSTS[type]
      activity = Math.min(1.4, activity + 0.6)
      const basePath = Math.floor(Math.random() * PATHS.length)
      const fanOut = spec.mode === 'pass' || spec.mode === 'redact'
      for (let i = 0; i < spec.count; i++) {
        particles.push({
          path: fanOut ? (basePath + i) % PATHS.length : basePath,
          u: -i * 0.06,
          speed: spec.speed * (0.92 + Math.random() * 0.16),
          dir: 1,
          color: spec.color,
          size: 2.3 + Math.random() * 1.5,
          stopAt: spec.stopAt,
          mode: spec.mode,
          ambient: false,
          lead: i === 0,
          recolored: false,
          trail: [],
          alive: true,
        })
      }
      flash(0, spec.mode === 'redact' ? COLORS.sky : spec.color, 0.7)
      tokens = Math.max(0, tokens - (type === 'rate_limited' ? TOKEN_CAPACITY : 1.5))
    }
    const unsubscribe = pipelineBus.on(spawnBurst)

    // ---------- pointer orbit ----------
    let dragging = false
    let lastX = 0
    let lastY = 0
    const onDown = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      canvas.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging) return
      cam.targetYaw = Math.max(-1.3, Math.min(1.3, cam.targetYaw + (e.clientX - lastX) * 0.006))
      cam.targetPitch = Math.max(-0.28, Math.min(0.45, cam.targetPitch + (e.clientY - lastY) * 0.004))
      lastX = e.clientX
      lastY = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      dragging = false
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    }
    const onDbl = () => {
      cam.targetYaw = 0
      cam.targetPitch = 0
    }
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('dblclick', onDbl)

    let raf = 0
    let last = performance.now()
    let fpsAcc = 0
    let fpsFrames = 0

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      time += dt
      fpsAcc += dt
      fpsFrames++
      if (fpsAcc >= 0.5) {
        onFpsRef.current?.(fpsFrames / fpsAcc)
        fpsAcc = 0
        fpsFrames = 0
      }

      activity *= Math.exp(-dt * 0.9)
      tokens = Math.min(TOKEN_CAPACITY, tokens + dt * 3)
      for (const f of flashes) f.v *= Math.exp(-dt * 2.6)

      // ---------- camera ----------
      cam.dragYaw += (cam.targetYaw - cam.dragYaw) * Math.min(1, dt * 6)
      cam.dragPitch += (cam.targetPitch - cam.dragPitch) * Math.min(1, dt * 6)
      const yaw = Math.sin(time * 0.12) * 0.34 + cam.dragYaw
      const pitch = 0.3 + Math.sin(time * 0.09) * 0.05 + cam.dragPitch
      const cyw = Math.cos(yaw)
      const syw = Math.sin(yaw)
      const cp = Math.cos(pitch)
      const sp = Math.sin(pitch)
      const camDist = 11.5
      const focal = Math.min(w * 0.8, h * 1.75)
      const cx = w / 2
      const cy = h * 0.52
      const refScale = focal / camDist

      const proj = (p: Vec3): Projected => {
        const x = p.x * cyw - p.z * syw
        const z = p.x * syw + p.z * cyw
        const y2 = p.y * cp + z * sp
        const z2 = -p.y * sp + z * cp
        const d = Math.max(0.5, z2 + camDist)
        const f = focal / d
        return { x: cx + x * f, y: cy - y2 * f, f, d }
      }

      const ring = (
        c: Vec3,
        r: number,
        spin: number,
        tilt: number,
        color: string,
        alpha: number,
        lw: number,
        seg: number,
        dash?: number[],
      ) => {
        const ct = Math.cos(tilt)
        const st = Math.sin(tilt)
        const cs = Math.cos(spin)
        const ss = Math.sin(spin)
        ctx.beginPath()
        for (let k = 0; k <= seg; k++) {
          const a = (k / seg) * Math.PI * 2
          const lx = Math.cos(a) * r
          const ly = Math.sin(a) * r
          const y1 = ly * ct
          const z1 = ly * st
          const x2 = lx * cs + z1 * ss
          const z2 = -lx * ss + z1 * cs
          const pp = proj({ x: c.x + x2, y: c.y + y1, z: c.z + z2 })
          if (k === 0) ctx.moveTo(pp.x, pp.y)
          else ctx.lineTo(pp.x, pp.y)
        }
        ctx.strokeStyle = rgba(color, alpha)
        ctx.lineWidth = lw
        ctx.setLineDash(dash ?? [])
        ctx.stroke()
        ctx.setLineDash([])
      }

      const sprite = (x: number, y: number, size: number, color: string, alpha: number) => {
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
        ctx.drawImage(glowSprite(color), x - size / 2, y - size / 2, size, size)
        ctx.globalAlpha = 1
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      // ---------- floor grid ----------
      ctx.globalCompositeOperation = 'source-over'
      ctx.lineWidth = 1
      for (let gx = -8; gx <= 8; gx++) {
        for (let s = 0; s < 8; s++) {
          const z0 = -5 + (s / 8) * 10
          const z1 = -5 + ((s + 1) / 8) * 10
          const a = proj({ x: gx, y: FLOOR_Y, z: z0 })
          const b = proj({ x: gx, y: FLOOR_Y, z: z1 })
          const fade = Math.max(0, 1 - Math.abs((z0 + z1) / 2) / 5) * Math.max(0, 1 - Math.abs(gx) / 8.5)
          ctx.strokeStyle = `rgba(255,255,255,${(0.07 * fade).toFixed(3)})`
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
      }
      for (let gz = -5; gz <= 5; gz++) {
        for (let s = 0; s < 8; s++) {
          const x0 = -8 + (s / 8) * 16
          const x1 = -8 + ((s + 1) / 8) * 16
          const a = proj({ x: x0, y: FLOOR_Y, z: gz })
          const b = proj({ x: x1, y: FLOOR_Y, z: gz })
          const fade = Math.max(0, 1 - Math.abs(gz) / 5.5) * Math.max(0, 1 - Math.abs((x0 + x1) / 2) / 8.5)
          ctx.strokeStyle = `rgba(255,255,255,${(0.07 * fade).toFixed(3)})`
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
      }

      // radar under the firewall
      const fw = NODES[2].pos
      const radarCenter = { x: fw.x, y: FLOOR_Y, z: fw.z }
      for (const r of [1.4, 2.8, 4.2]) {
        ring(radarCenter, r, 0, Math.PI / 2, COLORS.amber, 0.06 + flashes[2].v * 0.06, 1, 72)
      }
      const sweep = time * 0.9
      const sweepEnd = proj({ x: fw.x + Math.cos(sweep) * 4.2, y: FLOOR_Y, z: fw.z + Math.sin(sweep) * 4.2 })
      const sweepStart = proj(radarCenter)
      const sweepGrad = ctx.createLinearGradient(sweepStart.x, sweepStart.y, sweepEnd.x, sweepEnd.y)
      sweepGrad.addColorStop(0, rgba(COLORS.amber, 0.25))
      sweepGrad.addColorStop(1, rgba(COLORS.amber, 0))
      ctx.strokeStyle = sweepGrad
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(sweepStart.x, sweepStart.y)
      ctx.lineTo(sweepEnd.x, sweepEnd.y)
      ctx.stroke()

      // node drop-lines to the floor
      for (const node of NODES) {
        const top = proj({ x: node.pos.x, y: node.pos.y - node.radius, z: node.pos.z })
        const bottom = proj({ x: node.pos.x, y: FLOOR_Y, z: node.pos.z })
        const g = ctx.createLinearGradient(top.x, top.y, bottom.x, bottom.y)
        g.addColorStop(0, rgba(node.color, 0.22))
        g.addColorStop(1, rgba(node.color, 0))
        ctx.strokeStyle = g
        ctx.lineWidth = 1
        ctx.setLineDash([2, 4])
        ctx.beginPath()
        ctx.moveTo(top.x, top.y)
        ctx.lineTo(bottom.x, bottom.y)
        ctx.stroke()
        ctx.setLineDash([])
        const shadowR = node.radius * bottom.f * 1.3
        ctx.fillStyle = rgba(node.color, 0.05 + flashes[NODES.indexOf(node)].v * 0.08)
        ctx.beginPath()
        ctx.ellipse(bottom.x, bottom.y, shadowR, shadowR * Math.max(0.12, Math.abs(sp)), 0, 0, Math.PI * 2)
        ctx.fill()
      }

      ctx.globalCompositeOperation = 'lighter'

      // ---------- splines ----------
      pathSamples.forEach((samples) => {
        const pts = samples.map(proj)
        ctx.beginPath()
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
        ctx.strokeStyle = 'rgba(255,255,255,0.06)'
        ctx.lineWidth = 5
        ctx.stroke()
        const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y)
        grad.addColorStop(0, rgba(COLORS.sky, 0.45))
        grad.addColorStop(0.5, rgba(COLORS.amber, 0.3))
        grad.addColorStop(0.75, rgba(COLORS.emerald, 0.35))
        grad.addColorStop(1, rgba(COLORS.violet, 0.45))
        ctx.strokeStyle = grad
        ctx.lineWidth = 1.2
        ctx.stroke()
        ctx.setLineDash([1.5, 12])
        ctx.lineDashOffset = -time * 36
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'
        ctx.lineWidth = 1.4
        ctx.stroke()
        ctx.setLineDash([])
      })

      // ---------- shockwaves ----------
      for (let i = shocks.length - 1; i >= 0; i--) {
        const s = shocks[i]
        s.age += dt
        const t = s.age / s.max
        if (t >= 1) {
          shocks.splice(i, 1)
          continue
        }
        const ease = 1 - Math.pow(1 - t, 3)
        const alpha = Math.pow(1 - t, 1.6)
        ring(s.p, 0.2 + s.radius * ease, time, Math.PI / 2, s.color, alpha * 0.9, 2.2, 64)
        ring(s.p, 0.1 + s.radius * 0.7 * ease, -time, Math.PI / 2.4, s.color, alpha * 0.5, 1.2, 64)
        const c = proj(s.p)
        sprite(c.x, c.y, (1.6 + s.radius * 2 * ease) * c.f * 0.9, s.color, alpha * 0.35)
      }

      // ---------- nodes (far → near) ----------
      const order = NODES.map((n, i) => ({ n, i, p: proj(n.pos) })).sort((a, b) => b.p.d - a.p.d)
      for (const { n, i, p } of order) {
        const fl = flashes[i]
        const col = fl.v > 0.08 ? fl.color : n.color
        const s = p.f / refScale
        sprite(p.x, p.y, n.radius * p.f * (4.2 + fl.v * 2.5), col, 0.35 + fl.v * 0.5)
        sprite(p.x, p.y, n.radius * p.f * 1.4, '#ffffff', 0.12 + fl.v * 0.25)

        if (n.kind === 'client') {
          ring(n.pos, n.radius, time * 0.8, 0.9, col, 0.75, 1.4, 56)
          ring(n.pos, n.radius * 1.3, -time * 0.5, -0.6, col, 0.35, 1, 56, [3, 5])
          const bars = 40
          const baseR = n.radius * p.f * 1.55
          for (let k = 0; k < bars; k++) {
            const a = (k / bars) * Math.PI * 2 + time * 0.2
            const amp = (Math.sin(time * 7 + k * 0.9) * 0.5 + 0.5) * (Math.sin(time * 2.3 + k * 0.33) * 0.5 + 0.5)
            const len = (3 + amp * (5 + activity * 16)) * s
            ctx.strokeStyle = rgba(col, 0.35 + amp * 0.5)
            ctx.lineWidth = 1.6 * s
            ctx.beginPath()
            ctx.moveTo(p.x + Math.cos(a) * baseR, p.y + Math.sin(a) * baseR)
            ctx.lineTo(p.x + Math.cos(a) * (baseR + len), p.y + Math.sin(a) * (baseR + len))
            ctx.stroke()
          }
        } else if (n.kind === 'limiter') {
          ring(n.pos, n.radius, time * 0.4, 0.25, col, 0.55, 1.2, 48)
          for (let k = 0; k < TOKEN_CAPACITY; k++) {
            const a = (k / TOKEN_CAPACITY) * Math.PI * 2 - time * 0.6
            const tp = proj({
              x: n.pos.x + Math.cos(a) * n.radius * 1.25,
              y: n.pos.y + Math.sin(a) * n.radius * 1.25 * 0.35,
              z: n.pos.z + Math.sin(a) * n.radius * 1.25,
            })
            const filled = k < Math.floor(tokens)
            sprite(tp.x, tp.y, (filled ? 14 : 8) * s, filled ? COLORS.fuchsia : '#52525b', filled ? 0.95 : 0.5)
          }
        } else if (n.kind === 'firewall') {
          ring(n.pos, n.radius, time * 0.7, 0.35, col, 0.9, 1.6, 6)
          ring(n.pos, n.radius * 0.72, -time * 1.1, -0.3, col, 0.6, 1.2, 6)
          ring(n.pos, n.radius * 1.35, time * 0.25, Math.PI / 2, col, 0.3, 1, 64, [2, 6])
          ring(n.pos, n.radius * 1.05, time * 0.5, 1.2, col, 0.25 + fl.v * 0.5, 1, 6)
        } else if (n.kind === 'cache') {
          for (let k = -1; k <= 1; k++) {
            ring({ x: n.pos.x, y: n.pos.y + k * 0.2, z: n.pos.z }, n.radius, time * (0.5 + k * 0.2), Math.PI / 2, col, 0.75 - Math.abs(k) * 0.2, 1.4, 48)
          }
          ring(n.pos, n.radius * 1.45, -time * 0.3, Math.PI / 2, col, 0.25 + fl.v * 0.4, 1, 64, [6, 6])
        } else {
          const spin = time * 0.6 + i
          const tilt = 0.5 + Math.sin(time * 0.4 + i) * 0.2
          const cs = Math.cos(spin)
          const ss = Math.sin(spin)
          const ct = Math.cos(tilt)
          const st = Math.sin(tilt)
          const sz = n.radius * 0.75
          const verts = CUBE_VERTS.map((v) => {
            const x1 = v.x * cs + v.z * ss
            const z1 = -v.x * ss + v.z * cs
            const y2 = v.y * ct - z1 * st
            const z2 = v.y * st + z1 * ct
            return proj({ x: n.pos.x + x1 * sz, y: n.pos.y + y2 * sz, z: n.pos.z + z2 * sz })
          })
          ctx.strokeStyle = rgba(col, 0.85)
          ctx.lineWidth = 1.3
          ctx.beginPath()
          for (const [a, b] of CUBE_EDGES) {
            ctx.moveTo(verts[a].x, verts[a].y)
            ctx.lineTo(verts[b].x, verts[b].y)
          }
          ctx.stroke()
          ring(n.pos, n.radius * 1.5, time, Math.PI / 2, col, 0.2 + fl.v * 0.5, 1, 40)
        }
        sprite(p.x, p.y, 10 * s, '#ffffff', 0.9)
      }

      // ---------- ambient flow ----------
      ambientAcc += dt
      while (ambientAcc > 0.09) {
        ambientAcc -= 0.09
        particles.push({
          path: Math.floor(Math.random() * PATHS.length),
          u: 0,
          speed: 0.5 + Math.random() * 0.35,
          dir: 1,
          color: Math.random() < 0.55 ? COLORS.sky : COLORS.violet,
          size: 1 + Math.random() * 0.8,
          stopAt: PATH_END,
          mode: 'pass',
          ambient: true,
          lead: false,
          recolored: false,
          trail: [],
          alive: true,
        })
      }

      // ---------- particles ----------
      for (const pt of particles) {
        if (!pt.alive) continue
        pt.u += pt.speed * pt.dir * dt
        if (pt.dir === 1 && pt.u < 0) continue

        if (pt.mode === 'block' && pt.u >= pt.stopAt) {
          pt.alive = false
          const at = pathPoint(PATHS[pt.path], pt.stopAt)
          addSparks(at, pt.color, pt.lead ? 26 : 5, pt.lead ? 3.4 : 2)
          flash(pt.stopAt, pt.color, pt.lead ? 1.2 : 0.18)
          if (pt.lead) {
            addShock(at, pt.color, 2.6, 1.1)
            addShock(at, '#ffffff', 1.2, 0.45)
          }
          continue
        }
        if (pt.mode === 'redact' && !pt.recolored && pt.u >= 2) {
          pt.recolored = true
          pt.color = COLORS.amber
          if (pt.lead) {
            flash(2, COLORS.amber, 1.1)
            addShock(pathPoint(PATHS[pt.path], 2), COLORS.amber, 1.8, 0.9)
          }
        }
        if (pt.mode === 'bounce') {
          if (pt.dir === 1 && pt.u >= pt.stopAt) {
            pt.dir = -1
            pt.u = pt.stopAt
            if (pt.lead) {
              flash(3, COLORS.emerald, 1.2)
              addShock(pathPoint(PATHS[pt.path], 3), COLORS.emerald, 2, 0.8)
            }
          } else if (pt.dir === -1 && pt.u <= 0) {
            pt.alive = false
            if (pt.lead) {
              flash(0, COLORS.emerald, 1)
              addShock(NODES[0].pos, COLORS.emerald, 1.4, 0.7)
            }
            continue
          }
        }
        if ((pt.mode === 'pass' || pt.mode === 'redact') && pt.u >= PATH_END) {
          pt.alive = false
          const llmIdx = LLM_NODE_OFFSET + pt.path
          flash(llmIdx, pt.ambient ? NODES[llmIdx].color : pt.color, pt.ambient ? 0.05 : 0.5)
          if (pt.lead) addShock(NODES[llmIdx].pos, pt.color, 1.2, 0.7)
          continue
        }

        const pos = pathPoint(PATHS[pt.path], pt.u)
        const pp = proj(pos)
        const scale = pp.f / refScale
        pt.trail.push(pp.x, pp.y)
        const maxTrail = pt.ambient ? 10 : 22
        if (pt.trail.length > maxTrail) pt.trail.splice(0, pt.trail.length - maxTrail)

        if (pt.trail.length >= 4) {
          const tr = pt.trail
          const tail = tr.length
          const grad = ctx.createLinearGradient(tr[0], tr[1], tr[tail - 2], tr[tail - 1])
          grad.addColorStop(0, rgba(pt.color, 0))
          grad.addColorStop(1, rgba(pt.color, pt.ambient ? 0.35 : 0.85))
          ctx.strokeStyle = grad
          ctx.lineWidth = pt.size * scale * (pt.ambient ? 0.7 : 0.9)
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(tr[0], tr[1])
          for (let k = 2; k < tail; k += 2) ctx.lineTo(tr[k], tr[k + 1])
          ctx.stroke()
        }
        sprite(pp.x, pp.y, pt.size * scale * (pt.ambient ? 6 : 9), pt.color, pt.ambient ? 0.55 : 1)
        if (!pt.ambient) sprite(pp.x, pp.y, pt.size * scale * 2.4, '#ffffff', 0.9)
      }
      let write = 0
      for (let r = 0; r < particles.length; r++) {
        if (particles[r].alive) particles[write++] = particles[r]
      }
      particles.length = write

      // ---------- sparks ----------
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]
        s.life += dt
        if (s.life >= s.max) {
          sparks.splice(i, 1)
          continue
        }
        const damp = Math.exp(-dt * 2.8)
        s.v.x *= damp
        s.v.y = s.v.y * damp - dt * 1.4
        s.v.z *= damp
        s.p.x += s.v.x * dt
        s.p.y += s.v.y * dt
        s.p.z += s.v.z * dt
        const pp = proj(s.p)
        const alpha = 1 - s.life / s.max
        if (s.hasPrev) {
          ctx.strokeStyle = rgba(s.color, alpha)
          ctx.lineWidth = 1.4
          ctx.beginPath()
          ctx.moveTo(s.px, s.py)
          ctx.lineTo(pp.x, pp.y)
          ctx.stroke()
        }
        sprite(pp.x, pp.y, 7 * (pp.f / refScale), s.color, alpha)
        s.px = pp.x
        s.py = pp.y
        s.hasPrev = true
      }

      // ---------- labels ----------
      ctx.globalCompositeOperation = 'source-over'
      const stats = statsRef.current
      for (const { n, i, p } of order) {
        const statLine =
          n.kind === 'client'
            ? `${stats.total.toLocaleString()} turns`
            : n.kind === 'limiter'
              ? `${stats.limited.toLocaleString()} throttled`
              : n.kind === 'firewall'
                ? `${stats.blocked.toLocaleString()} blocked · ${stats.pii.toLocaleString()} redacted`
                : n.kind === 'cache'
                  ? `${stats.cached.toLocaleString()} hits`
                  : n.sub
        const fl = flashes[i]
        const col = fl.v > 0.08 ? fl.color : n.color
        const isLlm = n.kind === 'llm'
        const anchorX = isLlm ? p.x + n.radius * p.f * 1.9 : p.x
        const anchorY = isLlm ? p.y - 6 : p.y + n.radius * p.f * 1.75 + 16
        textCtx.textAlign = isLlm ? 'left' : 'center'
        textCtx.textBaseline = 'alphabetic'
        textCtx.letterSpacing = '1.6px'
        textCtx.font = '600 9.5px "JetBrains Mono Variable", ui-monospace, monospace'
        textCtx.fillStyle = 'rgba(244,244,245,0.92)'
        textCtx.fillText(n.label, anchorX, anchorY)
        textCtx.letterSpacing = '0.4px'
        textCtx.font = '500 9px "JetBrains Mono Variable", ui-monospace, monospace'
        textCtx.fillStyle = rgba(col, 0.9)
        textCtx.fillText(statLine, anchorX, anchorY + 13)
        if (!isLlm) {
          textCtx.fillStyle = 'rgba(113,113,122,0.9)'
          textCtx.fillText(n.sub, anchorX, anchorY + 25)
        }
      }
      textCtx.letterSpacing = '0px'
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      unsubscribe()
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('dblclick', onDbl)
    }
  }, [statsRef])

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas ref={canvasRef} className="block h-full w-full cursor-grab touch-none active:cursor-grabbing" />
    </div>
  )
}
