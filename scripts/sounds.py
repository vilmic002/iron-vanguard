"""Synthesise the sound effects into src/audio/fx.pack (mp3s one after another) and src/audio/fx.json (where each one is).

Needs numpy, scipy, soundfile and ffmpeg. Nothing is sampled: every sound is filtered noise and a few oscillators.
"""
import json, pathlib, subprocess, tempfile
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt

R = 44100
rng = np.random.default_rng(4)
out = pathlib.Path(__file__).parent.parent / 'src/audio'


def t(d): return np.arange(int(R * d)) / R
def noise(d): return rng.standard_normal(int(R * d))
def low(a, f, n=2): return sosfilt(butter(n, min(f, R * .45), 'low', fs=R, output='sos'), a)
def high(a, f, n=2): return sosfilt(butter(n, f, 'high', fs=R, output='sos'), a)
def band(a, lo, hi, n=2): return sosfilt(butter(n, [lo, hi], 'band', fs=R, output='sos'), a)
def fall(d, tau, attack=.002):
    x = t(d)
    return np.minimum(1, x / attack) * np.exp(-x / tau)
def drive(a, k): return np.tanh(a / (np.abs(a).max() + 1e-9) * k)
def sweep(f0, f1, d, tau):
    x = t(d)
    return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-x / tau)) / R)
def mix(*parts):
    """Each part: (samples, gain, start in seconds)."""
    n = max(len(a) + int(R * s) for a, _, s in parts)
    o = np.zeros(n)
    for a, g, s in parts:
        i = int(R * s)
        o[i:i + len(a)] += a / (np.abs(a).max() + 1e-9) * g
    return o
def falling_noise(d, f0, f1, tau, width=1.6):
    """Noise whose colour sinks: slices of narrower and narrower bands, blended."""
    n = noise(d)
    x = t(d)
    f = f1 + (f0 - f1) * np.exp(-x / tau)
    steps = np.geomspace(f1, f0, 7)
    o = np.zeros_like(n)
    for s in steps:
        w = np.exp(-(np.log(f / s) / .3) ** 2)
        o += band(n, s / width, min(s * width, R * .44)) * w
    return o
def echo(a, *taps):
    o = np.zeros(len(a) + int(R * max(s for s, _, _ in taps)))
    o[:len(a)] += a
    for s, g, f in taps:
        i = int(R * s)
        o[i:i + len(a)] += low(a, f) * g
    return o
def clang(d, freqs, tau):
    x = t(d)
    return sum(np.sin(2 * np.pi * f * x + rng.random() * 6) * np.exp(-x / (tau * (1 - .1 * i))) / (1 + i * .5) for i, f in enumerate(freqs))


def beam(d, f0, f1, tau, body, weight):
    """Crack, a tearing hiss that sinks, and an electric growl underneath."""
    x = t(d)
    tear = falling_noise(d, f0, f1, tau) * fall(d, d * .3, .001) * (1 + .35 * np.sign(np.sin(2 * np.pi * 97 * x)) * np.exp(-x / .3))
    growl = drive(low(np.sign(np.sin(2 * np.pi * body * x)) + .6 * noise(d), 900), 2) * fall(d, d * .24)
    return mix((high(noise(.03), 2500) * fall(.03, .006, .0003), .8, 0), (drive(tear, 1.8), .9, 0), (growl, weight, .004))
def blast(d, cut, tau, sub, k=2.5):
    n = noise(d)
    x = t(d)
    f = fall(d, tau, .0015)
    body = low(n, cut) * f + low(n, cut * .35) * fall(d, tau * 1.8) * 1.6
    return mix((drive(body, k), .9, 0), (sweep(sub * 2.6, sub, d, .05) * fall(d, tau * 1.1), .75, 0), (high(noise(.02), 1500) * fall(.02, .004, .0002), .5, 0))
def crackle(d, rate, f):
    o = np.zeros(int(R * d))
    for s in np.sort(rng.random(int(rate * d))) ** 1.6 * (d - .05):
        c = band(noise(.03), f * .6, f * 1.7) * fall(.03, .005, .0003)
        i = int(s * R)
        o[i:i + len(c)] += c * rng.uniform(.2, 1)
    return o


