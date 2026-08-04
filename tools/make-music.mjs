/* ------------------------------------------------------------------ *
 * Chiptune generator
 *
 * Renders the Winamp sample tracks from scratch — two pulse channels, a
 * triangle bass and a noise channel, the shape of a 4-channel tracker.
 * Writing them rather than sourcing them means the audio is original and
 * unencumbered, and it suits the era better than anything stock would.
 *
 *   node tools/make-music.mjs        (then ffmpeg-encodes to mp3)
 * ------------------------------------------------------------------ */

import { writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'public', 'music')
const RATE = 44100

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12)

/** Note names -> midi, e.g. 'a4', 'c#5'. '-' is a rest. */
function note(name) {
  if (name === '-') return null
  const m = /^([a-g])(#?)(-?\d)$/.exec(name)
  if (!m) throw new Error(`bad note: ${name}`)
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1]]
  return 12 * (Number(m[3]) + 1) + base + (m[2] ? 1 : 0)
}

/* -- Oscillators ---------------------------------------------------- */

function pulse(phase, duty = 0.5) {
  return phase % 1 < duty ? 1 : -1
}

function triangle(phase) {
  const p = phase % 1
  return 4 * Math.abs(p - 0.5) - 1
}

/* A cheap LFSR-ish noise, held at a fixed rate so it crunches. */
let noiseState = 0x7f5a
function noise() {
  noiseState ^= noiseState << 7
  noiseState ^= noiseState >>> 9
  noiseState &= 0xffff
  return (noiseState & 1) * 2 - 1
}

function env(t, dur, { a = 0.005, d = 0.06, s = 0.55, r = 0.05 }) {
  if (t < 0 || t > dur) return 0
  if (t < a) return t / a
  if (t < a + d) return 1 - (1 - s) * ((t - a) / d)
  if (t > dur - r) return s * Math.max(0, (dur - t) / r)
  return s
}

/* -- Track renderer -------------------------------------------------- */

/**
 * A voice is { pattern: [[note, beats], ...], type, gain, duty, octave,
 * env } and patterns loop for the whole track length.
 */
function render(track) {
  const { bpm, bars, beatsPerBar = 4, voices } = track
  const spb = 60 / bpm
  const totalBeats = bars * beatsPerBar
  const length = Math.ceil(totalBeats * spb * RATE) + RATE
  const left = new Float32Array(length)
  const right = new Float32Array(length)

  for (const voice of voices) {
    const { pattern, type, gain = 0.2, duty = 0.5, pan = 0, detune = 0 } = voice
    const shape = voice.env ?? {}
    let beat = 0
    let idx = 0
    let phase = 0

    while (beat < totalBeats) {
      const step = pattern[idx % pattern.length]
      idx++
      const [name, beats] = step
      const n = note(name)
      const dur = beats * spb
      const start = beat * spb
      beat += beats
      if (n === null) continue

      const freq = midi(n) * Math.pow(2, detune / 1200)
      const from = Math.floor(start * RATE)
      const to = Math.min(length, Math.ceil((start + dur) * RATE))
      // Restart the phase per note so attacks are crisp, like a tracker.
      phase = 0
      let hold = 0

      for (let i = from; i < to; i++) {
        const t = (i - from) / RATE
        const e = env(t, dur, shape)
        if (e <= 0) continue

        let sample
        if (type === 'noise') {
          // Sample-and-hold keeps the noise pitched rather than hissy.
          const period = Math.max(1, Math.round(RATE / freq / 4))
          if ((i - from) % period === 0) hold = noise()
          sample = hold
        } else if (type === 'triangle') {
          sample = triangle(phase)
        } else {
          sample = pulse(phase, duty)
        }

        phase += freq / RATE
        const v = sample * e * gain
        left[i] += v * (1 - Math.max(0, pan))
        right[i] += v * (1 + Math.min(0, pan))
      }
    }
  }

  // A short slapback delay glues the channels together.
  const delay = Math.round(0.19 * RATE)
  for (let i = delay; i < length; i++) {
    left[i] += right[i - delay] * 0.18
    right[i] += left[i - delay] * 0.14
  }

  // Soft clip, then fade the tail so loops do not click.
  const fade = Math.round(0.6 * RATE)
  for (let i = 0; i < length; i++) {
    const f = i > length - fade ? (length - i) / fade : 1
    left[i] = Math.tanh(left[i] * 1.1) * 0.86 * f
    right[i] = Math.tanh(right[i] * 1.1) * 0.86 * f
  }

  return { left, right, length }
}

function toWav({ left, right, length }) {
  const bytes = length * 4
  const buf = Buffer.alloc(44 + bytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + bytes, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(RATE, 24)
  buf.writeUInt32LE(RATE * 4, 28)
  buf.writeUInt16LE(4, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(bytes, 40)
  for (let i = 0; i < length; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, left[i] * 32767)), 44 + i * 4)
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, right[i] * 32767)), 46 + i * 4)
  }
  return buf
}

