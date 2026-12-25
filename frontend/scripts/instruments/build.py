"""Builds public/instruments/*.bin, the recorded instruments. Needs ffmpeg, numpy and soundfile.

    python3 build.py <folder with the unpacked npm packages> <output folder> [names to build, default all]

Expected inside the folder, each from `npm pack`: @jean-is/sounds as `musescore`,
@audio-samples/piano-velocity5 and -velocity12 as `piano5` and `piano12`, and
@minicut/music-samples-2 as `vsco`, and
@librescore/sf3 as `librescore`. Credits and licences: public/instruments/LICENSES.txt.

A .bin is a uint32 (little endian) with the length of a JSON header, the header, then the Ogg files
end to end. Header: {samples: [[offset, bytes]], regions: [{s, k: [lo, hi], v: [lo, hi], root, g, ...}]}.
"""
import io, json, re, struct, subprocess, sys
from pathlib import Path
import numpy as np
import soundfile
from soundfont import load

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
SR = 44100

# file name: (bank, program), General MIDI and its variations
FONT = {
    'electric-piano': (0, 4), 'organ': (0, 18), 'accordion': (0, 21), 'nylon-guitar': (0, 24), 'steel-guitar': (0, 25), 'clean-guitar': (0, 27),
    'distorted-guitar': (0, 30), 'upright-bass': (0, 32), 'electric-bass': (0, 33), 'slap-bass': (0, 36), 'violin': (0, 40), 'cello': (0, 42),
    'harp': (0, 46), 'choir': (0, 52), 'trumpet': (0, 56), 'brass-section': (0, 61), 'tenor-sax': (0, 66), 'clarinet': (0, 71), 'flute': (0, 73),
    'glockenspiel': (0, 9), 'vibraphone': (0, 11), 'marimba': (0, 12), 'electric-grand': (0, 2), 'dx-piano': (0, 5), 'harpsichord': (0, 6),
    'clavinet': (0, 7), 'celesta': (0, 8), 'drawbar-organ': (0, 16), 'percussive-organ': (0, 17), 'church-organ': (0, 19), 'reed-organ': (0, 20),
    'bandoneon': (0, 23), 'harmonica': (0, 22), 'twelve-string-guitar': (8, 25), 'jazz-guitar': (0, 26), 'muted-guitar': (0, 28),
    'funk-guitar': (8, 28), 'overdrive-guitar': (0, 29), 'guitar-harmonics': (0, 31), 'hawaiian-guitar': (8, 26), 'ukulele': (8, 24),
    'mandolin': (16, 25), 'banjo': (0, 105), 'picked-bass': (0, 34), 'fretless-bass': (0, 35), 'pop-bass': (0, 37), 'synth-bass-1': (0, 38),
    'synth-bass-2': (0, 39), 'viola': (0, 41), 'double-bass': (0, 43), 'tremolo-strings': (0, 44), 'pizzicato-strings': (0, 45),
    'synth-strings': (0, 50), 'voice-oohs': (0, 53), 'synth-voice': (0, 54), 'solo-vox': (0, 85), 'space-voice': (0, 91), 'trombone': (0, 57),
    'tuba': (0, 58), 'muted-trumpet': (0, 59), 'french-horns': (0, 60), 'synth-brass': (0, 62), 'soprano-sax': (0, 64), 'alto-sax': (0, 65),
    'baritone-sax': (0, 67), 'oboe': (0, 68), 'english-horn': (0, 69), 'bassoon': (0, 70), 'piccolo': (0, 72), 'recorder': (0, 74),
    'pan-flute': (0, 75), 'blown-bottle': (0, 76), 'whistle': (0, 78), 'ocarina': (0, 79), 'music-box': (0, 10), 'xylophone': (0, 13),
    'tubular-bells': (0, 14), 'church-bell': (8, 14), 'steel-drums': (0, 114), 'kalimba': (0, 108), 'sitar': (0, 104), 'shamisen': (0, 106),
    'koto': (0, 107), 'dulcimer': (0, 15), 'shakuhachi': (0, 77), 'bagpipe': (0, 109), 'shenai': (0, 111), 'timpani': (0, 47), 'taiko': (0, 116),
    'concert-bass-drum': (8, 116), 'melodic-tom': (0, 117), 'agogo': (0, 113), 'woodblock': (0, 115), 'castanets': (8, 115),
    'temple-blocks': (1, 115), 'square-lead': (0, 80), 'saw-lead': (0, 81), 'calliope-lead': (0, 82), 'chiffer-lead': (0, 83), 'charang': (0, 84),
    'fifths-lead': (0, 86), 'bass-and-lead': (0, 87), 'fantasia': (0, 88), 'bowed-glass': (0, 92), 'metal-pad': (0, 93),
    'halo-pad': (0, 94), 'sweep-pad': (0, 95), 'ice-rain': (0, 96), 'soundtrack': (0, 97), 'crystal': (0, 98), 'atmosphere': (0, 99),
    'brightness': (0, 100), 'goblin': (0, 101), 'echo-drops': (0, 102), 'star-theme': (0, 103), 'orchestra-hit': (0, 55), 'tinker-bell': (0, 112),
    'reverse-cymbal': (0, 119), 'fret-noise': (0, 120), 'breath-noise': (0, 121), 'sea-shore': (0, 122), 'bird-tweet': (0, 123),
    'telephone': (0, 124), 'helicopter': (0, 125), 'applause': (0, 126), 'gun-shot': (0, 127),
}
# Drum kits, by program in bank 128.
KITS = {'acoustic-kit': 0, 'room-kit': 8, 'power-kit': 16, 'jazz-kit': 32, 'brush-kit': 40, 'electronic-kit': 24, 'sampled-808-kit': 25, 'orchestra-kit': 48}
SEMI = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def run(args, data=None):
    return subprocess.run(['ffmpeg', '-v', 'error', *args], input=data, stdout=subprocess.PIPE, check=True).stdout

