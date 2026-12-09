import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, useSpring, useTransform } from 'framer-motion'
import type { LucideIcon } from 'lucide-react'

export function AnimatedNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const spring = useSpring(value, { stiffness: 120, damping: 20, mass: 0.6 })
  const text = useTransform(spring, (v) => format(v))
  useEffect(() => {
    spring.set(value)
  }, [spring, value])
  return <motion.span>{text}</motion.span>
}

export function Sparkline({ data, color, height = 28 }: { data: number[]; color: string; height?: number }) {
  const id = useId().replace(/:/g, '')
  const width = 120
  const series = data.length > 1 ? data : [0, 0]
  const max = Math.max(1e-6, ...series)
  const step = width / (series.length - 1)
  const pts = series.map((v, i) => [i * step, height - 2 - (v / max) * (height - 6)] as const)
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `${line} L${width},${height} L0,${height} Z`
  const lastPt = pts[pts.length - 1]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-7 w-full overflow-visible">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#g${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
      <circle cx={lastPt[0]} cy={lastPt[1]} r="2" fill={color} />
    </svg>
  )
}

interface MetricCardProps {
  label: string
  value: number
  format: (n: number) => string
  icon: LucideIcon
  color: string
  series: number[]
  footnote: string
  index: number
}

export function MetricCard({ label, value, format, icon: Icon, color, series, footnote, index }: MetricCardProps) {
  const prev = useRef(value)
  const [pulse, setPulse] = useState(0)
  useEffect(() => {
    if (value > prev.current) setPulse((p) => p + 1)
    prev.current = value
  }, [value])

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 * index, type: 'spring', stiffness: 260, damping: 24 }}
      className="panel hairline-top group overflow-hidden px-3.5 pb-2.5 pt-3"
      style={{ ['--accent' as string]: color }}
    >
      <AnimatePresence>
        {pulse > 0 && (
          <motion.span
            key={pulse}
            initial={{ opacity: 0.55 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 1.1, ease: 'easeOut' }}
            className="pointer-events-none absolute inset-0"
            style={{ background: `radial-gradient(120% 90% at 50% 0%, ${color}33, transparent 70%)` }}
          />
        )}
      </AnimatePresence>
      <div className="relative flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <span
          className="flex h-6 w-6 items-center justify-center rounded-md border"
          style={{ borderColor: `${color}33`, background: `${color}14`, color }}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className="relative mt-1.5 font-mono text-[22px] font-semibold leading-none tracking-tight tabular-nums" style={{ color: index === 0 ? '#fafafa' : color }}>
        <AnimatedNumber value={value} format={format} />
      </div>
      <div className="relative mt-2">
        <Sparkline data={series} color={color} />
      </div>
      <div className="relative mt-1 font-mono text-[10px] tabular-nums text-zinc-500">{footnote}</div>
    </motion.div>
  )
}
