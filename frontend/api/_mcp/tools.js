import { z } from 'zod'

const track = z.string().describe('Track name or id')
const trackOrMaster = z.string().describe('Track name or id, or "master"')
const clip = z.string().describe('Clip id from get_project')
const bar = z.number().min(1).max(10000)
const bars = z.number().positive().max(10000)
const db = z.number().min(-60).max(6)
const params = z.record(z.string(), z.union([z.number(), z.string()])).describe('Parameter ids and values; see list_sounds with device. Choices also take their name.')
const INSTRUMENT = z.enum(['synth', 'wave', 'kick', 'drums', 'recorded', 'sampler']).describe('wave: the deep synth, with morphing wavetables, FM, sync, sub, noise, eight filters and a modulation matrix. kick: builds techno kicks from pitch fall, click, distortion and rumble; the note is C1. synth: simple analog. recorded: real piano, guitars, basses, strings, winds. sampler: plays a sample on the keys, sliced, stretched or in grains')
const mixer = {
  volume_db: db.optional().describe('Fader. 0 is unity, -60 is silence'),
  pan: z.number().min(-1).max(1).optional(),
  muted: z.boolean().optional(),
  soloed: z.boolean().optional(),
  sends_db: z.record(z.string(), db).optional().describe('Level into each return track by name, e.g. {"A Reverb": -18}'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}
const content = {
  pattern: z.string().optional().describe('Melodies, bass and chords as text: note:length pairs in sixteenths, "." is a rest, "+" makes a chord. "A1:2 .:2 C3+E3+G3:8 F#2:4". C3 is middle C (MIDI 60). "|" may separate bars.'),
  drums: z.record(z.string(), z.string()).optional().describe('Drum rows by pad, one character per sixteenth: X accent, x hit, o ghost, . rest. {"kick":"X...X...X...X...","hat":"..x...x...x...x."}. Shorter rows repeat. Pads: kick rim snare clap snare2 tomLow hat perc pedal tomMid open shaker tomHigh crash bell ride.'),
  notes: z.array(z.object({
    pitch: z.union([z.string(), z.number().int().min(0).max(127)]).describe('"F#2", a pad name, or a MIDI number'),
    start: z.number().min(0).describe('In beats from the clip start'),
    length: z.number().positive().describe('In beats'),
    velocity: z.number().min(0.01).max(1).optional(),
  })).max(5000).optional().describe('Exact notes, for timing the text forms cannot express'),
  velocity: z.number().min(0.05).max(1).optional().describe('Overall velocity for pattern; default 0.8'),
  content_bars: z.number().positive().optional().describe('Length of the content before it loops; worked out from the notes if left out'),
}
const listening = {
  start_bar: bar.optional(), bars: bars.optional().describe('Default 4, or 8 for the master. Up to 90 seconds'),
  format: z.enum(['mp3', 'wav']).optional().describe('Default mp3; wav only fits for a few seconds'),
  picture: z.boolean().optional().describe('Include a spectrogram image. Default true'),
  as: z.enum(['audio', 'link']).optional().describe('audio (default): the sound itself, plus a link. link: only a link to the file, for clients that cannot take audio in an answer'),
}
const discard = z.boolean().optional().describe('Replace a song that was never saved. Only after the user agrees. Named projects save themselves.')

const READ = { readOnlyHint: true, openWorldHint: false }
const EDIT = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
const REMOVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }

