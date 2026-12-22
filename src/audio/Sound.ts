import type { Battle, BattleEvent } from '../sim/battle';
import type { MechState } from '../sim/mech';
import { alive, sectionAlive } from '../sim/unit';
import type { WeaponSpec } from '../sim/weapons';
import { Music, type Mood } from './Music';

interface Place {
  gain: number;
  pan: number;
}
const HERE: Place = { gain: 1, pan: 0 };

/** All sounds are synthesised, so there are no audio files to load or license. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private engine!: { osc: OscillatorNode; servo: OscillatorNode; gain: GainNode; servoGain: GainNode };
  private jets!: { gain: GainNode; filter: BiquadFilterNode };
  private music: Music | null = null;
  private mood: Mood = 'off';
  private readonly timers = { heat: 0, lock: 0, gun: 0 };
  private warned = new Set<string>();
  /** Settings */
  musicOn = true;
  voiceOn = true;

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Must be called from a touch or key handler; iOS refuses to start audio otherwise. */
  unlock(): void {
    if (!this.ctx) this.build();
    if (this.ctx!.state !== 'running') void this.ctx!.resume().catch(() => {});
  }

  private build(): void {
    // Without this iOS mutes web audio whenever the ringer switch is off.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';

    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const loop = (type: OscillatorType, cutoff: number) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(this.master);
      osc.start();
      return { osc, gain };
    };
    const hum = loop('sawtooth', 170);
    const servo = loop('triangle', 1400);
    this.engine = { osc: hum.osc, gain: hum.gain, servo: servo.osc, servoGain: servo.gain };

    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    wind.connect(filter).connect(gain).connect(this.master);
    wind.start();
    this.jets = { gain, filter };
    this.music = new Music(ctx, this.master, this.noise);
    this.music.play(this.mood);
  }

  setMusic(mood: Mood): void {
    this.mood = mood;
    this.music?.play(mood);
  }

  /** Continuous sounds. Call once per frame; `battle` is null in menus. */
  update(battle: Battle | null, active: boolean, engines: number, dt: number): void {
    if (!this.ctx || !this.running) return;
    const t = this.ctx.currentTime;
    const p = battle?.player;
    let danger = 0;
    if (battle && p) {
      const near = battle.hostiles().filter((u) => Math.hypot(u.mech.x - p.mech.x, u.mech.z - p.mech.z) < 450).length;
      danger = Math.min(1, near * 0.45 + (battle.record.damageTaken > 0 && near ? 0.25 : 0));
    }
    this.music!.volume = this.musicOn ? 0.5 : 0;
    this.music!.update(danger, dt);

    const on = active && p !== undefined && !p.shutdown && alive(p);
    const load = p ? Math.abs(p.mech.speed) / 25 : 0;
    this.engine.osc.frequency.setTargetAtTime(36 + load * 26, t, 0.2);
    this.engine.gain.gain.setTargetAtTime(on ? 0.09 + load * 0.08 : 0, t, on ? 0.2 : 0.4);
    const twist = on ? Math.min(1, this.twist(p.mech, dt)) : 0;
    this.engine.servo.frequency.setTargetAtTime(170 + twist * 190, t, 0.05);
    this.engine.servoGain.gain.setTargetAtTime(twist * 0.035, t, 0.05);
    const thrust = Math.max(on && p.mech.thrusting ? 1 : 0, engines);
    this.jets.gain.gain.setTargetAtTime(thrust * 0.55, t, 0.09);
    this.jets.filter.frequency.setTargetAtTime(350 + thrust * 700, t, 0.15);

    const { timers } = this;
    timers.heat -= dt;
    timers.lock -= dt;
    timers.gun -= dt;
    if (!on) return;
    if (p.heat > p.heatCap * 0.8 && timers.heat <= 0) {
      timers.heat = 0.42;
      this.tone('square', 880, 880, 0.12, 0.05);
    }
    if (p.lock > 0.05 && timers.lock <= 0) {
      timers.lock = p.lock >= 1 ? 0.11 : 0.34 - p.lock * 0.15;
      this.tone('square', p.lock >= 1 ? 1760 : 1320, p.lock >= 1 ? 1760 : 1320, 0.05, 0.022);
    }
    this.warn('heat', p.heat > p.heatCap * 0.85, p.heat < p.heatCap * 0.5, 'Pozor, prehriatie');
    const ct = p.sections.ct!;
    this.warn('core', ct.armor <= 0, false, 'Pancier trupu prerazený');
    this.warn('leg', !sectionAlive(p, 'll') || !sectionAlive(p, 'rl'), false, 'Noha zničená');
    this.warn('locked', p.lock >= 1, p.lock < 0.3, 'Cieľ zameraný');
  }

  private yaw = 0;
  private twist(m: MechState, dt: number): number {
    const v = dt > 0 ? Math.abs(m.torsoYaw - this.yaw) / dt : 0;
    this.yaw = m.torsoYaw;
    return v / 1.6;
  }

  private warn(id: string, active: boolean, reset: boolean, text: string): void {
    if (active && !this.warned.has(id)) {
      this.warned.add(id);
      this.say(text);
    } else if (reset) this.warned.delete(id);
  }

  /** Voice of the on-board computer, if the device has a Slovak or Czech one. */
  say(text: string, queue = false): void {
    if (!this.voiceOn || !this.running || !('speechSynthesis' in window)) return;
    const voices = speechSynthesis.getVoices();
    const voice = voices.find((v) => v.lang.startsWith('sk')) ?? voices.find((v) => v.lang.startsWith('cs'));
    if (!voice || (speechSynthesis.speaking && !queue)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1.08;
    u.volume = 0.9;
    speechSynthesis.speak(u);
  }

  silence(): void {
    this.warned.clear();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  click(kind: 'move' | 'ok' | 'no'): void {
    if (!this.running) return;
    if (kind === 'move') this.tone('square', 1200, 1100, 0.03, 0.03);
    else if (kind === 'ok') this.tones([700, 1050], 'square', 0.035, 0.05);
    else this.tone('sawtooth', 190, 140, 0.16, 0.07);
  }

  power(): void {
    if (this.running) this.tone('sawtooth', 28, 330, 1.7, 0.16);
  }

  impact(): void {
    if (!this.running) return;
    this.tone('sine', 80, 20, 0.9, 1);
    this.hiss(700, 0.8, 0.8, HERE);
  }

  handle(events: readonly BattleEvent[], listener: MechState): void {
    if (!this.ctx || !this.running) return;
    let hits = 0;
    for (const e of events) {
      switch (e.type) {
        case 'step': {
          const p = this.place(e.unit.mech, listener);
          if (p.gain < 0.06) break;
          const k = e.unit.chassis.tons / 60;
          this.tone('sine', 95 - k * 18, 28, 0.24 + k * 0.08, 0.6 * p.gain * Math.min(1.3, 0.6 + k * 0.4), p.pan);
          this.hiss(520, 0.12, 0.2 * p.gain, p);
          this.tone('triangle', 330, 190, 0.17, 0.03 * p.gain, p.pan, 0.13);
          break;
        }
        case 'land': {
          const p = this.place(e.unit.mech, listener);
          const k = Math.min(1, e.speed / 14);
          this.tone('sine', 75, 22, 0.6, k * p.gain, p.pan);
          this.hiss(800, 0.4, 0.6 * k * p.gain, p);
          break;
        }
        case 'fire':
          this.shot(e.spec, this.place(e.from, listener));
          break;
        case 'impact': {
          if (hits++ > 5) break;
          const p = this.place(e.at, listener);
          const big = Math.min(1, 0.3 + e.spec.damage / 16);
          if (e.spec.shot === 'bullet') {
            if (e.target) this.tone('square', 900 + Math.random() * 900, 300, 0.05, 0.07 * p.gain, p.pan);
            break;
          }
          this.hiss(e.spec.type === 'energy' ? 2200 : 900, 0.22 + big * 0.2, 0.45 * big * p.gain, p);
          if (e.target) this.tone('triangle', 420, 90, 0.2, 0.4 * big * p.gain, p.pan);
          if (e.target?.player) this.tone('sine', 110, 40, 0.3, 0.5 * big);
          break;
        }
        case 'intercept':
          this.hiss(4000, 0.08, 0.2, this.place(e.at, listener));
          break;
        case 'section': {
          const p = this.place(e.unit.mech, listener);
          this.hiss(1800, 0.5, 0.6 * p.gain, p);
          this.tone('sawtooth', 500, 60, 0.4, 0.25 * p.gain, p.pan);
          break;
        }
        case 'destroyed': {
          const p = this.place(e.unit.mech, listener);
          const gain = Math.max(0.5, p.gain);
          this.hiss(650, 1.9, gain, p);
          this.hiss(2400, 0.4, gain * 0.5, p);
          this.tone('sine', 95, 20, 1.4, gain, p.pan);
          // The hull hits the ground.
          this.tone('sine', 70, 24, 0.7, gain * 0.8, p.pan, 1.6);
          break;
        }
        case 'collapse': {
          const p = this.place(e.building, listener);
          this.hiss(420, 2.8, Math.max(0.4, p.gain), p);
          this.tone('sine', 60, 18, 2, Math.max(0.35, p.gain), p.pan);
          break;
        }
        case 'flush':
          if (this.timers.gun <= 0) {
            this.timers.gun = 0.16;
            this.hiss(5200, 0.22, 0.14, HERE, 'highpass');
          }
          break;
        case 'shutdown':
          if (!e.unit.player) break;
          this.tone('sawtooth', 320, 28, 1.1, 0.25);
          this.say('Núdzové vypnutie');
          break;
        case 'restart':
          if (!e.unit.player) break;
          this.tone('sawtooth', 40, 360, 0.7, 0.16);
          this.say('Reaktor beží');
          break;
        case 'radio':
          this.hiss(3200, 0.09, 0.09, HERE, 'highpass');
          this.tones([1500, 1900], 'sine', 0.05, 0.06);
          break;
        case 'objective':
          this.tones([660, 880, 1320], 'triangle', 0.1, 0.08);
          break;
      }
    }
  }

  private shot(w: WeaponSpec, p: Place): void {
    const g = p.gain;
    if (g < 0.03) return;
    switch (w.shot) {
      case 'laser': {
        const base = 1900 - w.size * 380;
        const length = 0.24 + w.size * 0.12;
        this.tone('sawtooth', base, base * 0.42, length, (0.08 + w.size * 0.03) * g, p.pan);
        this.tone('sine', base * 1.5, base * 0.7, length * 0.8, 0.09 * g, p.pan);
        this.tone('square', 95, 70, length, 0.04 * w.size * g, p.pan);
        break;
      }
      case 'pulse':
        for (let i = 0; i < 3; i++) this.tone('sawtooth', 2100, 900, 0.06, 0.12 * g, p.pan, i * 0.055);
        break;
      case 'plasma':
        this.tone('sawtooth', 160, 1400, 0.1, 0.16 * g, p.pan);
        this.tone('sawtooth', 1200, 70, 0.65, 0.22 * g, p.pan, 0.08);
        this.hiss(3000, 0.6, 0.45 * g, p);
        break;
      case 'bullet':
        this.hiss(2600, 0.05, 0.28 * g, p);
        this.tone('square', 170, 70, 0.045, 0.14 * g, p.pan);
        break;
      case 'shell':
        this.hiss(1500, 0.22 + w.size * 0.1, (0.45 + w.size * 0.15) * g, p);
        this.tone('sine', 160 - w.size * 20, 30, 0.35 + w.size * 0.1, (0.6 + w.size * 0.15) * g, p.pan);
        break;
      case 'slug':
        this.tone('sine', 3400, 180, 0.16, 0.25 * g, p.pan);
        this.hiss(5000, 0.3, 0.6 * g, p);
        this.tone('sine', 120, 28, 0.5, 0.7 * g, p.pan);
        break;
      default:
        this.hiss(2600, 0.4, 0.22 * g, p);
        this.tone('sine', 300, 110, 0.2, 0.08 * g, p.pan);
    }
  }

  private place(at: { x: number; z: number }, m: MechState): Place {
    const dx = at.x - m.x;
    const dz = at.z - m.z;
    const distance = Math.hypot(dx, dz);
    const yaw = m.heading + m.torsoYaw;
    const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    return { gain: 1 / (1 + distance / 45), pan: distance < 6 ? 0 : (right / distance) * 0.8 };
  }

  private output(gain: number, duration: number, pan: number, at: number): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, gain), at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.master);
    return g;
  }

  private tone(type: OscillatorType, from: number, to: number, duration: number, gain: number, pan = 0, delay = 0): void {
    const at = this.ctx!.currentTime + delay;
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + duration);
    osc.connect(this.output(gain, duration, pan, at));
    osc.start(at);
    osc.stop(at + duration);
  }

  private hiss(cutoff: number, duration: number, gain: number, { pan }: Place, type: BiquadFilterType = 'lowpass'): void {
    const at = this.ctx!.currentTime;
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ctx!.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(cutoff, at);
    if (type === 'lowpass') filter.frequency.exponentialRampToValueAtTime(cutoff / 6, at + duration);
    source.connect(filter).connect(this.output(gain, duration, pan, at));
    source.start(at, Math.random());
    source.stop(at + duration);
  }

  private tones(notes: readonly number[], type: OscillatorType, gain: number, gap: number): void {
    notes.forEach((f, i) => this.tone(type, f, f, gap * 1.6, gain, 0, i * gap));
  }
}