/* -- Helpers for writing patterns ------------------------------------ */

const rest = (b) => ['-', b]
/** Repeats a list of note names as eighth notes. */
const eighths = (names) => names.map((n) => [n, 0.5])
const quarters = (names) => names.map((n) => [n, 1])

/* -- The tracks ------------------------------------------------------ */

const TRACKS = [
  {
    file: 'bliss',
    title: 'Bliss (Theme From The Hill)',
    artist: 'Luna Systems',
    bpm: 96,
    bars: 16,
    voices: [
      {
        // Lead: a gentle, wandering major melody.
        type: 'pulse',
        duty: 0.5,
        gain: 0.17,
        pan: -0.25,
        env: { a: 0.01, d: 0.12, s: 0.5, r: 0.12 },
        pattern: [
          ['e5', 1], ['g5', 0.5], ['a5', 0.5], ['b5', 1], ['a5', 1],
          ['g5', 1], ['e5', 1], ['d5', 2],
          ['e5', 1], ['g5', 0.5], ['b5', 0.5], ['d6', 1], ['b5', 1],
          ['a5', 1.5], ['g5', 0.5], ['e5', 2],
        ],
      },
      {
        // Counter-melody, quieter and a beat behind.
        type: 'pulse',
        duty: 0.25,
        gain: 0.1,
        pan: 0.3,
        detune: 6,
        env: { a: 0.02, d: 0.1, s: 0.4, r: 0.1 },
        pattern: [
          rest(2), ['b4', 1], ['d5', 1],
          ['e5', 2], ['d5', 2],
          rest(2), ['g4', 1], ['b4', 1],
          ['d5', 2], ['b4', 2],
        ],
      },
      {
        type: 'triangle',
        gain: 0.32,
        env: { a: 0.004, d: 0.08, s: 0.7, r: 0.06 },
        pattern: [
          ['e2', 1], ['e3', 1], ['e2', 1], ['b2', 1],
          ['c3', 1], ['c4', 1], ['c3', 1], ['g3', 1],
          ['g2', 1], ['g3', 1], ['g2', 1], ['d3', 1],
          ['d3', 1], ['d4', 1], ['a3', 1], ['b3', 1],
        ],
      },
      {
        type: 'noise',
        gain: 0.07,
        env: { a: 0.001, d: 0.04, s: 0.05, r: 0.02 },
        pattern: [['c5', 1], ['c6', 1], ['c5', 1], ['c6', 0.5], ['c6', 0.5]],
      },
    ],
  },

  {
    file: 'dialup',
    title: 'Dial-Up Dreams',
    artist: 'Luna Systems',
    bpm: 132,
    bars: 16,
    voices: [
      {
        type: 'pulse',
        duty: 0.125,
        gain: 0.16,
        pan: -0.2,
        env: { a: 0.004, d: 0.05, s: 0.45, r: 0.04 },
        pattern: [
          ...eighths(['a4', 'c5', 'e5', 'a5', 'e5', 'c5']),
          ['b4', 0.5], ['d5', 0.5],
          ...eighths(['f4', 'a4', 'c5', 'f5', 'c5', 'a4']),
          ['g4', 0.5], ['b4', 0.5],
        ],
      },
      {
        type: 'pulse',
        duty: 0.5,
        gain: 0.11,
        pan: 0.35,
        env: { a: 0.006, d: 0.09, s: 0.35, r: 0.06 },
        pattern: [
          ['a5', 2], ['g5', 1], ['e5', 1],
          ['f5', 2], ['e5', 1], ['c5', 1],
        ],
      },
      {
        type: 'triangle',
        gain: 0.34,
        env: { a: 0.003, d: 0.06, s: 0.72, r: 0.05 },
        pattern: [
          ['a1', 0.5], ['a2', 0.5], ['a1', 0.5], ['a2', 0.5],
          ['f1', 0.5], ['f2', 0.5], ['f1', 0.5], ['f2', 0.5],
          ['c2', 0.5], ['c3', 0.5], ['c2', 0.5], ['c3', 0.5],
          ['g1', 0.5], ['g2', 0.5], ['g1', 0.5], ['g2', 0.5],
        ],
      },
      {
        type: 'noise',
        gain: 0.09,
        env: { a: 0.001, d: 0.03, s: 0.02, r: 0.015 },
        pattern: [
          ['c5', 0.5], ['c7', 0.5], ['c6', 0.5], ['c7', 0.5],
          ['c5', 0.5], ['c7', 0.5], ['c6', 0.25], ['c6', 0.25], ['c7', 0.5],
        ],
      },
    ],
  },

  {
    file: 'solitaire',
    title: 'Cascading Victory',
    artist: 'Luna Systems',
    bpm: 118,
    bars: 12,
    voices: [
      {
        type: 'pulse',
        duty: 0.25,
        gain: 0.18,
        pan: -0.15,
        env: { a: 0.004, d: 0.07, s: 0.5, r: 0.05 },
        pattern: [
          ...quarters(['c5', 'e5', 'g5']),
          ['c6', 1],
          ['b5', 0.5], ['g5', 0.5], ['e5', 1], ['g5', 2],
          ...quarters(['a4', 'c5', 'f5']),
          ['a5', 1],
          ['g5', 0.5], ['e5', 0.5], ['c5', 1], ['e5', 2],
        ],
      },
      {
        type: 'pulse',
        duty: 0.5,
        gain: 0.09,
        pan: 0.4,
        detune: -8,
        env: { a: 0.01, d: 0.1, s: 0.35, r: 0.08 },
        pattern: [['e4', 2], ['g4', 2], ['c4', 2], ['f4', 2]],
      },
      {
        type: 'triangle',
        gain: 0.3,
        env: { a: 0.003, d: 0.07, s: 0.68, r: 0.05 },
        pattern: [
          ['c2', 1], ['g2', 1], ['c3', 1], ['g2', 1],
          ['f2', 1], ['c3', 1], ['f3', 1], ['c3', 1],
        ],
      },
      {
        type: 'noise',
        gain: 0.065,
        env: { a: 0.001, d: 0.05, s: 0.04, r: 0.02 },
        pattern: [['c5', 1], ['c6', 0.5], ['c6', 0.5], ['c5', 1], ['c6', 1]],
      },
    ],
  },

  {
    file: 'lanparty',
    title: '3 A.M. LAN Party',
    artist: 'Luna Systems',
    bpm: 150,
    bars: 16,
    voices: [
      {
        type: 'pulse',
        duty: 0.125,
        gain: 0.15,
        pan: -0.3,
        env: { a: 0.003, d: 0.04, s: 0.4, r: 0.03 },
        pattern: [
          ...eighths(['d5', 'd5', 'f5', 'g5', 'a5', 'g5', 'f5', 'd5']),
          ...eighths(['c5', 'c5', 'e5', 'g5', 'c6', 'g5', 'e5', 'c5']),
        ],
      },
      {
        type: 'pulse',
        duty: 0.5,
        gain: 0.1,
        pan: 0.3,
        env: { a: 0.005, d: 0.08, s: 0.3, r: 0.05 },
        pattern: [
          ['a5', 1.5], ['f5', 0.5], ['d5', 2],
          ['g5', 1.5], ['e5', 0.5], ['c5', 2],
        ],
      },
      {
        type: 'triangle',
        gain: 0.36,
        env: { a: 0.002, d: 0.05, s: 0.75, r: 0.04 },
        pattern: [
          ['d1', 0.5], ['d1', 0.5], ['d2', 0.5], ['d1', 0.5],
          ['a1', 0.5], ['a1', 0.5], ['a2', 0.5], ['a1', 0.5],
          ['c2', 0.5], ['c2', 0.5], ['c3', 0.5], ['c2', 0.5],
          ['g1', 0.5], ['g1', 0.5], ['g2', 0.5], ['g1', 0.5],
        ],
      },
      {
        type: 'noise',
        gain: 0.1,
        env: { a: 0.001, d: 0.025, s: 0.02, r: 0.012 },
        pattern: [
          ['c5', 0.5], ['c7', 0.5], ['c6', 0.5], ['c7', 0.5],
          ['c5', 0.25], ['c5', 0.25], ['c7', 0.5], ['c6', 0.5], ['c7', 0.5],
        ],
      },
    ],
  },
]

/* -- Go -------------------------------------------------------------- */

mkdirSync(OUT, { recursive: true })
const manifest = []

for (const track of TRACKS) {
  process.stdout.write(`rendering ${track.file} ... `)
  const audio = render(track)
  const wav = join(OUT, `${track.file}.wav`)
  writeFileSync(wav, toWav(audio))

  const mp3 = join(OUT, `${track.file}.mp3`)
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', wav,
    '-codec:a', 'libmp3lame', '-b:a', '112k', '-ar', '44100',
    '-metadata', `title=${track.title}`,
    '-metadata', `artist=${track.artist}`,
    mp3,
  ])
  execFileSync('rm', [wav])

  const seconds = audio.length / RATE
  manifest.push({
    file: `${track.file}.mp3`,
    title: track.title,
    artist: track.artist,
    seconds: Math.round(seconds),
  })
  console.log(`${seconds.toFixed(1)}s`)
}

writeFileSync(join(OUT, 'playlist.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`\nwrote ${manifest.length} tracks to public/music/`)
