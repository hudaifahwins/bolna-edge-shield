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
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      if (!this.ctx) this.ctx = new AudioCtx()
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return this.ctx
    } catch {
      return null
    }
  }

  click(freq = 920) {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now)
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.025)
    gain.gain.setValueAtTime(0.06, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.03)
  }

  chime() {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const now = ctx.currentTime
    ;[523.25, 783.99].forEach((f, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f, now + idx * 0.035)
      gain.gain.setValueAtTime(0.045, now + idx * 0.035)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.035 + 0.14)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now + idx * 0.035)
      osc.stop(now + idx * 0.035 + 0.15)
    })
  }

  alert() {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(210, now)
    osc.frequency.linearRampToValueAtTime(115, now + 0.11)
    gain.gain.setValueAtTime(0.05, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.13)
  }
}

export const synthAudio = new SynthAudio()