def rumble():
    d = 6.0
    x = t(d)
    a = mix((low(noise(d), 120, 4), .8, 0), (low(noise(d), 45, 4), .9, 0), (sum(np.sin(2 * np.pi * f * x) * g for f, g in ((41, 1), (82, .5), (123, .25))), .4, 0),
            (sum(np.sin(2 * np.pi * f * x + 2 * np.sin(2 * np.pi * x / d)) * g for f, g in ((700, 1), (1360, .5), (3200, .22))), .035, 0), (band(noise(d), 900, 4200), .05, 0))
    # Ends blend into each other so that it can loop.
    n = int(R * 1)
    r = np.linspace(0, 1, n)
    a[:n] = a[:n] * np.sqrt(r) + a[-n:] * np.sqrt(1 - r)
    return a[:-n]
def beeps(f, n, on, off):
    x = t(on)
    b = sum(np.sin(2 * np.pi * f * h * x) * g for h, g in ((1, .5), (2, 1), (3, .35), (4, .2))) * np.minimum(1, np.minimum(x, on - x) / .003)
    return mix(*[(b, 1, i * (on + off)) for i in range(n)])


def chirp():
    f = lambda d: sum(np.sin(2 * np.pi * 1920 * h * t(d)) * g for h, g in ((1, 1), (2, .45), (3, .3), (4, .2))) * np.minimum(1, np.minimum(t(d), d - t(d)) / .002)
    return mix((f(.04), .9, 0), (f(.09), .8, .06), (f(.03), .5, .21), (band(noise(.3), 500, 3500), .16, 0))


