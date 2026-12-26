export type TrackKind = 'audio' | 'midi' | 'return'

export type EffectType =
  | 'eq'
  | 'compressor'
  | 'filter'
  | 'saturator'
  | 'delay'
  | 'reverb'
  | 'chorus'
  | 'phaser'
  | 'tremolo'
  | 'crusher'
  | 'utility'
  | 'limiter'
  | 'multidist'
  | 'multicomp'
  | 'tape'
  | 'convolution'
  | 'granular'
  | 'shifter'
  | 'resonator'
  | 'transient'
  | 'stutter'
  | 'rack'
export type InstrumentType = 'synth' | 'drums' | 'sampler' | 'recorded' | 'wave' | 'kick'

/** One recording of a multisampled instrument, and when to use it. Several for the same notes take turns. */
export interface Zone {
  bufferId: string
  name: string
  /** The key it was played at. */
  root: number
  lo: number
  hi: number
  /** 0..1 */
  velLo: number
  velHi: number
}

/** One unit in a track's chain. `params` only holds values that differ from the definition's default. */
export interface Device {
  id: string
  type: EffectType | InstrumentType
  on: boolean
  params: Record<string, number>
  /** Added by "Make it sound good", which replaces it the next time. */
  auto?: boolean
  /** Inside this rack, in this parallel chain (from 1). */
  rack?: string
  chain?: number
  /** Compressor only: duck from this track's signal instead of its own. */
  sidechainTrackId?: string
  /** Sampler: more recordings, by key and velocity. They replace the single sample. */
  zones?: Zone[]
  /** Sampler: the sample it plays. Convolution: a recorded space of one's own. */
  bufferId?: string
  sampleName?: string
  /** Drum rack: user samples replacing the synthesized sound of a pad, by MIDI pitch. */
  pads?: Record<number, { bufferId: string; name: string }>
}

export interface Track {
  id: string
  kind: TrackKind
  name: string
  volume: number
  muted: boolean
  soloed: boolean
  /** Stereo pan, -1 (left) .. 0 (center) .. 1 (right). */
  pan: number
  /** Overrides the colour derived from the stem name. */
  color?: string
  armed: boolean
  /** This audio track stands in for another, frozen one: its id. */
  freezes?: string
  instrument?: Device
  devices: Device[]
  /** Post-fader send level per return track id, linear. */
  sends: Record<string, number>
}

export interface Note {
  id: string
  /** MIDI pitch, 60 = C3 (Ableton naming). */
  pitch: number
  /** In beats, relative to the start of the clip's content. */
  start: number
  length: number
  /** 0..1 */
  velocity: number
  /** How likely it is to play each time round, 0..1. Always, when absent. */
  chance?: number
  /** Pitch along the note, in semitones, at beats from its start. Straight lines between. */
  bend?: { at: number; semitones: number }[]
  /** Instrument parameters set differently for this note only. */
  locks?: Record<string, number>
}

/** MIDI content repeats every `lengthBeats`, so a clip longer than its content loops. */
export interface MidiContent {
  notes: Note[]
  lengthBeats: number
  /** Which content beat plays at the clip's left edge. */
  offsetBeats: number
  /** Played a little differently every time round: velocity as a share, timing in milliseconds. */
  vary?: { velocity?: number; timing?: number }
}

export interface Clip {
  id: string
  trackId: string
  /** Empty for MIDI clips. */
  bufferId: string
  name?: string
  /** Position on the shared arrangement timeline, in seconds. */
  timelineStart: number
  /**
   * Where in the source this clip starts (enables non-destructive trim). Measured in timeline
   * seconds, i.e. after warping: divide by `stretch` for a position in the original buffer.
   */
  bufferOffset: number
  duration: number
  fadeIn: number
  fadeOut: number
  /** Per-clip gain trim in dB (0 = unchanged) — fix a too-loud/too-quiet piece locally. */
  gainDb: number
  /** When true this piece plays silent — used to "silence a part" of a track in place. */
  muted: boolean
  midi?: MidiContent
  /** Tempo of the source audio. When set the clip is warped: it follows the project tempo. */
  warpBpm?: number
  /** Timeline seconds per second of source audio. 1 (or absent) = original speed. */
  stretch?: number
  /** Transposition in semitones, independent of speed. */
  semitones?: number
}

/** A clip living in the Session grid instead of on the timeline. */
export interface SessionClip extends Clip {
  sceneId: string
  /** Off = one-shot. */
  loop: boolean
}

export interface Scene {
  id: string
  name: string
}

export interface AutomationPoint {
  id: string
  /** Timeline seconds. */
  t: number
  /** In the parameter's own unit. */
  v: number
  /** How the line to the next point bends: 0 straight, 1 slow then fast, -1 fast then slow. */
  curve?: number
}

export interface AutomationLane {
  id: string
  trackId: string
  /** 'volume' | 'pan' | 'send:<returnId>' | 'dev:<deviceId>:<param>' */
  target: string
  points: AutomationPoint[]
}

export interface DecodedAudio {
  id: string
  fileName: string
  buffer: AudioBuffer
}

/** Everything that makes up a song. This is what undo tracks, what is saved, and what is rendered. */
export interface ProjectData {
  tracks: Track[]
  clips: Clip[]
  sessionClips: SessionClip[]
  scenes: Scene[]
  automation: AutomationLane[]
  masterDevices: Device[]
  bpm: number
  beatsPerBar: number
  /** Percent; 50 is straight. Delays every second sixteenth note of MIDI clips. */
  swing: number
  /** Highlighted in the piano roll. `root` is a pitch class, 0 = C. */
  scale: { root: number; name: string }
}
