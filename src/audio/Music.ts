import metal from './battle-metal.mp3?url';
import orchestra from './battle-orchestral.mp3?url';
import menu from './menu.mp3?url';

export type Mood = 'off' | 'menu' | 'orchestra' | 'metal' | 'won' | 'lost';
/** Recorded pieces (scripts/music.py); the short cues after a battle are played live. */
const PIECES: Partial<Record<Mood, string>> = { menu, orchestra, metal };
/** Seconds in which the end of a piece blends into its beginning */
const BLEND = 2.5;

const TEMPO = { won: 88, lost: 60 };
/** Chord roots (MIDI) and whether the chord is major; two bars each. */
const CHORDS = {
  won: [[38, true], [43, true], [45, true], [38, true]],
  lost: [[38, false], [31, false]],
} as const;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class Music {
  private readonly bus: GainNode;
  private readonly room: ConvolverNode;
  private readonly loud: GainNode;
  private readonly tone: BiquadFilterNode;
  private mood: Mood = 'off';
  /** Only the piece being played is kept decoded; one takes 20 MB. */
  private piece: AudioBuffer | null = null;
  private playing: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  private next = 0;
  private step = 0;
  /** 0 calm, 1 heavy fighting */
  private heat = 0;

  constructor(private readonly ctx: AudioContext, out: AudioNode) {
    this.bus = ctx.createGain();
    this.bus.connect(out);
    this.loud = ctx.createGain();
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 16000;
    this.tone.connect(this.loud).connect(this.bus);
    this.room = ctx.createConvolver();
    const length = Math.floor(ctx.sampleRate * 2.2);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = impulse.getChannelData(c);
      for (let i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
    this.room.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.room.connect(wet).connect(this.bus);
  }

  set volume(v: number) {
    this.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.3);
  }

  play(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.step = 0;
    this.next = this.ctx.currentTime + 0.15;
    const now = this.ctx.currentTime;
    for (const { source, gain } of this.playing) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.35);
      source.stop(now + 2);
    }
    this.playing = [];
    this.piece = null;
    const url = PIECES[mood];
    if (!url) return;
    void fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((data) => this.ctx.decodeAudioData(data)).then((buffer) => {
      if (this.mood !== mood) return;
      this.piece = buffer;
      this.next = this.ctx.currentTime + 0.1;
    }).catch(() => {});
  }

  private repeat(piece: AudioBuffer, at: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = piece;
    const gain = this.ctx.createGain();
    const first = this.playing.length === 0;
    gain.gain.setValueAtTime(first ? 1 : 0.001, at);
    if (!first) gain.gain.linearRampToValueAtTime(1, at + BLEND * 0.4);
    gain.gain.setValueAtTime(1, at + piece.duration - BLEND);
    gain.gain.linearRampToValueAtTime(0, at + piece.duration);
    source.connect(gain).connect(this.tone);
    source.start(at);
    this.playing = [...this.playing.slice(-1), { source, gain }];
  }

  update(danger: number, dt: number): void {
    this.heat += (danger - this.heat) * Math.min(1, dt * (danger > this.heat ? 0.8 : 0.15));
    const { mood } = this;
    const now = this.ctx.currentTime;
    // After a pause of the app, go on from now instead of catching up.
    if (this.next < now - 0.3) this.next = now + 0.05;
    if (mood !== 'won' && mood !== 'lost') {
      // Quiet and dull on the march, full in a fight
      const k = mood === 'menu' ? 1 : this.heat;
      this.loud.gain.setTargetAtTime(0.45 + k * 0.55, now, 0.4);
      this.tone.frequency.setTargetAtTime(1500 + k * k * 15000, now, 0.4);
      if (this.piece && this.next < now + 0.5) {
        this.repeat(this.piece, this.next);
        this.next += this.piece.duration - BLEND;
      }
      return;
    }
    while (this.next < now + 0.22) {
      this.schedule(mood, this.next);
      this.next += 60 / TEMPO[mood] / 4;
      this.step++;
    }
  }

  private schedule(mood: 'won' | 'lost', t: number): void {
    const { step } = this;
    const sixteenth = 60 / TEMPO[mood] / 4;
    const chords = CHORDS[mood];
    const beat = step % 16;
    const bar = Math.floor(step / 16);
    const [root, major] = chords[Math.floor(bar / 2) % chords.length]!;
    const third = major ? 4 : 3;

    if (beat === 0 && bar % 2 === 0) this.pad(t, [root, root + 12, root + 19, root + 12 + third, root + 24], sixteenth * 33, mood === 'lost' ? 0.07 : 0.055);
    if (mood === 'lost') return;
    if (beat === 0 || (beat === 10 && bar % 2 === 1)) this.drum(t, 55, 0.4);
    if (mood === 'won' && step < 64 && step % 4 === 0) this.brass(t, [[62, 66, 69], [67, 71, 74], [69, 73, 76], [74, 78, 81]][Math.floor(step / 16)]!, sixteenth * 4, 0.07);
  }

  private out(t: number, attack: number, length: number, gain: number, cutoff: number): AudioNode {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff * 0.6, t);
    f.frequency.linearRampToValueAtTime(cutoff, t + attack);
    f.frequency.linearRampToValueAtTime(cutoff * 0.5, t + length);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, t + Math.max(attack, length * 0.6));
    g.gain.linearRampToValueAtTime(0.0001, t + length);
    f.connect(g);
    g.connect(this.bus);
    g.connect(this.room);
    return f;
  }

  private saws(t: number, note: number, length: number, detune: readonly number[], to: AudioNode): void {
    for (const d of detune) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(note);
      o.detune.value = d;
      o.connect(to);
      o.start(t);
      o.stop(t + length + 0.02);
    }
  }

  private pad(t: number, notes: readonly number[], length: number, gain: number): void {
    const to = this.out(t, length * 0.25, length, gain, 620);
    for (const n of notes) this.saws(t, n, length, [-6, 6], to);
  }

  private brass(t: number, notes: readonly number[], length: number, gain: number): void {
    const to = this.out(t, 0.07, length, gain, 1500);
    for (const n of notes) this.saws(t, n, length, [-4, 5], to);
  }

  private drum(t: number, pitch: number, gain: number): void {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(pitch * 1.9, t);
    o.frequency.exponentialRampToValueAtTime(pitch * 0.7, t + 0.13);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g);
    g.connect(this.bus);
    g.connect(this.room);
    o.start(t);
    o.stop(t + 0.52);
  }
}
