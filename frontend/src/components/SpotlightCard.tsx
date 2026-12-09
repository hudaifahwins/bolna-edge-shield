import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useMotionTemplate, useSpring } from 'framer-motion'

/**
 * Architectural `+` crosshair intersection marker placed at rail & seam joints.
 */
export function Crosshair({
  position,
  dark = false,
}: {
  position: 'tl' | 'tr' | 'bl' | 'br'
  dark?: boolean
}) {
  const posClass =
    position === 'tl'
      ? '-top-[5.5px] -left-[5.5px]'
      : position === 'tr'
        ? '-top-[5.5px] -right-[5.5px]'
        : position === 'bl'
          ? '-bottom-[5.5px] -left-[5.5px]'
          : '-bottom-[5.5px] -right-[5.5px]'

  const stroke = dark ? '#525660' : '#9E998C'

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 11 11"
      className={`pointer-events-none absolute z-20 h-[11px] w-[11px] select-none ${posClass}`}
    >
      <path d="M5.5 0v11M0 5.5h11" stroke={stroke} strokeWidth="1.15" />
    </svg>
  )
}

/**
 * Drafted Cartesia/Teenage-Engineering architectural section seam with hatched fill & rail crosshairs.
 */
export function ArchitecturalSeam({ label }: { label?: string }) {
  return (
    <div className="w-full border-b border-[#D5D0C3] bg-[#F2F0E9]/70">
      <div className="drafting-hatch relative mx-auto flex h-5 max-w-6xl items-center justify-between border-x border-[#D5D0C3] px-4">
        <Crosshair position="tl" />
        <Crosshair position="tr" />
        <Crosshair position="bl" />
        <Crosshair position="br" />
        {label ? (
          <span className="bg-[#F7F6F2] px-2 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#78756C]">
            {label}
          </span>
        ) : (
          <span />
        )}
        <span className="bg-[#F7F6F2] px-1.5 font-mono text-[9px] tracking-widest text-[#9E998C]">
          +//+
        </span>
      </div>
    </div>
  )
}

/**
 * Cursor-tracked specular border + warm studio spotlight card (zero purple/cyan AI gradients).
 */
export function SpotlightCard({
  children,
  className = '',
  accent = 'rgba(232, 68, 0, 0.11)',
}: {
  children: ReactNode
  className?: string
  accent?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const mouseX = useSpring(0, { stiffness: 360, damping: 34 })
  const mouseY = useSpring(0, { stiffness: 360, damping: 34 })

  const onMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      mouseX.set(e.clientX - rect.left)
      mouseY.set(e.clientY - rect.top)
    },
    [mouseX, mouseY],
  )

  const spotlightBg = useMotionTemplate`radial-gradient(260px circle at ${mouseX}px ${mouseY}px, ${accent}, transparent 80%)`

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`group relative overflow-hidden ${className}`}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-300"
        style={{
          background: spotlightBg,
          opacity: hovered ? 1 : 0,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  )
}

/**
 * Deterministic-length monospace scramble effect when telemetry values or verdicts change.
 */
const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_:/-'

export function TextScramble({
  text,
  className = '',
}: {
  text: string
  className?: string
}) {
  const [display, setDisplay] = useState(text)

  useEffect(() => {
    let step = 0
    const totalSteps = 10
    const timer = window.setInterval(() => {
      step++
      if (step >= totalSteps) {
        setDisplay(text)
        window.clearInterval(timer)
        return
      }
      const progress = step / totalSteps
      let next = ''
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (ch === ' ' || ch === '·' || i < progress * text.length) {
          next += ch
        } else {
          next += SCRAMBLE_CHARS[(i * 7 + step * 3) % SCRAMBLE_CHARS.length]
        }
      }
      setDisplay(next)
    }, 26)

    return () => window.clearInterval(timer)
  }, [text])

  return <span className={className}>{display}</span>
}