FX = {
    'laserS': lambda: beam(.5, 6500, 2600, .1, 140, .25),
    'laserM': lambda: beam(.85, 5200, 1700, .16, 105, .4),
    'laserL': lambda: echo(beam(1.25, 4300, 900, .26, 68, .65), (.13, .25, 1800)),
    'pulse': lambda: mix((falling_noise(.2, 5200, 1500, .04) * fall(.2, .05, .0005), .9, 0), (sweep(2200, 380, .16, .03) * fall(.16, .04), .4, 0)),
    'plasma': lambda: echo(mix((falling_noise(.15, 5200, 700, .2)[::-1] * t(.15) / .15, .45, 0), (drive(falling_noise(1.5, 3800, 260, .2) * fall(1.5, .35), 3), .95, .13), (sweep(210, 34, 1.3, .1) * fall(1.3, .36), .8, .13), (crackle(1.1, 60, 4200), .4, .2)), (.19, .35, 1200)),
    'gun': lambda: mix((band(noise(.11), 300, 5200) * fall(.11, .018, .0004), .9, 0), (sweep(420, 110, .09, .012) * fall(.09, .02), .55, 0), (clang(.09, (2350, 3900), .014), .15, .02)),
    'gunH': lambda: echo(mix((drive(low(noise(.24), 3000) * fall(.24, .036, .0004), 3), .95, 0), (sweep(300, 58, .22, .02) * fall(.22, .055), .85, 0), (clang(.12, (1500, 2660), .02), .15, .04)), (.09, .2, 1400)),
    'cannonL': lambda: echo(blast(.6, 2600, .07, 52, 3.5), (.12, .28, 1100), (.27, .14, 700)),
    'cannonH': lambda: echo(mix((blast(1.2, 1700, .16, 33, 4), 1, 0), (clang(.3, (620, 960, 1430), .06), .14, .55), (clang(.2, (480, 800), .05), .12, .8)), (.17, .36, 700), (.39, .2, 450)),
    'gauss': lambda: echo(mix((sweep(300, 6200, .09, -.05) * t(.09) / .09, .12, 0), (high(noise(.06), 2200) * fall(.06, .012, .0002), 1, .08), (sweep(7000, 180, .5, .035) * fall(.5, .1), .5, .08), (sweep(150, 36, .8, .06) * fall(.8, .2), .85, .08)), (.14, .3, 2600), (.33, .16, 1500)),
    'rockets': lambda: mix((falling_noise(.95, 3400, 420, .3) * fall(.95, .27, .004), .9, 0), (low(noise(.7), 500) * fall(.7, .17), .6, 0), (sweep(520, 90, .3, .1) * fall(.3, .08), .22, 0)),
    'missiles': lambda: mix((low(noise(.18), 900) * fall(.18, .04), .8, 0), (sweep(190, 60, .2, .05) * fall(.2, .06), .6, 0), (falling_noise(1.35, 2600, 300, .42) * np.minimum(1, t(1.35) / .1) * np.exp(-t(1.35) / .38), .85, .06)),
    'hitMetal': lambda: mix((clang(.22, (1720, 2890, 4130, 5600), .035), .5, 0), (high(noise(.05), 1800) * fall(.05, .01, .0002), .7, 0), (sweep(260, 90, .1, .02) * fall(.1, .025), .5, 0)),
    'hitBeam': lambda: mix((falling_noise(.6, 4600, 700, .1) * fall(.6, .12, .0008), .8, 0), (crackle(.55, 70, 3600), .55, .04), (clang(.4, (330, 560, 910), .09), .28, 0)),
    'hitBlast': lambda: echo(mix((blast(.75, 2300, .1, 44, 3), .95, 0), (clang(.5, (240, 415, 690, 1130), .1), .28, .01)), (.15, .2, 800)),
    'struck': lambda: mix((sweep(130, 38, .5, .05) * fall(.5, .13), 1, 0), (clang(.6, (118, 196, 317, 534), .15), .5, 0), (low(noise(.3), 700) * fall(.3, .06), .6, 0), (crackle(.5, 26, 1800), .2, .1)),
    'boom': lambda: echo(mix((blast(2.6, 1500, .42, 27, 4), 1, 0), (crackle(2, 46, 1500), .4, .2), (low(noise(2.4), 160, 3) * fall(2.4, .8, .05), .6, .1)), (.22, .35, 600), (.55, .25, 380)),
    'collapse': lambda: mix((low(noise(3.4), 420) * np.minimum(1, t(3.4) / .15) * np.exp(-t(3.4) / 1), .9, 0), (low(noise(3.2), 70, 4) * fall(3.2, 1, .1), .9, 0), (crackle(3, 90, 900), .6, .05), (crackle(2.6, 40, 2600), .3, .3)),
    'tear': lambda: mix((falling_noise(1.0, 3200, 380, .3) * fall(1.0, .25, .003) * (1 + .7 * np.sin(2 * np.pi * 31 * t(1.0))), .75, 0), (clang(1.1, (207, 349, 587, 981, 1410), .24), .5, 0), (blast(.7, 1500, .12, 45), .6, 0)),
    'step': lambda: mix((sweep(96, 34, .42, .05) * fall(.42, .1, .004), 1, 0), (low(noise(.25), 480) * fall(.25, .05, .003), .5, 0), (clang(.2, (410, 660), .035), .07, .05), (band(noise(.22), 700, 2600) * fall(.22, .07, .03), .06, .16)),
    'land': lambda: mix((sweep(80, 24, .9, .09) * fall(.9, .22), 1, 0), (low(noise(.7), 700) * fall(.7, .14), .7, 0), (clang(.6, (150, 255, 430), .13), .25, .02)),
    'alert': lambda: beeps(1430, 3, .125, .022),
    'chirp': chirp,
    'mark': lambda: mix((clang(.09, (2100, 3150), .018), .8, 0), (high(noise(.02), 3000) * fall(.02, .004, .0002), .5, 0)),
    'breach': lambda: mix((clang(.35, (860, 1290, 2450), .07), .8, 0), (falling_noise(.3, 5000, 1200, .06) * fall(.3, .06), .6, 0)),
    'cabin': rumble,
}


def encode(name):
    a = FX[name]()
    if name != 'cabin':
        n = min(len(a), int(R * .02))
        a[-n:] *= np.linspace(1, 0, n)
    a = a / np.abs(a).max() * .89
    with tempfile.TemporaryDirectory() as d:
        sf.write(f'{d}/a.wav', a, R)
        subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{d}/a.wav', '-ac', '1', '-b:a', '80k', '-map_metadata', '-1', f'{d}/a.mp3'], check=True)
        return pathlib.Path(f'{d}/a.mp3').read_bytes()


index, pack = {}, b''
for name in FX:
    data = encode(name)
    index[name] = [len(pack), len(data)]
    pack += data
(out / 'fx.pack').write_bytes(pack)
(out / 'fx.json').write_text(json.dumps(index) + '\n')
print(len(index), 'sounds,', len(pack) // 1024, 'kB')
