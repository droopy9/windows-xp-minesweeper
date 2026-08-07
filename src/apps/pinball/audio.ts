import type { EventKind } from './engine'

/* ------------------------------------------------------------------ *
 * Space Cadet — sound
 *
 * Synthesised, not sampled: the table needs a dozen short mechanical
 * noises and every one of them is a filtered blip. Nothing is created
 * until the first event, so an unplayed game never opens an
 * AudioContext.
 * ------------------------------------------------------------------ */

export class Sfx {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private level = 0.8
  enabled = true

  /** Shell volume x mute, applied on top of each sound's own gain. */
  setLevel(level: number): void {
    this.level = Math.max(0, Math.min(1, level))
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.level * 0.5, this.ctx.currentTime, 0.02)
    }
  }

  /** Safe to call on any gesture; a suspended context resumes here. */
  resume(): void {
    const ctx = this.ensure()
    if (ctx && ctx.state === 'suspended') void ctx.resume()
  }

  close(): void {
    if (!this.ctx) return
    void this.ctx.close()
    this.ctx = null
    this.master = null
    this.noise = null
  }

  play(kind: EventKind): void {
    if (!this.enabled) return
    const ctx = this.ensure()
    if (!ctx || !this.master) return

    switch (kind) {
      case 'bumper':
        this.blip(660, 220, 0.09, 'square', 0.5)
        this.hit(0.06, 1800, 0.25)
        break
      case 'sling':
        this.blip(420, 180, 0.07, 'square', 0.35)
        break
      case 'flipper':
        this.hit(0.05, 900, 0.4)
        this.blip(150, 90, 0.05, 'triangle', 0.3)
        break
      case 'target':
        this.blip(880, 1320, 0.08, 'square', 0.35)
        break
      case 'bank':
        this.arpeggio([660, 880, 1320], 0.09)
        break
      case 'lane':
        this.blip(1046, 1568, 0.07, 'triangle', 0.3)
        break
      case 'reentry':
        this.sweep(300, 1200, 0.22, 0.22)
        break
      case 'saucer':
        this.sweep(1400, 220, 0.4, 0.28)
        break
      case 'launch':
        this.hit(0.22, 1200, 0.3)
        this.sweep(180, 900, 0.25, 0.18)
        break
      case 'promote':
        this.arpeggio([523, 659, 784, 1046, 1319], 0.11)
        break
      case 'extraBall':
        this.arpeggio([880, 1174, 1568], 0.13)
        break
      case 'drain':
        this.sweep(420, 90, 0.55, 0.3)
        break
      case 'tilt':
        this.buzz(0.5)
        break
      case 'gameOver':
        this.arpeggio([523, 415, 330, 262], 0.2)
        break
    }
  }

  /* -- Plumbing --------------------------------------------------- */

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null

    const ctx = new Ctor()
    const master = ctx.createGain()
    master.gain.value = this.level * 0.5
    master.connect(ctx.destination)
    this.ctx = ctx
    this.master = master
    return ctx
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise) return this.noise
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    this.noise = buffer
    return buffer
  }

  private blip(
    from: number,
    to: number,
    dur: number,
    type: OscillatorType,
    gain: number,
  ): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur)
    env.gain.setValueAtTime(gain, t)
    env.gain.exponentialRampToValueAtTime(0.001, t + dur)
    osc.connect(env).connect(master)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  private sweep(from: number, to: number, dur: number, gain: number): void {
    this.blip(from, to, dur, 'sawtooth', gain)
  }

  /** Filtered noise burst — the mechanical half of every table sound. */
  private hit(dur: number, cutoff: number, gain: number): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer(ctx)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = cutoff
    filter.Q.value = 0.9
    const env = ctx.createGain()
    env.gain.setValueAtTime(gain, t)
    env.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(filter).connect(env).connect(master)
    src.start(t)
    src.stop(t + dur + 0.02)
  }

  private arpeggio(notes: readonly number[], step: number): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    const t0 = ctx.currentTime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const env = ctx.createGain()
      const t = t0 + i * step
      osc.type = 'square'
      osc.frequency.setValueAtTime(freq, t)
      env.gain.setValueAtTime(0.0001, t)
      env.gain.exponentialRampToValueAtTime(0.28, t + 0.01)
      env.gain.exponentialRampToValueAtTime(0.001, t + step * 1.6)
      osc.connect(env).connect(master)
      osc.start(t)
      osc.stop(t + step * 1.8)
    })
  }

  private buzz(dur: number): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(110, t)
    env.gain.setValueAtTime(0.3, t)
    env.gain.setValueAtTime(0, t + 0.08)
    env.gain.setValueAtTime(0.3, t + 0.16)
    env.gain.exponentialRampToValueAtTime(0.001, t + dur)
    osc.connect(env).connect(master)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }
}
