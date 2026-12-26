import { clipEnd } from '../lib/clipOps'
import type { Clip, ProjectData, SessionClip } from '../types/project'
import type { Voice } from './devices/instruments'
import { MixGraph } from './graph'
import { createMasterChain, loadWorklets, type MasterChain } from './masterChain'
import {
  applyAutomation,
  scheduleArrangement,
  scheduleNotes,
  startAudio,
  type ActiveAudio,
  type ActiveVoice,
} from './sequencer'
import { warpCache } from './warpCache'

export interface LufsReading {
  momentaryLufs: number
  shortTermLufs: number
  integratedLufs: number
}

export interface MasteringParams {
  eqLowDb: number
  eqMidDb: number
  eqHighDb: number
  compressorThreshold: number
  compressorRatio: number
  limiterCeilingDb: number
  masterGainDb: number
}

export interface LoopRegion {
  enabled: boolean
  start: number
  end: number
}

/** What each track is doing in the Session grid, for the UI. */
export interface SessionStatus {
  playing: Record<string, string>
  /** Clip id about to start, or null when the track is about to stop. */
  queued: Record<string, string | null>
  /** Tracks whose arrangement is overridden by the Session. */
  overridden: string[]
}

export interface RecordedNote {
  trackId: string
  pitch: number
  velocity: number
  /** Timeline seconds. */
  start: number
  end: number
  /** Set when the note was played over a running Session clip: that clip and the beat inside it. */
  sessionClipId?: string
  sessionBeat?: number
}

export interface Take {
  from: number
  to: number
  notes: RecordedNote[]
  audio: { buffer: AudioBuffer; start: number } | null
  /** Session clips launched while recording, to be written into the arrangement. */
  launches: { trackId: string; clip: SessionClip; start: number; end: number }[]
}

interface SessionVoice {
  clipId: string
  /** Audio-clock time at which the clip's first beat sounded. */
  startCtx: number
  audio: ActiveAudio | null
  fresh: boolean
}

interface TrackSession {
  current: SessionVoice | null
  next: { clipId: string | null; at: number } | null
}

const LOOKAHEAD = 0.12
const START_DELAY = 0.06

/**
 * Owns the live AudioContext, the mixer graph and the transport.
 *
 * Playback is a rolling window: a timer wakes every 25 ms and schedules whatever falls in the
 * next 120 ms at exact audio-clock times. The audio clock, never the timer, decides when things
 * sound, so timing is sample-accurate; and because only a sliver is committed ahead, edits made
 * while playing are heard at once.
 */
class AudioEngine {
  private context: AudioContext | null = null
  private ready: Promise<void> | null = null
  private isReady = false
  private masterGain: GainNode | null = null
  private masterChain: MasterChain | null = null
  private graph: MixGraph | null = null
  private project: ProjectData | null = null
  private mastering: MasteringParams | null = null
  private bypassed = false
  private limiterReductionDb = 0

  private playing = false
  private pausedAt = 0
  /** Where the timeline was at given audio-clock times; one entry per start or loop jump. */
  private segments: { ctx: number; pos: number }[] = []
  private cursorCtx = 0
  private cursorPos = 0
  private fresh = true
  private clock: Worker | null = null

  private audio: ActiveAudio[] = []
  private voices: ActiveVoice[] = []
  private session = new Map<string, TrackSession>()
  private overridden = new Set<string>()

  private held = new Map<string, { voice: Voice; note: RecordedNote | null }>()
  private take: Take | null = null
  private input: { stream: MediaStream; source: MediaStreamAudioSourceNode; node: AudioWorkletNode; chunks: { time: number; channels: Float32Array[] }[] } | null = null

  loop: LoopRegion = { enabled: false, start: 0, end: 0 }
  metronome = false
  /** Launch quantization in beats; 0 launches immediately. */
  launchQuantize = 4

