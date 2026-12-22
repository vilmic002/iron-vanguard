import type { Battle, BattleEvent } from '../sim/battle';
import type { MechState } from '../sim/mech';
import { alive, sectionAlive } from '../sim/unit';
import type { WeaponId } from '../sim/weapons';
import { getLanguage, t } from '../i18n';
import LINES from './lines.json';
import { Music, type Mood } from './Music';

interface Place {
  gain: number;
  pan: number;
}
const LOUD: ReadonlySet<WeaponId> = new Set(['plasma', 'cannonL', 'cannonH', 'gauss'] as const);
const HERE: Place = { gain: 1, pan: 0 };

/** Effects and music are synthesised here; the voice lines are recordings made by scripts/voice.py. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Distortion for cannons and explosions */
  private crunch!: WaveShaperNode;
  private noise!: AudioBuffer;
  /** Decoded voice lines and the time when the voice is free again */
  private readonly lines = new Map<string, Promise<AudioBuffer>>();
  private readonly speaking = new Set<AudioBufferSourceNode>();
  private free = 0;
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

    this.crunch = ctx.createWaveShaper();
    this.crunch.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 3.5) * 0.8);
    this.crunch.connect(this.master);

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
    this.warn('heat', p.heat > p.heatCap * 0.85, p.heat < p.heatCap * 0.5, 'Heat level critical');
    const ct = p.sections.ct!;
    this.warn('core', ct.armor <= 0, false, 'Torso armor breached');
    this.warn('leg', !sectionAlive(p, 'll') || !sectionAlive(p, 'rl'), false, 'Leg destroyed');
    this.warn('locked', p.lock >= 1, p.lock < 0.3, 'Missile lock');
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

  /** Say a line: recorded in English, by the voice of the device in Slovak if it has one. */
  say(text: string, queue = false, radio = false): void {
    if (!this.voiceOn || !this.running) return;
    if (getLanguage() === 'sk' && 'speechSynthesis' in window) {
      const voices = speechSynthesis.getVoices();
      const voice = voices.find((v) => v.lang.startsWith('sk')) ?? voices.find((v) => v.lang.startsWith('cs'));
      if (voice) {
        if (speechSynthesis.speaking && !queue) return;
        const u = new SpeechSynthesisUtterance(t(text));
        u.voice = voice;
        u.lang = voice.lang;
        u.rate = 1.08;
        speechSynthesis.speak(u);
        return;
      }
    }
    void this.play(text, queue, radio);
  }

  private async play(text: string, queue: boolean, radio: boolean): Promise<void> {
    const ctx = this.ctx!;
    const data = (LINES as Record<string, string>)[text];
    // Short remarks give way to a line that is being said.
    if (!data || (!queue && this.free > ctx.currentTime + 0.1)) return;
    let ready = this.lines.get(text);
    if (!ready) {
      ready = ctx.decodeAudioData(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer);
      this.lines.set(text, ready);
    }
    const at0 = this.free;
    this.free = Math.max(ctx.currentTime, at0) + 1;
    const buffer = await ready.catch(() => null);
    if (!buffer) return;
    const at = Math.max(ctx.currentTime, at0);
    this.free = at + buffer.duration + 0.15;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = radio ? 0.9 : 1.15;
    source.connect(gain).connect(this.master);
    source.start(at);
    this.speaking.add(source);
    source.onended = () => this.speaking.delete(source);
  }

  silence(): void {
    this.warned.clear();
    for (const s of this.speaking) s.stop();
    this.free = 0;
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
          this.shot(e.weapon, this.place(e.from, listener));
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
          this.hiss(650, 1.9, gain, p, 'lowpass', 0, true);
          this.hiss(2400, 0.4, gain * 0.5, p);
          this.tone('sine', 95, 20, 1.4, gain, p.pan);
          // The hull hits the ground.
          this.tone('sine', 70, 24, 0.7, gain * 0.8, p.pan, 1.6);
          if (e.unit.team === 1) this.say('Target destroyed');
          break;
        }
        case 'collapse': {
          const p = this.place(e.building, listener);
          this.hiss(420, 2.8, Math.max(0.4, p.gain), p, 'lowpass', 0, true);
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
          this.say('Emergency shutdown');
          break;
        case 'restart':
          if (!e.unit.player) break;
          this.tone('sawtooth', 40, 360, 0.7, 0.16);
          this.say('Reactor online');
          break;
        case 'radio':
          this.hiss(3200, 0.09, 0.09, HERE, 'highpass');
          this.tones([1500, 1900], 'sine', 0.05, 0.06);
          this.say(e.text, true, true);
          break;
        case 'objective':
          this.tones([660, 880, 1320], 'triangle', 0.1, 0.08);
          break;
      }
    }
  }

  /** Every weapon has a voice of its own. */
  private shot(id: WeaponId, p: Place): void {
    if (p.gain < 0.03) return;
    // Without this the light weapons drown in cannon fire.
    const g = p.gain * (LOUD.has(id) ? 1 : 1.9);
    const { pan } = p;
    switch (id) {
      case 'laserS': // short chirp
        this.tone('sawtooth', 2600, 1500, 0.16, 0.09 * g, pan);
        this.tone('sine', 3900, 2400, 0.13, 0.07 * g, pan);
        break;
      case 'laserM': // sizzling beam
        this.tone('sawtooth', 1500, 820, 0.36, 0.11 * g, pan);
        this.tone('sawtooth', 1512, 838, 0.36, 0.08 * g, pan);
        this.hiss(6500, 0.3, 0.09 * g, p, 'highpass');
        break;
      case 'laserL': // deep hum with a crack at the start
        this.hiss(7000, 0.05, 0.4 * g, p, 'highpass');
        this.tone('sawtooth', 760, 310, 0.62, 0.17 * g, pan);
        this.tone('square', 95, 62, 0.62, 0.12 * g, pan);
        this.tone('sine', 1540, 640, 0.55, 0.1 * g, pan);
        break;
      case 'pulse': // one burst for each shot of the salvo
        this.tone('square', 1850, 620, 0.075, 0.12 * g, pan);
        this.tone('sine', 3100, 1400, 0.06, 0.09 * g, pan);
        break;
      case 'plasma': // charge, then thunder
        this.tone('sawtooth', 140, 1700, 0.13, 0.17 * g, pan);
        this.tone('sawtooth', 1500, 55, 0.8, 0.24 * g, pan, 0.1);
        this.hiss(4200, 0.75, 0.6 * g, p, 'lowpass', 0.1, true);
        this.tone('sine', 85, 26, 0.7, 0.5 * g, pan, 0.1);
        break;
      case 'gun': // rattle
        this.hiss(3400, 0.045, 0.34 * g, p);
        this.tone('square', 210 + Math.random() * 30, 80, 0.04, 0.15 * g, pan);
        break;
      case 'cannonL': // dry bark
        this.hiss(2300, 0.14, 0.62 * g, p, 'lowpass', 0, true);
        this.tone('sine', 190, 48, 0.2, 0.6 * g, pan);
        break;
      case 'cannonH': // heavy boom with an echo
        this.hiss(1300, 0.5, 0.95 * g, p, 'lowpass', 0, true);
        this.tone('sine', 115, 24, 0.75, g, pan);
        this.hiss(500, 0.9, 0.3 * g, p, 'lowpass', 0.16);
        this.tone('square', 640, 300, 0.05, 0.07 * g, pan, 0.42);
        break;
      case 'gauss': // whip crack, no powder
        this.tone('sine', 300, 5200, 0.07, 0.14 * g, pan);
        this.tone('sine', 5200, 140, 0.13, 0.32 * g, pan, 0.07);
        this.hiss(9000, 0.16, 0.6 * g, p, 'highpass', 0.07);
        this.tone('sine', 105, 24, 0.55, 0.8 * g, pan, 0.07);
        break;
      case 'rockets6': // fast roar
        this.hiss(3000, 0.34, 0.3 * g, p);
        this.tone('sawtooth', 420, 120, 0.16, 0.08 * g, pan);
        break;
      case 'guided10': // soft launch, then the motor
        this.tone('sine', 240, 85, 0.13, 0.2 * g, pan);
        this.hiss(1900, 0.62, 0.2 * g, p, 'lowpass', 0.05);
        break;
      case 'guided20':
        this.tone('sine', 180, 62, 0.15, 0.24 * g, pan);
        this.hiss(1350, 0.75, 0.19 * g, p, 'lowpass', 0.05);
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

  private output(gain: number, duration: number, pan: number, at: number, dirty = false): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    // Fall by 30 dB, then fade out quickly; a deeper fall would sound like a mere click.
    const level = Math.max(0.0002, gain);
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(level * 0.032, at + duration * 0.95);
    g.gain.linearRampToValueAtTime(0, at + duration);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(dirty ? this.crunch : this.master);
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

  private hiss(cutoff: number, duration: number, gain: number, { pan }: Place, type: BiquadFilterType = 'lowpass', delay = 0, dirty = false): void {
    const at = this.ctx!.currentTime + delay;
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ctx!.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(cutoff, at);
    if (type === 'lowpass') filter.frequency.exponentialRampToValueAtTime(cutoff / 6, at + duration);
    source.connect(filter).connect(this.output(gain, duration, pan, at, dirty));
    source.start(at, Math.random());
    source.stop(at + duration);
  }

  private tones(notes: readonly number[], type: OscillatorType, gain: number, gap: number): void {
    notes.forEach((f, i) => this.tone(type, f, f, gap * 1.6, gain, 0, i * gap));
  }
}