def decode(path=None, data=None, channels=1, rate=SR):
    raw = run(['-i', str(path) if path else 'pipe:0', '-f', 'f32le', '-ac', str(channels), '-ar', str(rate), 'pipe:1'], data)
    return np.frombuffer(raw, np.float32).reshape(-1, channels).copy()

def encode(x, quality='4', rate=SR):
    return run(['-f', 'f32le', '-ac', str(x.shape[1]), '-ar', str(rate), '-i', 'pipe:0', '-c:a', 'libvorbis', '-q:a', quality, '-map_metadata', '-1', '-f', 'ogg', 'pipe:1'],
               x.astype(np.float32).tobytes())

def write(name, samples, regions):
    index, at = [], 0
    for s in samples:
        index.append([at, len(s)])
        at += len(s)
    header = json.dumps({'samples': index, 'regions': regions}, separators=(',', ':'), default=float).encode()
    (OUT / f'{name}.bin').write_bytes(struct.pack('<I', len(header)) + header + b''.join(samples))
    print(f'{name:18} {at // 1024:5} kB  {len(samples):3} samples {len(regions):3} regions')

secs = lambda tc: 2 ** (max(tc, -12000) / 1200)
hertz = lambda cents: 8.176 * 2 ** (cents / 1200)
# Players built on this bank read attenuation at 0.4 of its nominal value, and it was tuned that way.
gain = lambda r: 10 ** (-0.4 * r.get('atten', 0) / 200)

def fonts():
    """(bank, program) -> preset, sample headers, sample reader. The split fonts are smaller, the full one has the variations."""
    found = {}
    for path in [SRC / 'librescore/MuseScore_General_Lite.sf3.wasm', *sorted((SRC / 'musescore').glob('*.sf3'))]:
        presets, heads, data = load(str(path))
        for p in presets:
            # These two weigh several times as much in the split set.
            if (p['bank'], p['prog']) not in ((0, 44), (0, 45)) or (0, p['prog']) not in found:
                found[p['bank'], p['prog']] = p, heads, data
    return found