  private onEndedCallback: (() => void) | null = null
  private lufsCallback: ((reading: LufsReading) => void) | null = null
  private sessionCallback: ((status: SessionStatus) => void) | null = null

  // --- Setup -------------------------------------------------------------------------------

  getContext(): AudioContext {
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' })
      this.ready = this.init(this.context)
      this.ready.catch((e) => console.error('Audio engine failed to start', e))
    }
    return this.context
  }

  private async init(ctx: AudioContext): Promise<void> {
    await loadWorklets(ctx)
    const chain = await createMasterChain(ctx)
    this.masterChain = chain
    this.masterGain = ctx.createGain()
    this.masterGain.connect(chain.input)
    chain.lufsMeter.port.onmessage = (event: MessageEvent<LufsReading>) => this.lufsCallback?.(event.data)
    chain.limiter.port.onmessage = (event: MessageEvent<{ reductionDb?: number }>) => {
      if (typeof event.data.reductionDb === 'number') this.limiterReductionDb = event.data.reductionDb
    }
    this.graph = new MixGraph(ctx, this.masterGain)
    this.isReady = true
    if (this.mastering) this.setMastering(this.mastering)
    if (this.bypassed) this.applyBypass()
    if (this.project) this.graph.sync(this.project, 0)
    warpCache.onReady(() => this.restartFallbacks())

    // Timers in the page are throttled to once a second in a background tab; a worker's aren't.
    const source = 'setInterval(() => postMessage(0), 25)'
    this.clock = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
    this.clock.onmessage = () => this.tick()
  }

  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.getContext().decodeAudioData(data)
  }

  /** Play a sound on its own, to hear what it is. */
  async playOnce(buffer: AudioBuffer): Promise<AudioBufferSourceNode> {
    const ctx = this.getContext()
    if (ctx.state !== 'running') await ctx.resume()
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = 0.6
    source.buffer = buffer
    source.connect(gain).connect(ctx.destination)
    source.start()
    return source
  }

  // --- Project -----------------------------------------------------------------------------

  /** Bring the mixer in line with the project. Safe to call on every edit, also while playing. */
  setProject(p: ProjectData): void {
    const prev = this.project
    this.project = p
    warpCache.request(p.clips)
    warpCache.request(p.sessionClips)
    if (!this.graph || !this.context) return
    const now = this.context.currentTime
    this.graph.sync(p, now)
    if (!this.playing) {
      if (prev?.automation !== p.automation) applyAutomation(this.graph, p, this.pausedAt, now)
      return
    }
    if (prev && prev.bpm !== p.bpm) this.rebase(prev.bpm / p.bpm)
    else if (prev?.clips !== p.clips) this.refreshAudio()
    if (prev?.sessionClips !== p.sessionClips) this.refreshSession()
  }

  /** Restart only the arrangement clips that an edit actually touched. */
  private refreshAudio(): void {
    const p = this.project!
    const at = this.context!.currentTime + 0.005
    const pos = this.positionAt(at)
    const keep: ActiveAudio[] = []
    for (const a of this.audio) {
      if (p.clips.includes(a.clip)) keep.push(a)
      else a.stop(at)
    }
    this.audio = keep
    for (const clip of p.clips) {
      if (clip.midi || clip.muted || this.overridden.has(clip.trackId)) continue
      if (keep.some((a) => a.clip === clip)) continue
      // Later clips are picked up by the scheduler when their time comes.
      if (clip.timelineStart >= this.cursorPos || clipEnd(clip) <= pos) continue
      const channel = this.graph!.channels.get(clip.trackId)
      if (!channel) continue
      const into = Math.max(0, pos - clip.timelineStart)
      const started = startAudio(this.context!, channel, clip, into, at + Math.max(0, clip.timelineStart - pos))
      if (started) this.audio.push(started)
    }
  }

  private refreshSession(): void {
    const now = this.context!.currentTime + 0.005
    for (const [trackId, s] of this.session) {
      if (!s.current) continue
      const clip = this.sessionClip(s.current.clipId)
      if (!clip) {
        s.current.audio?.stop(now)
        s.current = null
        this.emitSession()
      } else if (s.current.audio && s.current.audio.clip !== clip) {
        s.current.audio.stop(now)
        this.startSessionAudio(trackId, s.current, clip, now)
      }
    }
  }

  /** The tempo changed under a running transport: keep the musical position, restart the sound. */
  private rebase(scale: number): void {
    const p = this.project!
    const now = this.context!.currentTime
    const musical = [...p.clips, ...p.sessionClips].some((c) => c.midi || c.warpBpm)
    const pos = this.getCurrentTime() * (musical ? scale : 1)
    for (const s of this.session.values()) {
      if (s.current) s.current.startCtx = now - (now - s.current.startCtx) * scale
      if (s.next) s.next.at = now + (s.next.at - now) * scale
    }
    this.startAt(pos, now + 0.02)
    for (const [trackId, s] of this.session) {
      const clip = s.current && this.sessionClip(s.current.clipId)
      if (s.current && clip && !clip.midi) this.startSessionAudio(trackId, s.current, clip, now + 0.02)
    }
  }

  /** A warped version finished rendering: swap it in for clips playing the pitched stand-in. */
  private restartFallbacks(): void {
    if (!this.playing || !this.context) return
    const at = this.context.currentTime + 0.01
    this.audio = this.audio.filter((a) => {
      if (a.source.playbackRate.value === 1 || !warpCache.isReady(a.clip)) return true
      a.stop(at)
      return false
    })
    this.refreshAudio()
    for (const [trackId, s] of this.session) {
      const a = s.current?.audio
      if (!s.current || !a || a.source.playbackRate.value === 1 || !warpCache.isReady(a.clip)) continue
      a.stop(at)
      this.startSessionAudio(trackId, s.current, a.clip as SessionClip, at)
    }
  }

  // --- Transport ---------------------------------------------------------------------------

  isPlaying(): boolean {
    return this.playing
  }

  isRecording(): boolean {
    return this.take !== null
  }

  getDuration(): number {
    return (this.project?.clips ?? []).reduce((max, c) => Math.max(max, clipEnd(c)), 0)
  }

  private positionAt(ctxTime: number): number {
    let seg = this.segments[0]
    for (const s of this.segments) if (s.ctx <= ctxTime) seg = s
    return seg ? Math.max(seg.pos, seg.pos + ctxTime - seg.ctx) : this.pausedAt
  }

  /** Playhead position in seconds, derived from the audio clock while playing. */
  getCurrentTime(): number {
    return this.playing && this.context ? this.positionAt(this.context.currentTime) : this.pausedAt
  }

  play(fromSeconds?: number, countInSeconds = 0): void {
    const ctx = this.getContext()
    if (ctx.state !== 'running') void ctx.resume()
    if (!this.isReady) {
      void this.ready!.then(() => this.play(fromSeconds, countInSeconds))
      return
    }
    const duration = this.getDuration()
    const current = this.getCurrentTime()
    const ended = duration > 0 && current >= duration - 0.01 && !this.take && this.session.size === 0
    const from = fromSeconds ?? (ended ? 0 : current)
    this.playing = true
    const start = ctx.currentTime + START_DELAY + countInSeconds
    if (countInSeconds > 0) {
      const beat = 60 / this.project!.bpm
      for (let i = 0; i * beat < countInSeconds - 0.01; i++) this.click(ctx.currentTime + START_DELAY + i * beat, i === 0)
    }
    this.startAt(from, start)
    this.tick()
  }

  /** Point the scheduler at `pos`, sounding from audio-clock time `when`. */
  private startAt(pos: number, when: number): void {
    this.silenceArrangement(this.context!.currentTime)
    for (const s of this.session.values()) s.current?.audio?.stop(this.context!.currentTime)
    this.segments = [{ ctx: when, pos }]
    this.cursorCtx = when
    this.cursorPos = pos
    this.fresh = true
  }

  pause(): void {
    if (!this.playing) return
    this.halt(this.getCurrentTime())
  }

  stop(): void {
    this.halt(0)
  }

  private halt(position: number): void {
    const now = this.context?.currentTime ?? 0
    this.silenceArrangement(now)
    for (const s of this.session.values()) s.current?.audio?.stop(now)
    if (this.session.size) {
      this.session.clear()
      this.emitSession()
    }
    this.playing = false
    this.pausedAt = Math.max(0, position)
  }

  seek(seconds: number): void {
    const clamped = Math.max(0, seconds)
    if (!this.playing) {
      this.pausedAt = clamped
      if (this.graph && this.project) applyAutomation(this.graph, this.project, clamped, this.context!.currentTime)
      return
    }
    // Running Session clips are independent of the timeline: leave them playing.
    const now = this.context!.currentTime
    this.silenceArrangement(now)
    this.segments = [{ ctx: now + 0.02, pos: clamped }]
    this.cursorCtx = now + 0.02
    this.cursorPos = clamped
    this.fresh = true
    this.tick()
  }

  private silenceArrangement(at: number, trackId?: string): void {
    const mine = (id: string) => trackId === undefined || id === trackId
    for (const a of this.audio) if (mine(a.clip.trackId)) a.stop(at)
    for (const v of this.voices) if (mine(v.trackId)) v.voice.kill(at)
    this.audio = this.audio.filter((a) => !mine(a.clip.trackId))
    this.voices = this.voices.filter((v) => !mine(v.trackId))
  }

  private tick(): void {
    const ctx = this.context
    const p = this.project
    if (!this.playing || !ctx || !this.graph || !p) return
    const now = ctx.currentTime

    // The page froze for longer than the lookahead: skip ahead rather than play a burst of late notes.
    if (this.cursorCtx < now - 0.05) {
      this.cursorPos += now - this.cursorCtx
      this.cursorCtx = now
      this.fresh = true
      this.silenceArrangement(now)
    }

    const horizon = now + LOOKAHEAD
    while (this.cursorCtx < horizon - 1e-6) {
      const looping = this.loop.enabled && !this.take && this.loop.end - this.loop.start > 0.05 && this.cursorPos < this.loop.end - 1e-6
      let end = horizon
      if (looping) end = Math.min(end, this.cursorCtx + this.loop.end - this.cursorPos)
      this.applyLaunches()
      for (const s of this.session.values()) {
        if (s.next && s.next.at > this.cursorCtx + 1e-6 && s.next.at < end) end = s.next.at
      }
      const length = end - this.cursorCtx
      const to = this.cursorPos + length

      const { audio, voices } = scheduleArrangement(ctx, this.graph, p, this.cursorPos, to, this.cursorCtx, {
        fresh: this.fresh,
        skip: (id) => this.overridden.has(id),
        limit: looping ? this.loop.end : undefined,
      })
      this.audio.push(...audio)
      this.voices.push(...voices)
      this.scheduleSession(this.cursorCtx, end)
      applyAutomation(this.graph, p, this.cursorPos, this.cursorCtx)
      if (this.metronome) this.scheduleClicks(this.cursorPos, to, this.cursorCtx)

      this.fresh = false
      this.cursorCtx = end
      this.cursorPos = to
      if (looping && this.cursorPos >= this.loop.end - 1e-6) {
        for (const a of this.audio) a.stop(this.cursorCtx)
        this.audio = []
        this.cursorPos = this.loop.start
        this.segments.push({ ctx: this.cursorCtx, pos: this.cursorPos })
        this.fresh = true
      }
    }

    while (this.segments.length > 1 && this.segments[1].ctx <= now) this.segments.shift()
    this.voices = this.voices.filter((v) => v.end > now - 1)
    this.audio = this.audio.filter((a) => clipEnd(a.clip) > this.positionAt(now) - 0.5 || a.clip.timelineStart > this.cursorPos)

    const duration = this.getDuration()
    const idle = !this.take && !this.loop.enabled && this.session.size === 0
    if (idle && duration > 0 && this.getCurrentTime() >= duration) {
      // Let releases and effect tails ring; only the transport stops.
      this.voices = []
      this.audio = []
      this.halt(duration)
      this.onEndedCallback?.()
    }
  }

  // --- Metronome ---------------------------------------------------------------------------

  private scheduleClicks(from: number, to: number, when: number): void {
    const p = this.project!
    const beat = 60 / p.bpm
    for (let i = Math.ceil(from / beat - 1e-6); i * beat < to - 1e-9; i++) {
      this.click(when + Math.max(0, i * beat - from), i % p.beatsPerBar === 0)
    }
  }

  private click(when: number, accent: boolean): void {
    const ctx = this.context!
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = accent ? 1650 : 1100
    gain.gain.setValueAtTime(0.18, when)
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.05)
    // Straight to the speakers: the click must not hit the mastering chain or the loudness meter.
    osc.connect(gain).connect(ctx.destination)
    osc.start(when)
    osc.stop(when + 0.06)
  }

  // --- Session -----------------------------------------------------------------------------

  private sessionClip(id: string): SessionClip | undefined {
    return this.project?.sessionClips.find((c) => c.id === id)
  }

  /** Audio-clock time of the next launch point. */
  private nextLaunchTime(): number {
    if (!this.playing) return -Infinity
    if (this.launchQuantize <= 0) return this.cursorCtx
    const q = (this.launchQuantize * 60) / this.project!.bpm
    const target = Math.ceil(this.cursorPos / q - 1e-6) * q
    return this.cursorCtx + (target - this.cursorPos)
  }

  /** Queue clips (or null to stop) per track. All of them start on the same launch point. */
  launch(requests: { trackId: string; clipId: string | null }[]): void {
    const at = this.nextLaunchTime()
    for (const { trackId, clipId } of requests) {
      const s = this.session.get(trackId) ?? { current: null, next: null }
      if (clipId === null && !s.current && !s.next) continue
      s.next = { clipId, at }
      this.session.set(trackId, s)
    }
    if (!this.playing && requests.some((r) => r.clipId)) this.play()
    this.emitSession()
  }

  /** Give every track back to the arrangement. */
  backToArrangement(): void {
    const now = this.context?.currentTime ?? 0
    for (const [trackId, s] of this.session) {
      s.current?.audio?.stop(now)
      this.silenceArrangement(now, trackId)
      this.closeLaunch(trackId, this.getCurrentTime())
    }
    this.session.clear()
    this.overridden.clear()
    if (this.playing) this.seek(this.getCurrentTime())
    this.emitSession()
  }

  private applyLaunches(): void {
    let changed = false
    for (const [trackId, s] of this.session) {
      if (!s.next || s.next.at > this.cursorCtx + 1e-6) continue
      const { clipId } = s.next
      s.next = null
      changed = true
      s.current?.audio?.stop(this.cursorCtx)
      this.silenceArrangement(this.cursorCtx, trackId)
      this.overridden.add(trackId)
      this.closeLaunch(trackId, this.cursorPos)
      const clip = clipId ? this.sessionClip(clipId) : undefined
      if (!clip) {
        this.session.delete(trackId)
        continue
      }
      s.current = { clipId: clip.id, startCtx: this.cursorCtx, audio: null, fresh: true }
      if (!clip.midi) this.startSessionAudio(trackId, s.current, clip, this.cursorCtx)
      this.take?.launches.push({ trackId, clip, start: this.cursorPos, end: Infinity })
    }
    if (changed) this.emitSession()
  }

  private closeLaunch(trackId: string, position: number): void {
    for (const l of this.take?.launches ?? []) if (l.trackId === trackId && l.end === Infinity) l.end = position
  }

  private startSessionAudio(trackId: string, voice: SessionVoice, clip: SessionClip, when: number): void {
    const channel = this.graph!.channels.get(trackId)
    voice.audio = null
    if (!channel || clip.muted) return
    const elapsed = Math.max(0, when - voice.startCtx)
    if (!clip.loop && elapsed >= clip.duration) return
    voice.audio = startAudio(this.context!, channel, clip, clip.loop ? elapsed % clip.duration : elapsed, when, clip.loop)
  }

  private scheduleSession(from: number, to: number): void {
    let ended = false
    for (const [trackId, s] of this.session) {
      const voice = s.current
      const clip = voice && this.sessionClip(voice.clipId)
      if (!voice || !clip) continue
      if (!clip.loop && from - voice.startCtx >= clip.duration - 1e-6) {
        s.current = null
        if (!s.next) this.session.delete(trackId)
        ended = true
        continue
      }
      const channel = this.graph!.channels.get(trackId)
      if (!clip.midi || clip.muted || !channel) continue
      const voices = scheduleNotes(channel, clip.midi, clip.gainDb, this.project!, {
        from: from - voice.startCtx,
        to: to - voice.startCtx,
        when: from,
        length: clip.loop ? Infinity : clip.duration,
        originBeat: 0,
        chase: voice.fresh,
        limit: Infinity,
      })
      voice.fresh = false
      for (const v of voices) this.voices.push({ ...v, trackId })
    }
    if (ended) this.emitSession()
  }

  /** 0..1 progress through each running Session clip, for the pie indicators. */
  sessionProgress(trackId: string): number {
    const voice = this.session.get(trackId)?.current
    const clip = voice && this.sessionClip(voice.clipId)
    if (!voice || !clip || !this.context) return 0
    const elapsed = this.context.currentTime - voice.startCtx
    return elapsed < 0 ? 0 : (elapsed / clip.duration) % 1
  }

  private emitSession(): void {
    const status: SessionStatus = { playing: {}, queued: {}, overridden: [...this.overridden] }
    for (const [trackId, s] of this.session) {
      if (s.current) status.playing[trackId] = s.current.clipId
      if (s.next) status.queued[trackId] = s.next.clipId
    }
    this.sessionCallback?.(status)
  }

  onSessionChange(callback: ((status: SessionStatus) => void) | null): void {
    this.sessionCallback = callback
  }

  // --- Playing by hand ---------------------------------------------------------------------

  noteOn(trackId: string, pitch: number, velocity = 0.8): void {
    const ctx = this.getContext()
    if (ctx.state !== 'running') void ctx.resume()
    const instrument = this.graph?.channels.get(trackId)?.instrument
    if (!instrument) return
    this.noteOff(trackId, pitch)
    const voice = instrument.noteOn(pitch, velocity, ctx.currentTime + 0.002)
    let note: RecordedNote | null = null
    if (this.take && this.playing) {
      const position = this.getCurrentTime()
      note = { trackId, pitch, velocity, start: position, end: Infinity }
      const s = this.session.get(trackId)?.current
      const clip = s && this.sessionClip(s.clipId)
      if (s && clip?.midi) {
        const beats = (Math.max(0, ctx.currentTime - s.startCtx) * this.project!.bpm) / 60
        note.sessionClipId = clip.id
        note.sessionBeat = (beats + clip.midi.offsetBeats) % clip.midi.lengthBeats
      }
      this.take.notes.push(note)
    }
    this.held.set(`${trackId}|${pitch}`, { voice, note })
  }

  noteOff(trackId: string, pitch: number): void {
    const key = `${trackId}|${pitch}`
    const held = this.held.get(key)
    if (!held || !this.context) return
    held.voice.release(this.context.currentTime + 0.002)
    if (held.note) held.note.end = this.getCurrentTime()
    this.held.delete(key)
  }

  allNotesOff(): void {
    for (const key of [...this.held.keys()]) {
      const [trackId, pitch] = key.split('|')
      this.noteOff(trackId, Number(pitch))
    }
  }

  /** Play one note briefly, e.g. when clicking a pad or drawing in the piano roll. */
  audition(trackId: string, pitch: number, velocity = 0.8, seconds = 0.25): void {
    const ctx = this.getContext()
    if (ctx.state !== 'running') void ctx.resume()
    const voice = this.graph?.channels.get(trackId)?.instrument?.noteOn(pitch, velocity, ctx.currentTime + 0.002)
    voice?.release(ctx.currentTime + seconds)
  }

  // --- Recording ---------------------------------------------------------------------------

  /** Ask for the microphone. Rejects if the browser or the user says no. */
  async openInput(): Promise<void> {
    const ctx = this.getContext()
    await this.ready
    if (this.input) return
    const stream = await navigator.mediaDevices.getUserMedia({
      // These are tuned for calls and wreck music.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    const source = ctx.createMediaStreamSource(stream)
    const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0 })
    const chunks: { time: number; channels: Float32Array[] }[] = []
    node.port.onmessage = (e: MessageEvent<{ time: number; channels: Float32Array[] }>) => {
      if (this.take) chunks.push(e.data)
    }
    source.connect(node)
    this.input = { stream, source, node, chunks }
  }

  private closeInput(): void {
    if (!this.input) return
    this.input.source.disconnect()
    this.input.stream.getTracks().forEach((t) => t.stop())
    this.input = null
  }

  startRecording(countIn: boolean): void {
    const from = this.getCurrentTime()
    this.take = { from, to: from, notes: [], audio: null, launches: [] }
    if (this.input) this.input.chunks.length = 0
    const p = this.project!
    if (!this.playing) this.play(from, countIn ? (p.beatsPerBar * 60) / p.bpm : 0)
    else {
      // Punching in over a running Session: what is already playing counts from here.
      for (const [trackId, s] of this.session) {
        const clip = s.current && this.sessionClip(s.current.clipId)
        if (clip) this.take.launches.push({ trackId, clip, start: from, end: Infinity })
      }
    }
  }

  /** End the take and hand it over. The transport keeps running. */
  finishRecording(): Take | null {
    const take = this.take
    if (!take || !this.context) return null
    take.to = this.getCurrentTime()
    this.allNotesOff()
    for (const n of take.notes) if (n.end === Infinity || n.end < n.start) n.end = take.to
    for (const l of take.launches) l.end = Math.min(l.end, take.to)
    take.launches = take.launches.filter((l) => l.end - l.start > 0.02)
    if (this.input?.chunks.length) take.audio = this.assembleInput(this.input.chunks, take.from)
    this.take = null
    this.closeInput()
    return take
  }

  private assembleInput(chunks: { time: number; channels: Float32Array[] }[], from: number): Take['audio'] {
    const ctx = this.context!
    // You played along to sound that left the speakers late, and it arrived here late again.
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0)
    const start = this.positionAt(chunks[0].time) - (this.segments[0].ctx > chunks[0].time ? this.segments[0].ctx - chunks[0].time : 0) - latency
    const count = Math.max(...chunks.map((c) => c.channels.length))
    const total = chunks.reduce((n, c) => n + c.channels[0].length, 0)
    const skip = Math.max(0, Math.round((from - start) * ctx.sampleRate)) // the count-in
    if (total - skip < ctx.sampleRate * 0.05) return null
    const buffer = ctx.createBuffer(count, total - skip, ctx.sampleRate)
    for (let ch = 0; ch < count; ch++) {
      const all = new Float32Array(total)
      let at = 0
      for (const c of chunks) {
        all.set(c.channels[ch] ?? c.channels[0], at)
        at += c.channels[0].length
      }
      buffer.copyToChannel(all.subarray(skip), ch)
    }
    return { buffer, start: Math.max(from, start) }
  }

  // --- Mastering and metering --------------------------------------------------------------

  setMastering(m: MasteringParams): void {
    this.mastering = m
    const chain = this.masterChain
    if (!chain || !this.context) return
    const now = this.context.currentTime
    const set = (param: AudioParam, v: number) => param.setTargetAtTime(v, now, 0.01)
    set(this.masterGain!.gain, Math.pow(10, m.masterGainDb / 20))
    set(chain.eqLow.gain, m.eqLowDb)
    set(chain.eqMid.gain, m.eqMidDb)
    set(chain.eqHigh.gain, m.eqHighDb)
    set(chain.compressor.threshold, m.compressorThreshold)
    set(chain.compressor.ratio, m.compressorRatio)
    chain.limiter.port.postMessage({ ceilingDb: m.limiterCeilingDb })
  }

  setChainBypass(bypassed: boolean): void {
    this.bypassed = bypassed
    this.applyBypass()
  }

  private applyBypass(): void {
    const chain = this.masterChain
    if (!chain) return
    chain.input.disconnect()
    chain.input.connect(this.bypassed ? chain.output : chain.eqLow)
  }

  /** Current gain reduction in dB (negative = attenuating) for the compressor and limiter. */
  getReductionDb(): { compressor: number; limiter: number } {
    return { compressor: this.masterChain?.compressor.reduction ?? 0, limiter: this.limiterReductionDb }
  }

  getDeviceReductionDb(trackId: string, deviceId: string): number {
    const chain = trackId === 'master' ? this.graph?.masterChain : this.graph?.channels.get(trackId)?.chain
    return chain?.get(deviceId)?.getReductionDb?.() ?? 0
  }

  /** Restart the integrated-LUFS measurement (call when playback starts from a new point). */
  resetIntegratedLufs(): void {
    this.masterChain?.lufsMeter.port.postMessage({ resetIntegrated: true })
  }

  onLufsUpdate(callback: ((reading: LufsReading) => void) | null): void {
    this.lufsCallback = callback
  }

  private meterBuffer = new Float32Array(1024)
  /** Peak level right now, linear. */
  private spectra = new WeakMap<AnalyserNode, { node: AnalyserNode; bins: Float32Array<ArrayBuffer> }>()
  /** Loudness per frequency bin (dB) of what a track or the master is playing, or null before there is any sound. */
  getSpectrum(trackId: string): { bins: Float32Array; binHz: number } | null {
    const tap = trackId === 'master' ? this.masterChain?.analyser : this.graph?.channels.get(trackId)?.analyser
    if (!tap || !this.context) return null
    let s = this.spectra.get(tap)
    if (!s) {
      const node = this.context.createAnalyser()
      node.fftSize = 4096
      node.smoothingTimeConstant = 0.8
      tap.connect(node)
      s = { node, bins: new Float32Array(node.frequencyBinCount) }
      this.spectra.set(tap, s)
    }
    s.node.getFloatFrequencyData(s.bins)
    return { bins: s.bins, binHz: this.context.sampleRate / 4096 }
  }

  getLevel(trackId: string): number {
    const analyser = trackId === 'master' ? this.masterChain?.analyser : this.graph?.channels.get(trackId)?.analyser
    if (!analyser) return 0
    analyser.getFloatTimeDomainData(this.meterBuffer)
    let peak = 0
    for (const v of this.meterBuffer) if (Math.abs(v) > peak) peak = Math.abs(v)
    return peak
  }

  onEnded(callback: (() => void) | null): void {
    this.onEndedCallback = callback
  }

  /** Clips an outside caller may treat as sounding now (used by tests). */
  activeClips(): Clip[] {
    return this.audio.map((a) => a.clip)
  }
}

export const audioEngine = new AudioEngine()

if (import.meta.env.DEV) {
  ;(window as unknown as { __audioEngine: AudioEngine }).__audioEngine = audioEngine
}
