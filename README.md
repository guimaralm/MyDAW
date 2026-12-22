# MyDAW

A digital audio workstation that runs in the browser. Write with MIDI, jam with loops, record, arrange, mix, master and export. It can also split a finished song into stems, which is how it started: mastering Suno songs.

## Run it

```sh
npm install
npm run dev --workspace=frontend   # http://localhost:5173
```

That is all you need for everything except stem separation.

### Stem separation (optional)

A small FastAPI service runs [Demucs](https://github.com/adefossez/demucs) on your machine:

```sh
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cd ..
npm run dev                        # frontend and backend together
```

The frontend looks for it at `http://localhost:8000`. Set `VITE_API_BASE` at build time to use another address.

## What it does

- **Arrangement and Session.** A timeline, plus a grid of clips and scenes that launch in time. Press record while you jam and the performance lands in the arrangement.
- **MIDI.** Piano roll with scale highlighting, step grid with accents, quantize, swing, MIDI keyboards (Web MIDI) and a typing keyboard.
- **Instruments.** Analog (synth), Drum Rack (four synthesized kits, or your own samples) and Simpler (sampler).
- **Effects.** EQ, compressor with sidechain, filter, saturator, echo, reverb, chorus, phaser, auto pan, bit crusher, utility and limiter, on tracks, returns and the master. Parameters can be automated.
- **Audio.** Recording, tempo detection, warping to the project tempo, transpose, fades, cropping.
- **Example songs.** Six finished tracks to take apart (bakalao, cumbia, deep house, dark electronics, lo-fi, drum & bass) and four techno starting points.
- **Mastering.** EQ, compressor, limiter and LUFS metering.

## Importing and exporting

Use **Import…** or drop files on the window, a track or a Session slot.

| | Formats |
| --- | --- |
| Import | audio the browser can decode (WAV, MP3, …), `.mid`, `.zip` of MIDI files |
| Export | WAV, MP3, stems, MIDI |

A `.zip` exported from the Pajarracum game brings its song into the arrangement and its loops into the Session.

Projects are saved in this browser (IndexedDB), not on a server. Clearing the site's data deletes them.

## Development

```sh
cd frontend
npm test        # unit tests
npm run lint
npm run build
```

Playback and export share one audio graph and one sequencer (`src/audio-engine`), so an export sounds like what you heard. Times on the timeline are in seconds; MIDI notes are in beats relative to their clip.
