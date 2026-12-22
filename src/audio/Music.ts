export type Mood = 'off' | 'menu' | 'battle' | 'won' | 'lost';

const TEMPO: Record<Mood, number> = { off: 100, menu: 76, battle: 116, won: 88, lost: 60 };
/** Chord roots (MIDI) and whether the chord is major; two bars each. */
const CHORDS: Record<Mood, readonly (readonly [number, boolean])[]> = {
  off: [[38, false]],
  menu: [[38, false], [34, true], [41, true], [36, true], [38, false], [31, false], [33, true], [33, true]],
  battle: [[38, false], [38, false], [34, true], [36, true], [38, false], [41, true], [31, false], [33, true]],
  won: [[38, true], [43, true], [45, true], [38, true]],
  lost: [[38, false], [31, false]],
};
const MELODY = [62, 0, 0, 65, 69, 0, 67, 65, 62, 0, 0, 60, 62, 0, 0, 0, 65, 0, 0, 69, 72, 0, 70, 69, 67, 0, 0, 64, 69, 0, 0, 0];
const TAIKO = ['x..x..x.x..xx.x.', 'x..x..x.x.xxx.xx'];
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Endless orchestral-style score, composed on the fly from low strings, brass and drums. */
export class Music {
  private readonly bus: GainNode;
  private readonly room: ConvolverNode;
  private mood: Mood = 'off';
  private next = 0;
  private step = 0;
  /** 0 calm, 1 heavy fighting */
  private heat = 0;

  constructor(private readonly ctx: AudioContext, out: AudioNode, private readonly noise: AudioBuffer) {
    this.bus = ctx.createGain();
    this.bus.connect(out);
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
  }

  update(danger: number, dt: number): void {
    this.heat += (danger - this.heat) * Math.min(1, dt * (danger > this.heat ? 0.8 : 0.15));
    if (this.mood === 'off') return;
    const now = this.ctx.currentTime;
    // After a pause of the app, go on from now instead of catching up.
    if (this.next < now - 0.3) this.next = now + 0.05;
    while (this.next < now + 0.22) {
      this.schedule(this.next);
      this.next += 60 / TEMPO[this.mood] / 4;
      this.step++;
    }
  }

  private schedule(t: number): void {
    const { step, heat, mood } = this;
    const sixteenth = 60 / TEMPO[mood] / 4;
    const chords = CHORDS[mood];
    const beat = step % 16;
    const bar = Math.floor(step / 16);
    const [root, major] = chords[Math.floor(bar / 2) % chords.length]!;
    const third = major ? 4 : 3;

    if (mood === 'battle') {
      const drums = 0.25 + heat * 0.75;
      if (TAIKO[bar % 4 === 3 ? 1 : 0]![beat] === 'x') this.drum(t, beat === 0 ? 62 : 78, (beat === 0 ? 0.6 : 0.34) * drums);
      if (heat > 0.35 && beat % 4 === 2) this.snare(t, 0.12 * heat);
      const pattern = [0, 0, 12, 0, 0, 7, 0, 12];
      this.strings(t, root + pattern[step % 8]!, sixteenth * 0.8, 0.06 + heat * 0.06, 500 + heat * 900);
      if (beat === 0 && bar % 2 === 0) this.pad(t, [root + 12, root + 19, root + 12 + third], sixteenth * 32, 0.03 + (1 - heat) * 0.015);
      if (heat > 0.45 && (beat === 0 || beat === 6) && bar % 4 >= 2) this.brass(t, [root + 12, root + 19, root + 24], sixteenth * 4, 0.075 * heat);
      return;
    }
    if (beat === 0 && bar % 2 === 0) this.pad(t, [root, root + 12, root + 19, root + 12 + third, root + 24], sixteenth * 33, mood === 'lost' ? 0.07 : 0.055);
    if (mood === 'lost') return;
    if (beat === 0 || (beat === 10 && bar % 2 === 1)) this.drum(t, 55, 0.4);
    if (mood === 'menu' && step % 4 === 0 && bar % 16 >= 4) {
      const note = MELODY[(step / 4) % MELODY.length]!;
      if (note) this.brass(t, bar % 16 >= 12 ? [note, note - 12] : [note], sixteenth * 7, 0.06);
    }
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

  private strings(t: number, note: number, length: number, gain: number, cutoff: number): void {
    this.saws(t, note, length, [-8, 7], this.out(t, 0.012, length, gain, cutoff));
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

  private snare(t: number, gain: number): void {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1700;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    s.connect(f).connect(g).connect(this.bus);
    g.connect(this.room);
    s.start(t, Math.random() * 0.5, 0.2);
  }
}
