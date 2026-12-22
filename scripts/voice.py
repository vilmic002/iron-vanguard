"""Record the English voice lines into src/audio/lines.json.

Needs `flite` and `ffmpeg` (apt install flite ffmpeg). The computer speaks with the voice
slt, people on the radio with rms. Run it again after changing a line of the game.
"""
import base64, json, pathlib, re, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor

root = pathlib.Path(__file__).parent.parent / 'src'
quoted = r"'((?:[^'\\\n]|\\.)+)'"
missions = (root / 'sim/missions.ts').read_text()
battle = (root / 'sim/battle.ts').read_text()
sound = (root / 'audio/Sound.ts').read_text() + (root / 'main.ts').read_text()

radio = set(re.findall(r'(?:radio\(|say: )' + quoted, missions + battle))
orders = re.search(r'this\.radio\(\{(.*?)\}', battle, re.S)
radio |= set(re.findall(quoted, orders.group(1) if orders else ''))
radio.add('The first opponent is entering the arena.')
computer = set(re.findall(r"(?:\.say\(|warn\([^)]*, |\? |: )" + quoted, '\n'.join(l for l in sound.splitlines() if 'say(' in l or 'warn(' in l)))
computer |= {re.findall(quoted, l)[-1] for l in sound.splitlines() if 'this.warn(' in l}
computer = {c for c in computer if re.match('[A-Z]', c)}

FILTERS = {
    'slt': 'highpass=f=260,lowpass=f=5200,aecho=0.8:0.5:14:0.28,acompressor=threshold=0.1:ratio=5:makeup=3,alimiter=limit=0.9',
    'rms': 'highpass=f=420,lowpass=f=2900,acrusher=bits=9:mix=0.35,acompressor=threshold=0.08:ratio=6:makeup=4,alimiter=limit=0.9',
}


def record(job):
    text, voice = job
    with tempfile.TemporaryDirectory() as d:
        spoken = text.replace("\\'", "'").replace('D-pad', 'dee pad').replace('L3', 'L three').replace('mech', 'meck')
        speed = ['--setf', 'duration_stretch=' + ('1.02' if voice == 'slt' else '0.92')]
        subprocess.run(['flite', '-voice', voice, *speed, '-t', spoken, '-o', f'{d}/a.wav'], check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{d}/a.wav', '-af', FILTERS[voice], '-ac', '1', '-ar', '22050', '-b:a', '24k', '-map_metadata', '-1', f'{d}/a.mp3'], check=True)
        return text.replace("\\'", "'"), base64.b64encode(pathlib.Path(f'{d}/a.mp3').read_bytes()).decode()


jobs = sorted([(t, 'slt') for t in computer] + [(t, 'rms') for t in radio])
with ThreadPoolExecutor(4) as pool:
    lines = dict(pool.map(record, jobs))
(root / 'audio/lines.json').write_text(json.dumps(lines, ensure_ascii=False, indent=1) + '\n')
print(len(computer), 'computer:', sorted(computer))
print(len(radio), 'radio,', sum(map(len, lines.values())) // 1024, 'kB')
