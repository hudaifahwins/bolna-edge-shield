class SynthAudio {
  private ctx: AudioContext | null = null
  private muted = false

  setMuted(m: boolean) {
    this.muted = m
  }

  isMuted(): boolean {
    return this.muted
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      if (!this.ctx) this.ctx = new AudioCtx()
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return this.ctx
    } catch {
      return null
    }
  }

  /** Tactile Teenage Engineering OP-1 style micro-switch click */
  click(freq = 940) {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now)
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.022)
    gain.gain.setValueAtTime(0.055, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.028)
  }

  /** Rotary detent step click for stage & tab selection */
  tick(step = 0) {
    this.click(760 + (step % 5) * 65)
  }

  /** Sub-15ms Semantic Cache Hit harmonic chime */
  chime() {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const now = ctx.currentTime
    ;[587.33, 880.0].forEach((f, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f, now + idx * 0.032)
      gain.gain.setValueAtTime(0.042, now + idx * 0.032)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.032 + 0.13)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now + idx * 0.032)
      osc.stop(now + idx * 0.032 + 0.14)
    })
  }

  /** Firewall clamp / rate-limit alert */
  alert() {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(220, now)
    osc.frequency.linearRampToValueAtTime(118, now + 0.1)
    gain.gain.setValueAtTime(0.048, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.12)
  }
}

export const synthAudio = new SynthAudio()
