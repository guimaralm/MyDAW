# MyDAW

A digital audio workstation that runs in the browser. Write with MIDI, jam with loops, record, arrange, mix, master and export. It can also split a finished song into stems, which is how it started: mastering Suno songs.

**Use it now: https://mydaw-eta.vercel.app**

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
- **MIDI.** Piano roll with scale highlighting, step grid with accents, quantize, swing, chance, pitch bend, grooves and Euclidean rhythms, MIDI keyboards (Web MIDI) and a typing keyboard.
- **Instruments.** 128 recorded ones covering General MIDI (pianos, organs, guitars, basses, strings, winds, world instruments, voices), Wave (morphing wavetables, FM, sync, eight filters and a modulation matrix), Kick (a techno kick designer), Analog (synth), Drum Rack (four synthesized kits, eight recorded ones, or your own samples) and Simpler (sampler with layers, slices, time stretch and grains).
- **Sample library.** About 190 kicks, rumbles, metal hits, drum breaks, impacts, risers, textures, drones and more, in the browser panel. MyDAW makes them itself, so there is nothing to clear.
- **Make it sound good.** One button for a raw MIDI file: picks a sound for each track, cleans up the notes, mixes and masters. Compare before and after, and undo.
- **Effects.** EQ with a live spectrum, compressor with sidechain, filter, saturator, echo, reverb, chorus, phaser, auto pan, bit crusher, multiband distortion and compression, tape, convolution reverb, granular, frequency shifter, resonators, transient shaper, beat repeat, parallel racks (up to four chains side by side), utility and a true-peak limiter, on tracks, returns and the master. Parameters can be automated, in straight lines or curves (Alt-drag a line).
- **Audio.** Recording, tempo detection, warping to the project tempo, transpose, fades, cropping, bouncing and freezing tracks.
- **Example songs.** Six finished tracks to take apart (bakalao, cumbia, deep house, dark electronics, lo-fi, drum & bass) and four techno starting points.
- **Mastering.** EQ, compressor, limiter and LUFS metering.

### Online sounds

The **Online** tab of the browser panel searches [Freesound](https://freesound.org) for public-domain (CC0) sounds: listen, then drag them onto a track or a drum pad. For everyday use, get a free [Freesound API key](https://freesound.org/apiv2/apply) and set it as `FREESOUND_API_KEY` in the environment of your deployment; it never reaches the browser. Without a key, searches go to [Openverse](https://openverse.org), which allows about ten a day per person.

## Importing and exporting

Use **Import…** or drop files on the window, a track or a Session slot.

| | Formats |
| --- | --- |
| Import | audio the browser can decode (WAV, MP3, …), `.mid`, `.zip` of MIDI files |
| Export | WAV, MP3, stems, MIDI |

A `.zip` exported from the Pajarracum game brings its song into the arrangement and its loops into the Session.

Projects are saved in this browser (IndexedDB), not on a server. Clearing the site's data deletes them.

New to it? **Learn step by step** on the first screen (or **Learn** at the top) has 15 tutorials on the real controls: beats, chords, sound design, automation, arrangement, playing live, recording, audio editing, balance, EQ, compression, sidechain, reverb and mastering a finished song.

## Let an AI assistant play it

Claude, ChatGPT or any other [MCP](https://modelcontextprotocol.io) client can write parts, choose sounds, mix, arrange, measure the result and export, in the project you have open, while you watch. Its edits to the music undo with ⌘Z.

It can also listen: it gets the sound of a track or the mix back, with a spectrogram and measurements. And it can resample: record some bars, reverse, stretch, slice or repitch them, and play the result as a new instrument.

Open MyDAW, click **Assistant** and pick a way in:

**From anywhere.** Turn it on, copy the private link and add it to your assistant as a custom connector (remote MCP server, no sign-in). In Claude Code:

```sh
claude mcp add --transport http mydaw "<your link>"
```

Keep the MyDAW tab open while it works. Anyone with the link can control the open project, so treat it like a password; **New link** cancels the old one at once, and a link unused for 30 days expires.

**From this computer only.** Nothing goes through the internet, and the assistant can also import files from your disk. Run `npm install` here, then add the server to your client. In Claude Code:

```sh
claude mcp add mydaw -- node /path/to/MyDAW/mcp/server.js
```

Apps set up with a JSON file, such as Claude Desktop or Cursor:

```json
{ "mcpServers": { "mydaw": { "command": "node", "args": ["/path/to/MyDAW/mcp/server.js"] } } }
```

On the published site, Chrome asks whether it may reach your local network or apps on this device: allow it, since that is where the server runs. The server listens only on this computer (port 7420) and accepts only MyDAW's own pages; if you host MyDAW elsewhere, list its address in `MYDAW_ORIGINS`.

Then ask for something: "write a 122 BPM deep house loop in F minor", "the bass is buried, fix the mix", "build a breakdown at bar 33".

## Development

```sh
cd frontend
npm test        # unit tests
npm run lint
npm run build
```

Playback and export share one audio graph and one sequencer (`src/audio-engine`), so an export sounds like what you heard. Times on the timeline are in seconds; MIDI notes are in beats relative to their clip.

### Recorded instruments

`public/instruments/*.bin` are built by `scripts/instruments/build.py` from freely licensed recordings: Salamander Grand Piano by Alexander Holm (CC BY 3.0), VSCO 2 Community Edition (CC0) and MuseScore's MS Basic (MIT). Full credits: [`LICENSES.txt`](frontend/public/instruments/LICENSES.txt).

### Publishing

Vercel builds `frontend/` on every push. Pushes to the project's production branch (Vercel → Settings → Environments → Production) go live; other branches get a preview.

Remote control (`frontend/api/`) needs a Redis database: set `REDIS_URL` or `KV_URL`. Upstash's free plan is enough for personal use. Without one, everything else still works.
