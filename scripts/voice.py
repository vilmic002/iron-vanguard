"""Record the English voice lines.

    python scripts/voice.py <folder with kokoro-v1.0.onnx and voices-v1.0.bin>

Needs kokoro-onnx, pyworld, scipy, soundfile and ffmpeg. Writes packs of mp3s and their indexes to src/audio:
radio (commander and wingman) and computer1 to computer4 (four styles of the cockpit computer).
Run it again after changing a line of the game.
"""
import json, pathlib, re, subprocess, sys, tempfile
import numpy as np, pyworld as pw, soundfile as sf
from kokoro_onnx import Kokoro
from scipy.signal import resample_poly

R = 24000
root = pathlib.Path(__file__).parent.parent / 'src'
quoted = r"'((?:[^'\\\n]|\\.)+)'"
missions, battle, sound = ((root / f).read_text() for f in ('sim/missions.ts', 'sim/battle.ts', 'audio/Sound.ts'))
# The long missions have files of their own.
missions += ''.join((root / f'sim/{f}.ts').read_text() for f in ('highwater', 'dustline', 'crucible', 'undertow', 'divided', 'deadair', 'longhaul', 'candles', 'lastlight', 'proving', 'threshing'))
sound += (root / 'main.ts').read_text()

orders = set(re.findall(r"(?:confirm\(b, |settle\(b, units, '\w+', |(?:move|push|attack): )" + quoted, (root / 'sim/lance.ts').read_text()))
orders |= set(re.findall(r'radio\(' + quoted + r", 'wing'\)", battle))
command = set(re.findall(r'(?:radio\(|say: |gives: )' + quoted, missions + battle)) - orders
# Lines chosen by a condition, also over several lines; the same rule stands in tests/text.test.ts.
for l in (missions + battle).splitlines():
    if re.search(r"radio\(|once\(|say: |^\s+[?:] '", l):
        command |= {s for s in re.findall(quoted, re.sub(r"(?:how|text): '(?:[^'\\]|\\.)*'", '', l)) if '{' not in s and re.match(r'[A-Z].* .*[.!?]$', s)} - orders
command.add('The first opponent is entering the arena.')
computer = {c for l in sound.splitlines() if 'say(' in l or 'warn(' in l for c in re.findall(quoted, l) if re.match('[A-Z][a-z]+ [^:]*$', c)}

RADIO = 'highpass=f=330,lowpass=f=3600,acompressor=threshold=0.08:ratio=6:makeup=3,volume=1.6,asoftclip=type=tanh'
SPEAKER = 'highpass=f=380,lowpass=f=4300,equalizer=f=1900:t=q:w=1.4:g=6,acompressor=threshold=0.06:ratio=8:makeup=4,volume=1.7,asoftclip=type=atan'
# voice, flatness of the melody, pitch, formants, speed, gap, sample rate, bits, ring modulation, filter
COMPUTERS = [
    ('af_kore', .85, .96, 1, 1.0, .16, 8000, 7, 0, 'highpass=f=250,lowpass=f=5200,equalizer=f=2200:t=q:w=1.2:g=4,acompressor=threshold=0.1:ratio=5:makeup=3'),
    ('af_sarah', 1, .86, .97, .93, .2, 12000, 8, 0, SPEAKER + ',aecho=0.9:0.5:7|13:0.3|0.2'),
    ('af_kore', 1, .78, .93, .92, .2, 0, 0, .4, SPEAKER + ',aecho=0.9:0.6:5|11|19:0.4|0.3|0.2'),
    ('af_nova', .6, .92, 1, 1.05, .12, 0, 0, 0, 'highpass=f=500,lowpass=f=3300,equalizer=f=1500:t=q:w=2:g=8,acompressor=threshold=0.04:ratio=12:makeup=5,volume=3,asoftclip=type=hard,lowpass=f=4500,aecho=0.9:0.4:23:0.2'),
]
model = pathlib.Path(sys.argv[1])
kokoro = Kokoro(str(model / 'kokoro-v1.0.onnx'), str(model / 'voices-v1.0.bin'))


def trim(a, level=.012):
    i = np.where(np.abs(a) > level)[0]
    return a[max(0, i[0] - 200):i[-1] + 500] if len(i) else a


def speak(text, voice, speed):
    text = text.replace('D-pad', 'dee pad').replace('L3', 'L three')
    return trim(kokoro.create(text, voice=voice, speed=speed, lang='en-us')[0])


def flatten(a, flat, shift, formant):
    a = a.astype('f8')
    f0, x = pw.harvest(a, R, f0_floor=80, f0_ceil=500)
    sp, ap = pw.cheaptrick(a, f0, x, R), pw.d4c(a, f0, x, R)
    v = f0 > 0
    if not v.any():
        return a.astype('f4')
    m = np.log(f0[v]).mean()
    g = f0.copy()
    g[v] = np.exp(m + (np.log(f0[v]) - m) * (1 - flat)) * shift
    if formant != 1:
        n = sp.shape[1]
        sp = np.ascontiguousarray(np.array([np.interp(np.arange(n) / formant, np.arange(n), r) for r in sp]))
    return pw.synthesize(g, sp, ap, R).astype('f4')


def machine(text, style):
    voice, flat, shift, formant, speed, gap, rate, bits, ring, _ = style
    parts = []
    for s in re.findall(r'[^.]+', text):
        a = trim(flatten(speak(s.strip() + '.', voice, speed), flat, shift, formant))
        parts += [a / np.abs(a).max() * .8, np.zeros(int(R * gap), 'f4')]
    a = np.concatenate(parts[:-1])
    if ring:
        a = a * (1 - ring) + a * ring * np.sin(2 * np.pi * 55 * np.arange(len(a)) / R)
    if rate:
        # Old sampler: a low rate without smoothing and few bits
        d, q = R // rate, 2 ** (bits - 1)
        a = np.repeat(np.round(resample_poly(a, 1, d) * q) / q, d)
    return a


def encode(a, filters):
    with tempfile.TemporaryDirectory() as d:
        sf.write(f'{d}/a.wav', np.clip(np.concatenate([a, np.zeros(R // 20)]), -1, 1), R)
        subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{d}/a.wav', '-af', filters, '-ac', '1', '-ar', '24000', f'{d}/b.wav'], check=True)
        b, _ = sf.read(f'{d}/b.wav')
        loud = np.sqrt(np.mean(b[np.abs(b) > .01] ** 2))
        b = np.tanh(b / loud * .2)
        sf.write(f'{d}/b.wav', b, R)
        subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{d}/b.wav', '-b:a', '40k', '-map_metadata', '-1', f'{d}/a.mp3'], check=True)
        return pathlib.Path(f'{d}/a.mp3').read_bytes()


def store(name, clips):
    index, pack = {}, b''
    for text, data in clips:
        index[text.replace("\\'", "'")] = [len(pack), len(data)]
        pack += data
    (root / f'audio/{name}.pack').write_bytes(pack)
    (root / f'audio/{name}.json').write_text(json.dumps(index, ensure_ascii=False) + '\n')
    print(name, len(index), 'lines,', len(pack) // 1024, 'kB')


print(sorted(computer), sorted(orders), sep='\n')
clean = lambda s: s.replace("\\'", "'")
store('radio', [(s, encode(speak(clean(s), 'am_fenrir' if s in orders else 'am_michael', 1.05), RADIO)) for s in sorted(command | orders)])
for i, style in enumerate(COMPUTERS):
    store(f'computer{i + 1}', [(s, encode(machine(s, style), style[-1])) for s in sorted(computer)])