def playable(ogg, rate, loop):
    """Browsers drop the last samples of some short files, which cuts the loop short and the held note
    out of tune, and refuse files of a few milliseconds. Such recordings get their loop repeated, or silence."""
    x = soundfile.read(io.BytesIO(ogg), dtype='float32', always_2d=True)[0]
    survives = len(decode(data=ogg, rate=rate))
    if len(x) > rate * 0.25 and (not loop or survives >= round(loop[1] * rate)):
        return ogg, loop
    if not loop:
        return encode(np.concatenate([x, np.zeros((rate // 4, x.shape[1]), np.float32)]), '6', rate), None
    a, b = round(loop[0] * rate), round(loop[1] * rate)
    times = max(1, int(np.ceil((rate * 0.5 - a) / (b - a))))
    end = a + (b - a) * times
    x = np.concatenate([x[:a], np.tile(x[a:b], (times + 1 + 4096 // (b - a), 1))])
    return encode(x, '7', rate), [round(a / rate, 6), round(end / rate, 6)]

def melodic(name, preset, heads, data):
    used, regions = [], []
    for r in preset['regs']:
        h = heads[r['sample']]
        if r['sample'] not in used:
            used.append(r['sample'])
        root = r.get('root', h['root'])
        out = {'s': used.index(r['sample']), 'k': r['key'], 'v': r['vel'], 'g': round(gain(r), 3),
               'root': round((root if root >= 0 else h['root']) - r.get('coarse', 0) - (r.get('fine', 0) + h['corr']) / 100, 3)}
        if r.get('mode', 0) in (1, 3):
            out['loop'] = [round((h['ls'] + r.get('lsOff', 0)) / h['rate'], 6), round((h['le'] + r.get('leOff', 0)) / h['rate'], 6)]
        if r.get('pan'):
            out['pan'] = round(r['pan'] / 500, 2)
        cutoff = r.get('fc', 13500) + max(0, r.get('modEnvF', 0)) * (1 - min(1000, r.get('mSus', 0)) / 1000)
        if hertz(cutoff) < 14000:
            out['fc'] = round(hertz(cutoff))
        out['env'] = [round(secs(r.get('att', -12000)), 4), round(secs(r.get('hold', -12000)), 4), round(secs(r.get('dec', -12000)), 3),
                      min(1000, max(0, r.get('sus', 0))) / 10, round(min(8, max(0.05, secs(r.get('rel', -12000)))), 3)]
        regions.append(out)
    samples = []
    for i, u in enumerate(used):
        mine = [r for r in regions if r['s'] == i]
        ogg, loop = playable(data(heads[u]), heads[u]['rate'], mine[0].get('loop'))
        samples.append(ogg)
        for r in mine:
            if r.get('loop') and loop:
                r['loop'] = loop
    write(name, samples, regions)

def trimmed(x, threshold):
    level = np.abs(x).max(axis=1)
    start = max(0, int(np.argmax(level > threshold * level.max())) - int(0.002 * SR))
    x = x[start:]
    n = int(0.002 * SR)
    x[:n] *= np.linspace(0, 1, n)[:, None]
    return x

def spread(roots, low, high):
    """Give every key to its nearest recording."""
    edges = [low] + [(a + b) // 2 + 1 for a, b in zip(roots, roots[1:])] + [high + 1]
    return [[a, b - 1] for a, b in zip(edges, edges[1:])]

def piano():
    samples, regions = [], []
    layers = [('piano5', 'v5', [0, 70]), ('piano12', 'v12', [71, 127])]
    for folder, suffix, velocity in layers:
        notes = {}
        for f in (SRC / folder / 'audio').glob('*.ogg'):
            m = re.match(rf'([A-G])(#?)(\d){suffix}\.ogg', f.name)
            notes[SEMI[m[1]] + bool(m[2]) + 12 * (int(m[3]) + 1)] = f
        roots = sorted(notes)[::2]
        for root, keys in zip(roots, spread(roots, 0, 127)):
            x = trimmed(decode(notes[root], channels=2), 0.02)
            x = x[:int(SR * np.interp(root, [21, 60, 96, 108], [9, 7, 3, 2]))]
            n = int(len(x) * 0.35)
            x[-n:] *= (np.cos(np.linspace(0, np.pi, n)) * 0.5 + 0.5)[:, None]
            # Bring the soft layer up part of the way; note velocity does the rest.
            level = np.abs(x).max()
            regions.append({'s': len(samples), 'k': keys, 'v': velocity, 'root': root, 'g': round((0.5 / level) ** 0.8, 3), 'env': [0.001, 0, 0, 0, 0.35]})
            samples.append(encode(x, '3'))
    write('grand-piano', samples, regions)

def pitch_near(x, guess):
    """The recordings' octave names vary by library, so listen: the octave whose harmonics hold most energy."""
    n = 1 << 17
    spec = np.abs(np.fft.rfft(x[SR:SR + n, 0] * np.hanning(len(x[SR:SR + n])), n))
    def score(m):
        f = 440 * 2 ** ((m - 69) / 12)
        bins = [f * h * n / SR for h in range(1, 7)]
        near = [spec[int(b * 0.985):int(b * 1.015) + 2].max() for b in bins]
        between = [spec[int((b - f * n / SR / 2) * 0.985):int((b - f * n / SR / 2) * 1.015) + 2].max() for b in bins]
        return sum(np.log(near)) - sum(np.log(between)) + 2 * np.log(near[0])
    return max((guess - 12, guess, guess + 12), key=score)

def strings():
    base = SRC / 'vsco/VSCO-2-CE/Strings'
    notes = {}
    for folder, pattern, take in [('Cello Section/susvib', r'susvib_([A-G])(#?)(\d)_v3_1\.wav', lambda m: m < 56), ('Violin Section/susVib', r'VlnEns_susVib_([A-G])(#?)(\d)_v2\.wav', lambda m: m >= 55)]:
        for f in sorted((base / folder).glob('*.wav')):
            m = re.match(pattern, f.name)
            if not m:
                continue
            x = trimmed(decode(f, channels=2), 0.08)
            midi = pitch_near(x, SEMI[m[1]] + bool(m[2]) + 12 * (int(m[3]) + 1))
            print('  ', f.name, '->', midi)
            if take(midi):
                notes[midi] = x
    samples, regions = [], []
    roots = sorted(notes)
    for root, keys in zip(roots, spread(roots, 0, 127)):
        x = notes[root]
        # A long loop whose end is cross-faded into what comes before its start, so it can't be heard.
        a, b, fade = int(1.8 * SR), int(5.8 * SR), int(0.8 * SR)
        x = x[:b].copy()
        t = np.linspace(0, np.pi / 2, fade)[:, None]
        x[b - fade:b] = x[b - fade:b] * np.cos(t) + x[a - fade:a] * np.sin(t)
        x = np.concatenate([x, x[a:a + SR // 20]])
        rms = np.sqrt((x[a:b] ** 2).mean())
        regions.append({'s': len(samples), 'k': keys, 'v': [0, 127], 'root': root, 'g': round(0.09 / rms, 3),
                        'loop': [round(a / SR, 6), round(b / SR, 6)], 'env': [0.02, 0, 0, 0, 1.6]})
        samples.append(encode(x, '3'))
    write('string-section', samples, regions)

def drums(name, kit, heads, data):
    loudest = {}
    for r in kit['regs']:
        for key in range(r['key'][0], r['key'][1] + 1):
            if r['vel'][1] == 127:
                loudest[key] = r
    # MyDAW's own pads where they differ from General MIDI: percussion, shaker, cowbell.
    source = {k: k for k in loudest if 35 <= k <= 81} | {pad: k for pad, k in {43: 64, 47: 82, 50: 56, 41: 43}.items() if k in loudest}
    level = {35: .92, 36: .92, 38: .95, 40: .92, 37: .75, 39: .8, 41: .8, 45: .8, 48: .8, 42: .34, 44: .26, 46: .36, 47: .3, 49: .42, 57: .42, 52: .42, 55: .42, 51: .34, 53: .36, 59: .34}
    used, samples, regions = [], [], []
    for key in sorted(source):
        r = loudest[source[key]]
        if r['sample'] not in used:
            used.append(r['sample'])
            samples.append(data(heads[r['sample']]))
        s = used.index(r['sample'])
        peak = float(np.abs(decode(data=samples[s])).max())
        regions.append({'s': s, 'k': [key, key], 'v': [0, 127], 'root': key, 'g': round(level.get(key, .5) / peak, 3), 'env': [0, 0, 0, 0, 1]})
    write(name, samples, regions)

OUT.mkdir(parents=True, exist_ok=True)
wanted = lambda name: name in sys.argv[3:] or len(sys.argv) == 3
if wanted('grand-piano'):
    piano()
if wanted('string-section'):
    strings()
bank = fonts()
for name, program in KITS.items():
    if wanted(name):
        drums(name, *bank[128, program])
for name, at in FONT.items():
    if wanted(name):
        melodic(name, *bank[at])
