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
const chance = z.number().min(0).max(1).describe('How likely the note is to play each time round, 0 to 1. The same dice every playback, so an export matches')
const bend = z.array(z.object({ at: z.number().min(0).describe('Beats from the start of the note'), semitones: z.number().min(-48).max(48) })).max(64).describe('Pitch bend of this note alone, in straight lines between points')
const locks = z.record(z.string(), z.union([z.number(), z.string()])).describe('Instrument parameters just for this note, e.g. {"cutoff": 4000}. On drums: vol, tune, decay, pan')
const content = {
  pattern: z.string().optional().describe('Melodies, bass and chords as text: note:length pairs in sixteenths, "." is a rest, "+" makes a chord. "A1:2 .:2 C3+E3+G3:8 F#2:4". C3 is middle C (MIDI 60). "|" may separate bars.'),
  drums: z.record(z.string(), z.string()).optional().describe('Drum rows by pad, one character per sixteenth: X accent, x hit, o ghost, . rest. {"kick":"X...X...X...X...","hat":"..x...x...x...x."}. Shorter rows repeat. E(5,16) spreads 5 hits evenly over 16 steps (Euclidean), E(5,16,2) starts it 2 steps later, XE(…) accents. Pads: kick rim snare clap snare2 tomLow hat perc pedal tomMid open shaker tomHigh crash bell ride.'),
  notes: z.array(z.object({
    pitch: z.union([z.string(), z.number().int().min(0).max(127)]).describe('"F#2", a pad name, or a MIDI number'),
    start: z.number().min(0).describe('In beats from the clip start'),
    length: z.number().positive().describe('In beats'),
    velocity: z.number().min(0.01).max(1).optional(), chance: chance.optional(), bend: bend.optional(), locks: locks.optional(),
  })).max(5000).optional().describe('Exact notes, for timing the text forms cannot express'),
  polymeter: z.boolean().optional().describe('With drums: rows of different lengths run against each other, e.g. 16 against 7, until they meet again'),
  velocity: z.number().min(0.05).max(1).optional().describe('Overall velocity for pattern; default 0.8'),
  content_bars: z.number().positive().optional().describe('Length of the content before it loops; worked out from the notes if left out'),
}
const listening = {
  start_bar: bar.optional(), bars: bars.optional().describe('Default 4, or 8 for the master. Up to 90 seconds'),
  format: z.enum(['mp3', 'wav']).optional().describe('Default mp3; wav only fits for a few seconds'),
  picture: z.boolean().optional().describe('Include a spectrogram image. Default true'),
  as: z.enum(['audio', 'link']).optional().describe('audio (default): the sound itself, plus a link. link: only a link to the file, for clients that cannot take audio in an answer'),
}
const rackId = z.string().describe('Id of the rack; not needed if the track has only one')
const sampleId = z.string().max(100).describe('Sample id from search_samples, import_sample or a tool that makes samples')
const note = z.union([z.string(), z.number().int().min(0).max(127)])
const tail = z.boolean().optional().describe('Let echoes and reverb ring out past the end')
const source = { sample: sampleId.optional(), clip: clip.optional().describe('An audio clip instead of a sample; it is changed in place') }
const SOURCE = 'Give a sample, which stays as it is and gives a new one, or an audio clip, which is changed in place.'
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
    input: { track: trackOrMaster, type: z.enum(['eq', 'compressor', 'filter', 'saturator', 'delay', 'reverb', 'chorus', 'phaser', 'tremolo', 'crusher', 'utility', 'limiter', 'multidist', 'multicomp', 'tape', 'convolution', 'granular', 'shifter', 'resonator', 'transient', 'stutter', 'rack']).describe('rack: up to four chains of effects in parallel, mixed with the dry sound'), preset: z.string().optional(), params: params.optional(), sidechain_track: track.optional().describe('Compressor: duck from this track, usually the kick'), position: z.number().int().min(1).optional().describe('Place in the track\'s chain, or in the rack\'s chain, from 1'), rack: rackId.optional(), chain: z.number().int().min(1).max(4).optional().describe('Put it inside a rack, in this parallel chain. Default 1') },
    description: 'Add an effect to a track, a return or the master, at the end of the chain unless position is given. For parallel processing add a rack, then effects with chain 1 to 4; the rack has the level, pan and mute of each chain (vol1, pan1, mute1…) and of the dry sound (dry, -60 is off). Chains are kept in time with each other.',
  },
  set_device: {
    title: 'Turn knobs', annotations: EDIT,
    input: { track: trackOrMaster, device: z.string().describe('Device id, its type if there is only one, or "instrument"'), params: params.optional(), on: z.boolean().optional(), sidechain_track: z.string().optional().describe('Empty text turns the sidechain off'), rack: rackId.optional(), chain: z.number().int().min(0).max(4).optional().describe('Move the effect into this chain of a rack; 0 takes it out'), position: z.number().int().min(1).optional().describe('Move it to this place in its chain') },
    description: 'Change parameters of an instrument or effect, switch it on or off, or move an effect along its chain or in and out of a parallel rack. Other parameters keep their values.',
  },
  remove_effect: { title: 'Remove an effect', annotations: REMOVE, input: { track: trackOrMaster, device: z.string().describe('Device id, or its type if there is only one') }, description: 'Take an effect off a track or the master.' },
  automate: {
    title: 'Automate', annotations: EDIT,
    input: { track, target: z.string().describe('"volume", "pan", "send:A Reverb", or device:parameter such as "synth:cutoff" or "filter:freq"'), points: z.array(z.object({ bar, value: z.number(), curve: z.number().min(-1).max(1).optional().describe('Bend of the line to the next point: above 0 starts slowly, below 0 quickly') })).max(500).describe('In the unit of the parameter; volume and sends in dB. Straight lines between points unless curve is given. Empty removes the automation') },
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
    description: 'Run many edits as one: quicker, one undo step, and all or nothing. If a step fails, the project is left as it was. Steps are other tools with their arguments: set_song, add_track, update_track, delete_track, write_clip, update_clip, delete_clip, edit_range, add_effect, set_device, remove_effect, automate, shape_notes, set_mastering. Later steps can use tracks by the name an earlier step gave them. Good for laying down a whole arrangement.',
  },
  search_samples: {
    title: 'Search samples', annotations: { ...READ, openWorldHint: true },
    input: {
      query: z.string().max(100).optional().describe('A few English words: "distorted warehouse", "whisper"'),
      category: z.string().optional().describe('kick, rumble, bass, metal, percussion, hat, snare, break, loop, impact, riser, texture, drone, stab, voice or glitch'),
      character: z.string().max(100).optional().describe('dark, industrial, punchy, lo-fi, short…'), bpm: z.number().min(20).max(400).optional().describe('Loops near this tempo'), key: z.string().max(12).optional().describe('F, A#, Cm'),
      source: z.enum(['library', 'online']).optional().describe('online: recorded sounds on Freesound, free for any use: voices, whispers, field recordings, found sounds. Searches there may be limited per day. Left out: the library, and online only if it has nothing'),
      page: z.number().int().min(1).max(20).optional(),
    },
    description: 'Find a sample by words, category, character, tempo or key. MyDAW has its own library of kicks, rumbles, metal, breaks, impacts, textures and more, and can search Freesound for real recordings.',
  },
  preview_sample: {
    title: 'Listen to a sample', annotations: { ...READ, openWorldHint: true },
    input: { sample: sampleId, format: listening.format, picture: listening.picture, as: listening.as },
    description: 'Hear a sample before using it: the audio, a waveform and spectrogram, measurements, tempo, key and licence.',
  },
  import_sample: {
    title: 'Bring in a sample', annotations: { ...EDIT, openWorldHint: true },
    input: { name: z.string().min(1).max(80), url: z.string().max(2000).optional().describe('An https link to an audio file, on a site that lets other pages read it'), data: z.string().max(4_000_000).optional().describe('The audio file itself in base64, up to about 3 MB'), bpm: z.number().min(20).max(400).optional().describe('Its tempo, if it is a loop') },
    description: 'Bring your own audio in as a sample, from a link or as data. Only use audio the user has the right to use.',
  },
  load_sample: {
    title: 'Use a sample', annotations: { ...EDIT, openWorldHint: true },
    input: {
      sample: sampleId, track: trackOrMaster.optional().describe('Left out, a new track is made'),
      as: z.enum(['clip', 'instrument', 'layer', 'reverb']).optional().describe('clip: in the arrangement (default on audio tracks); loops follow the song tempo. instrument: across the keys of a sampler (default on MIDI tracks). layer: one more layer of a multisampled sampler. reverb: the space of a convolution reverb'),
      name: z.string().max(60).optional().describe('Of the new track'), start_bar: bar.optional(), repeat: z.number().int().min(1).max(200).optional().describe('Clips: how many times in a row'), replace: z.boolean().optional().describe('Write over what is there'),
      root: note.optional().describe('The key that plays it as recorded. Worked out from the sound if left out'),
      low_key: note.optional(), high_key: note.optional(), low_velocity: z.number().min(0).max(1).optional(), high_velocity: z.number().min(0).max(1).optional().describe('Layers: the keys and velocities that play it. Layers that overlap take turns (round robin)'),
    },
    description: 'Put a sample to use: as a clip, as an instrument to play with write_clip, as a layer of a multisampled instrument, or as a reverb space.',
  },
  assign_drum_pad: {
    title: 'Put a sample on a pad', annotations: { ...EDIT, openWorldHint: true },
    input: { sample: sampleId, pad: z.string().describe('kick, snare, clap, hat… as in write_clip'), track: track.optional().describe('A track with a drum rack. Left out, a new one is made'), name: z.string().max(60).optional(), volume_db: z.number().min(-24).max(12).optional(), tune: z.number().min(-24).max(24).optional(), decay: z.number().optional(), pan: z.number().min(-1).max(1).optional() },
    description: 'Put a sample on a pad of a drum rack.',
  },
  shape_notes: {
    title: 'Shape notes', annotations: EDIT,
    input: {
      clip, only: z.array(z.union([z.string(), z.number().int()])).max(128).optional().describe('Just these pitches or pads'), steps: z.array(z.number().int().min(1).max(4096)).max(512).optional().describe('Just the notes on these sixteenths of the clip, counting from 1'),
      quantize: z.number().min(0).max(1).optional().describe('Pull to the sixteenth grid by this much, before any groove'), groove: z.string().optional().describe('light swing, mpc swing, heavy swing, laid back, pushed, drunk, techno drive or shaker, or the id of a clip whose feel to copy'), amount: z.number().min(0).max(1).optional().describe('Of the groove. Default 1'),
      shift_ms: z.number().min(-100).max(100).optional().describe('Microtiming: earlier below 0, later above'), velocity: z.number().min(0.03).max(1).optional(), length: z.number().positive().max(256).optional().describe('In beats'), random_velocity: z.number().min(0).max(1).optional().describe('Spread velocities by up to this much, once'),
      chance: chance.optional(), bend: bend.optional(), locks: locks.optional(),
      every_time: z.object({ velocity: z.number().min(0).max(1).optional(), timing_ms: z.number().min(0).max(60).optional() }).optional().describe('Slight differences each time the clip comes round, for the whole clip'),
    },
    description: 'Give written notes feel and expression: groove, microtiming, velocity, chance, pitch bend and per-step parameter locks, on all notes of a clip or just some.',
  },
  bounce_track: {
    title: 'Bounce a track', annotations: EDIT,
    input: { track, start_bar: bar.optional(), bars: bars.optional().describe('Left out: the whole song'), effects: z.boolean().optional().describe('Default true. False prints the bare sound'), original: z.enum(['mute', 'keep']).optional(), name: z.string().max(60).optional(), tail },
    description: 'Render a track to audio on a new track beside it. The original is muted unless original is keep.',
  },
  freeze_track: { title: 'Freeze a track', annotations: EDIT, input: { track, frozen: z.boolean().optional().describe('false brings the live track back') }, description: 'Play a heavy track from a recording of itself to save the computer work. Nothing is lost.' },
  resample_range: {
    title: 'Resample bars', annotations: EDIT,
    input: { start_bar: bar, bars, tracks: z.array(z.string()).max(30).optional().describe('Default: the whole mix'), effects: z.boolean().optional(), mastered: z.boolean().optional().describe('Through the mastering chain'), tail, name: z.string().max(80).optional() },
    description: 'Record what the project plays in some bars into a new sample, to reverse, stretch, slice or play as an instrument. Up to 90 seconds.',
  },
  create_sample_from_selection: {
    title: 'Sample a selection', annotations: EDIT,
    input: { clip: clip.optional().describe('This clip. Left out: what the user has selected in the arrangement'), effects: z.boolean().optional(), tail, trim: z.boolean().optional().describe('Cut silence at both ends. Default true'), name: z.string().max(80).optional() },
    description: 'Make a sample from a clip, MIDI or audio, or from what the user has selected.',
  },
  reverse_audio: { title: 'Reverse', annotations: EDIT, input: source, description: `Play it backwards. ${SOURCE}` },
  stretch_audio: {
    title: 'Stretch', annotations: EDIT,
    input: { ...source, factor: z.number().min(0.1).max(10).optional().describe('2 is twice as long'), to_bpm: z.number().min(20).max(400).optional(), from_bpm: z.number().min(20).max(400).optional().describe('Its tempo now, if not known'), to_bars: bars.optional().describe('Make it last this long'), semitones: z.number().min(-24).max(24).optional().describe('Shift the pitch as well') },
    description: `Change the length and keep the pitch. ${SOURCE}`,
  },
  pitch_shift_audio: { title: 'Shift pitch', annotations: EDIT, input: { ...source, semitones: z.number().min(-24).max(24), formants: z.number().min(-24).max(24).optional().describe('Where the character of a voice ends up, in semitones from the original: 0 keeps it natural while the pitch moves, -4 makes it bigger. With semitones 0 only the character changes. Left out, it moves with the pitch'), tape: z.boolean().optional().describe('Like a tape: lower is also slower') }, description: `Change the pitch and keep the length. ${SOURCE}` },
  slice_audio: {
    title: 'Slice', annotations: EDIT,
    input: { ...source, slices: z.number().int().min(2).max(64).optional().describe('At most this many. Default 16'), by: z.enum(['hits', 'grid']).optional().describe('hits: at the attacks (default). grid: equal parts'), to: z.enum(['instrument', 'pads', 'samples']).optional().describe('instrument (default): a new sampler track, one slice per key from C1. pads: a new drum rack. samples: one sample each'), start_bar: bar.optional().describe('Also write a clip here that plays the slices as they were'), name: z.string().max(60).optional() },
    description: 'Chop audio into pieces to play from keys or pads. Give a sample or an audio clip.',
  },
  import_file: {
    title: 'Import a file', annotations: { ...EDIT, openWorldHint: true },
    input: { path: z.string().describe('Absolute path on this computer: .mid, .wav, .mp3, .flac, .ogg, .m4a, .aiff, or a .zip of them'), track: track.optional(), start_bar: bar.optional() },
    description: 'Bring an audio or MIDI file from this computer into the project. A MIDI file imported into an empty project sets its tempo.',
  },
  export_song: { title: 'Export', annotations: EDIT, input: { format: z.enum(['wav', 'mp3', 'stems', 'midi']) }, description: "Render the arrangement. The file lands in the browser's downloads." },
}