/** Every tool is carried out by the command of the same name in frontend/src/remote/commands.ts. */
export const TOOLS = {
  get_project: { title: 'Look at the project', annotations: READ, input: {}, description: 'The whole project: tempo, scale, tracks with their sounds, effects, levels and clips, Session scenes, automation and mastering. Start here, and again whenever the user may have changed something.' },
  get_notes: { title: 'Read a clip', annotations: READ, input: { clip }, description: 'The notes inside a MIDI clip.' },
  list_sounds: { title: 'List sounds', annotations: READ, input: { device: z.string().optional().describe('An instrument or effect type, to get its parameters and ranges') }, description: 'What there is to work with: recorded instruments, synth presets, drum kits and pads, effects, scales and example songs. With device, that device\'s parameters.' },
  render_preview: {
    title: 'Listen to tracks', annotations: READ,
    input: {
      track: track.optional(), tracks: z.array(z.string()).max(30).optional().describe('Several tracks heard together, e.g. kick and bass'), ...listening,
      effects: z.enum(['on', 'off', 'both']).optional().describe('off: the bare sound. both: one after the other, to compare'),
    },
    description: 'Hear a track, or a group of tracks, on its own: returns the audio itself, a spectrogram and measurements. Use it after every sound design step. Before mastering, with fader and pan.',
  },
  render_master: {
    title: 'Listen to the song', annotations: READ,
    input: { ...listening, compare_unmastered: z.boolean().optional().describe('Also return it without the mastering chain') },
    description: 'Hear the finished mix of some bars, 8 by default: returns the audio itself, a spectrogram and measurements.',
  },
  render_stems: {
    title: 'Listen to each track', annotations: READ,
    input: { tracks: z.array(z.string()).max(30).optional().describe('Default: every track that plays there'), ...listening },
    description: 'One audio file and one set of measurements per track for the same bars. Pictures only with picture: true.',
  },
  analyze_mix: {
    title: 'Measure the mix', annotations: READ,
    input: { start_bar: bar.optional(), bars: bars.optional(), per_track: z.boolean().optional().describe('Default true. False is quicker.') },
    description: 'Numbers without the audio: loudness (integrated and short-term LUFS), true peak, range, punch (crest), spectrum in ten bands, stereo correlation, attacks and main pitch, for the master and each track; plus where tracks mask each other and whether kick and bass cancel. Give it 4 to 8 bars from the fullest section; long ranges are slow.',
  },
  set_song: {
    title: 'Set tempo and key', annotations: EDIT,
    input: { bpm: z.number().min(20).max(400).optional(), beats_per_bar: z.number().int().min(2).max(7).optional(), swing: z.number().min(50).max(75).optional().describe('50 is straight, 66 is triplet'), root: z.string().regex(/^[A-G][#b]?$/).optional(), scale: z.string().optional() },
    description: 'Tempo, time signature, swing, and the scale highlighted in the piano roll. MIDI follows a tempo change. The scale is a guide: it does not move notes.',
  },
  add_track: {
    title: 'Add a track', annotations: EDIT,
    input: { name: z.string().min(1).max(60), kind: z.enum(['midi', 'audio', 'return']).optional(), instrument: INSTRUMENT.optional(), preset: z.string().optional().describe('A synth, wave or kick preset, a drum kit or a recorded instrument, by name from list_sounds'), params: params.optional(), ...mixer },
    description: 'Add a track. MIDI tracks (the default) play an instrument; return tracks hold effects that others send to.',
  },
  update_track: {
    title: 'Change a track', annotations: EDIT,
    input: { track, name: z.string().min(1).max(60).optional(), instrument: INSTRUMENT.optional(), preset: z.string().optional(), params: params.optional().describe('Only together with instrument or preset. To turn a single knob use set_device.'), position: z.number().int().min(1).optional().describe('Place in the track list, from 1'), ...mixer },
    description: 'Rename a track, set its level, pan, mute, solo, sends or place, or load another instrument or preset.',
  },
  delete_track: { title: 'Delete a track', annotations: REMOVE, input: { track }, description: 'Delete a track and everything on it.' },
  write_clip: {
    title: 'Write notes', annotations: EDIT,
    input: {
      track: track.optional(), start_bar: bar.optional().describe('Arrangement position. Bars count from 1'), bars: bars.optional().describe('How long it plays. Longer than the content and it loops'),
      scene: z.string().optional().describe('Put it in this Session scene instead of the arrangement; a new name makes a new scene'),
      clip: clip.optional().describe('Rewrite this clip instead of making one'), name: z.string().max(60).optional(), replace: z.boolean().optional().describe('Write over what is already in those bars'), ...content,
    },
    description: 'Write a MIDI clip: a new one in the arrangement (track + start_bar) or the Session (track + scene), or new content for an existing one (clip). Give exactly one of pattern, drums or notes. Content repeats to fill bars, so write a loop once and stretch it with bars.',
  },
  update_clip: {
    title: 'Change a clip', annotations: EDIT,
    input: { clip, start_bar: bar.optional(), bars: bars.optional(), track: track.optional().describe('Move it to this track'), name: z.string().max(60).optional(), muted: z.boolean().optional(), transpose: z.number().int().min(-48).max(48).optional().describe('Semitones up or down from where it is now'), gain_db: z.number().min(-24).max(24).optional().describe('Audio clips') },
    description: 'Move, lengthen, shorten, mute, rename or transpose a clip.',
  },
  delete_clip: { title: 'Delete a clip', annotations: REMOVE, input: { clip }, description: 'Delete one clip.' },
  edit_range: {
    title: 'Edit a range of bars', annotations: REMOVE,
    input: { action: z.enum(['copy', 'delete', 'silence', 'crop_song']), start_bar: bar, bars, tracks: z.array(z.string()).optional().describe('Default: all'), to_bar: bar.optional().describe('For copy: where it goes') },
    description: 'Work on the arrangement in bars across tracks: copy a section elsewhere, delete it (leaves a gap), silence it, or crop the whole song down to it.',
  },
  add_effect: {
    title: 'Add an effect', annotations: EDIT,
    input: { track: trackOrMaster, type: z.enum(['eq', 'compressor', 'filter', 'saturator', 'delay', 'reverb', 'chorus', 'phaser', 'tremolo', 'crusher', 'utility', 'limiter', 'multidist', 'multicomp', 'tape', 'convolution', 'granular', 'shifter', 'resonator', 'transient', 'stutter']), preset: z.string().optional(), params: params.optional(), sidechain_track: track.optional().describe('Compressor: duck from this track, usually the kick'), position: z.number().int().min(1).optional() },
    description: 'Add an effect to a track, a return or the master, at the end of the chain unless position is given.',
  },
  set_device: {
    title: 'Turn knobs', annotations: EDIT,
    input: { track: trackOrMaster, device: z.string().describe('Device id, its type if there is only one, or "instrument"'), params: params.optional(), on: z.boolean().optional(), sidechain_track: z.string().optional().describe('Empty text turns the sidechain off') },
    description: 'Change parameters of an instrument or effect, or switch it on or off. Other parameters keep their values.',
  },
  remove_effect: { title: 'Remove an effect', annotations: REMOVE, input: { track: trackOrMaster, device: z.string().describe('Device id, or its type if there is only one') }, description: 'Take an effect off a track or the master.' },
  automate: {
    title: 'Automate', annotations: EDIT,
    input: { track, target: z.string().describe('"volume", "pan", "send:A Reverb", or device:parameter such as "synth:cutoff" or "filter:freq"'), points: z.array(z.object({ bar, value: z.number() })).max(500).describe('In the unit of the parameter; volume and sends in dB. Straight lines between points. Empty removes the automation') },
    description: 'Draw how a control moves along the arrangement: filter sweeps, builds, fades. Replaces what was drawn for that control.',
  },
  transport: {
    title: 'Play and stop', annotations: EDIT,
    input: { action: z.enum(['play', 'pause', 'stop']).optional(), from_bar: bar.optional(), loop: z.union([z.literal(false), z.object({ start_bar: bar, bars })]).optional().describe('Loop these bars, or false for no loop') },
    description: 'Play, pause, stop, move the playhead or set a loop, for the user to listen.',
  },
  session: {
    title: 'Launch Session clips', annotations: EDIT,
    input: { action: z.enum(['launch_scene', 'launch_clip', 'stop_track', 'stop_all', 'back_to_arrangement']), target: z.string().optional().describe('Scene name, clip id or track') },
    description: 'Play the Session: launch a scene or clip in time, or stop. Tracks playing Session clips ignore the arrangement until back_to_arrangement.',
  },
  polish_song: {
    title: 'Make it sound good', annotations: EDIT,
    input: {
      style: z.enum(['band', 'club', 'acoustic', 'orchestra', 'keep']).describe('Sounds to use. keep leaves the sounds alone and only mixes and masters'),
      roles: z.record(z.string(), z.enum(['kick', 'drums', 'bass', 'chords', 'pad', 'lead', 'vocal', 'other'])).optional().describe('By track, where the guess from names and notes would be wrong'),
    },
    description: 'One go at making a raw arrangement, such as an imported MIDI file, sound finished: picks a sound per track, removes stray notes, adds EQ, ducking, space and panning, balances levels by measuring, and masters. Replaces instruments, so ask before using it on a song the user has already shaped. A good base to refine afterwards. The mastering part is not covered by undo.',
  },
  set_mastering: {
    title: 'Master', annotations: EDIT,
    input: { low_db: z.number().min(-12).max(12).optional(), mid_db: z.number().min(-12).max(12).optional(), high_db: z.number().min(-12).max(12).optional(), threshold_db: z.number().min(-60).max(0).optional(), ratio: z.number().min(1).max(20).optional(), ceiling_db: z.number().min(-12).max(0).optional(), gain_db: z.number().min(-24).max(24).optional() },
    description: 'The final chain over the whole song: EQ, glue compressor, limiter ceiling and gain. Streaming services play at about -14 LUFS; club music is often -8 to -10. Check with analyze_mix. Not covered by undo.',
  },
  history: { title: 'Undo or redo', annotations: EDIT, input: { action: z.enum(['undo', 'redo']), steps: z.number().int().min(1).max(50).optional() }, description: 'Undo or redo. Each tool call is one step, but the user\'s own edits are steps too, so look at the project afterwards.' },
  project_file: {
    title: 'Open and save projects', annotations: REMOVE,
    input: { action: z.enum(['list', 'save', 'new', 'open', 'open_example', 'keep_version', 'list_versions', 'open_version']), name: z.string().max(80).optional().describe('Project, example, or version id'), discard_current: discard },
    description: 'List, save or open projects kept in the browser, open an example song, or start a new project. Once saved under a name, a project keeps saving itself. keep_version sets the present state aside before a big change; list_versions and open_version bring earlier states back, including unsaved songs that were replaced.',
  },
  batch: {
    title: 'Do several things at once', annotations: EDIT,
    input: { steps: z.array(z.object({ tool: z.string(), args: z.record(z.string(), z.any()).optional() })).min(1).max(200), brief: z.boolean().optional().describe('Default true: answers with ids only') },
    description: 'Run many edits as one: quicker, one undo step, and all or nothing. If a step fails, the project is left as it was. Steps are other tools with their arguments: set_song, add_track, update_track, delete_track, write_clip, update_clip, delete_clip, edit_range, add_effect, set_device, remove_effect, automate, set_mastering. Later steps can use tracks by the name an earlier step gave them. Good for laying down a whole arrangement.',
  },
  search_sounds: {
    title: 'Search free sounds', annotations: { ...READ, openWorldHint: true },
    input: { query: z.string().min(1).max(100).describe('A few English words: "vinyl crackle", "crowd cheer"'), kind: z.enum(['any', 'hit', 'loop']).optional().describe('hit: under 2.5 seconds'), page: z.number().int().min(1).max(20).optional() },
    description: 'Search recorded sounds on Freesound that are free for any use: percussion, voices, textures, effects, loops. Searches may be limited per day, so make each one count.',
  },
  add_sound: {
    title: 'Add a found sound', annotations: { ...EDIT, openWorldHint: true },
    input: { sound: z.string().describe('Id from search_sounds'), track: track.optional().describe('An audio track; without one a new track is made. With pad, a track with a drum rack'), start_bar: bar.optional(), pad: z.string().optional().describe('Put it on this drum pad instead of the arrangement') },
    description: 'Download a sound found with search_sounds and place it in the arrangement, or on a drum pad.',
  },
  import_file: {
    title: 'Import a file', annotations: { ...EDIT, openWorldHint: true },
    input: { path: z.string().describe('Absolute path on this computer: .mid, .wav, .mp3, .flac, .ogg, .m4a, .aiff, or a .zip of them'), track: track.optional(), start_bar: bar.optional() },
    description: 'Bring an audio or MIDI file from this computer into the project. A MIDI file imported into an empty project sets its tempo.',
  },
  export_song: { title: 'Export', annotations: EDIT, input: { format: z.enum(['wav', 'mp3', 'stems', 'midi']) }, description: "Render the arrangement. The file lands in the browser's downloads." },
}
