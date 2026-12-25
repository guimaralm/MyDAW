"""Builds public/instruments/*.bin, the recorded instruments. Needs ffmpeg and numpy.

    python3 build.py <folder with the unpacked npm packages> <output folder>

Expected inside the folder, each from `npm pack`: @jean-is/sounds as `musescore`,
@audio-samples/piano-velocity5 and -velocity12 as `piano5` and `piano12`, and
@minicut/music-samples-2 as `vsco`. Credits and licences: public/instruments/LICENSES.txt.

A .bin is a uint32 (little endian) with the length of a JSON header, the header, then the Ogg files
end to end. Header: {samples: [[offset, bytes]], regions: [{s, k: [lo, hi], v: [lo, hi], root, g, ...}]}.
"""
import json, re, struct, subprocess, sys
from pathlib import Path
import numpy as np
from soundfont import load

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
SR = 44100

# file name: (sound font, General MIDI program)
FONT = {
    'electric-piano': ('tine-electric-piano', 4), 'organ': ('rock-organ', 18), 'accordion': ('fm-electric-piano', 21),
    'nylon-guitar': ('fm-electric-piano', 24), 'steel-guitar': ('steel-string-guitar', 25), 'clean-guitar': ('fm-electric-piano', 27),
    'distorted-guitar': ('distortion-guitar', 30), 'upright-bass': ('acoustic-bass', 32), 'electric-bass': ('fingered-bass', 33),
    'slap-bass': ('slap-bass', 36), 'violin': ('violin', 40), 'cello': ('cello', 42), 'harp': ('harp', 46),
    'choir': ('fm-electric-piano', 52), 'trumpet': ('trumpet', 56), 'brass-section': ('brass-section', 61),
    'tenor-sax': ('tenor-sax', 66), 'clarinet': ('clarinet', 71), 'flute': ('flute', 73), 'glockenspiel': ('glockenspiel', 9),
    'vibraphone': ('vibraphone', 11), 'marimba': ('marimba', 12),
}
# Semitones that single recordings are sharp by, measured from the result: (instrument, sample).
SHARP = {('harp', 7): .48, ('harp', 11): .6, ('harp', 12): -.35, ('harp', 13): .54, ('clarinet', 6): .18, ('clarinet', 11): .32}
SEMI = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def run(args, data=None):
    return subprocess.run(['ffmpeg', '-v', 'error', *args], input=data, stdout=subprocess.PIPE, check=True).stdout

def decode(path=None, data=None, channels=1):
    raw = run(['-i', str(path) if path else 'pipe:0', '-f', 'f32le', '-ac', str(channels), '-ar', str(SR), 'pipe:1'], data)
    return np.frombuffer(raw, np.float32).reshape(-1, channels).copy()

def encode(x, quality='4'):
    return run(['-f', 'f32le', '-ac', str(x.shape[1]), '-ar', str(SR), '-i', 'pipe:0', '-c:a', 'libvorbis', '-q:a', quality, '-map_metadata', '-1', '-f', 'ogg', 'pipe:1'],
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
font = lambda stem: load(str(next((SRC / 'musescore').glob(f'{stem}.*.sf3'))))

def melodic(name, stem, program):
    presets, heads, data = font(stem)
    preset = next(p for p in presets if p['prog'] == program and p['bank'] == 0)
    used, regions = [], []
    for r in preset['regs']:
        h = heads[r['sample']]
        if r['sample'] not in used:
            used.append(r['sample'])
        root = r.get('root', h['root'])
        out = {'s': used.index(r['sample']), 'k': r['key'], 'v': r['vel'], 'g': round(gain(r), 3),
               'root': round((root if root >= 0 else h['root']) - r.get('coarse', 0) - (r.get('fine', 0) + h['corr']) / 100 + SHARP.get((name, used.index(r['sample'])), 0), 3)}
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
    write(name, [data(heads[u]) for u in used], regions)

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

def drums():
    presets, heads, data = font('agogo')
    kit = next(p for p in presets if p['bank'] == 128)
    loudest = {}
    for r in kit['regs']:
        for key in range(r['key'][0], r['key'][1] + 1):
            if r['vel'][1] == 127:
                loudest[key] = r
    # MyDAW's own pads where they differ from General MIDI: percussion, shaker, cowbell.
    source = {k: k for k in loudest if 35 <= k <= 81} | {43: 64, 47: 82, 50: 56, 41: 43}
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
    write('acoustic-kit', samples, regions)

OUT.mkdir(parents=True, exist_ok=True)
piano()
strings()
drums()
for name, (stem, program) in FONT.items():
    melodic(name, stem, program)
