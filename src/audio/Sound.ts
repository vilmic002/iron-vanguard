import type { Battle, BattleEvent } from '../sim/battle';
import type { MechState } from '../sim/mech';
import { HEAT } from '../sim/weapons';

interface Place {
  gain: number;
  pan: number;
}

/** All sounds are synthesised, so there are no audio files to load or license. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private engine!: { osc: OscillatorNode; gain: GainNode };
  private alarm = 0;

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

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 170;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start();
    this.engine = { osc, gain };
  }

  /** Continuous sounds. Call once per frame. */
  update(battle: Battle, active: boolean, dt: number): void {
    if (!this.ctx || !this.running) return;
    const { player } = battle;
    const t = this.ctx.currentTime;
    const on = active && !player.shutdown && player.deadFor === null;
    const load = Math.abs(player.mech.speed) / 14;
    this.engine.osc.frequency.setTargetAtTime(38 + load * 22, t, 0.2);
    this.engine.gain.gain.setTargetAtTime(on ? 0.1 + load * 0.08 : 0, t, on ? 0.2 : 0.4);

    this.alarm -= dt;
    if (on && player.heat > HEAT.max * 0.75 && this.alarm <= 0) {
      this.alarm = 0.45;
      this.tone('square', 880, 880, 0.12, 0.06);
    }
  }

  handle(events: readonly BattleEvent[], listener: MechState): void {
    if (!this.ctx || !this.running) return;
    for (const e of events) {
      switch (e.type) {
        case 'step': {
          const p = this.place(e.unit.mech, listener);
          this.tone('sine', 85, 32, 0.28, 0.75 * p.gain, p.pan);
          this.hiss(420, 0.1, 0.22 * p.gain, p.pan);
          break;
        }
        case 'fire': {
          const p = this.place(e.from, listener);
          if (e.weapon === 'laser') {
            this.tone('sawtooth', 1500, 240, 0.32, 0.14 * p.gain, p.pan);
            this.tone('sine', 2600, 700, 0.2, 0.1 * p.gain, p.pan);
          } else if (e.weapon === 'cannon') {
            this.hiss(1300, 0.35, 0.7 * p.gain, p.pan);
            this.tone('sine', 130, 34, 0.45, 0.9 * p.gain, p.pan);
          } else {
            this.hiss(2300, 0.42, 0.24 * p.gain, p.pan);
          }
          break;
        }
        case 'impact': {
          const p = this.place(e.at, listener);
          this.hiss(e.weapon === 'cannon' ? 900 : 1500, 0.25, 0.4 * p.gain, p.pan);
          if (e.target) this.tone('triangle', 420, 110, 0.18, 0.35 * p.gain, p.pan);
          if (e.target && e.owner.player) this.tone('square', 1250, 1250, 0.04, 0.05);
          break;
        }
        case 'destroyed': {
          const p = this.place(e.unit.mech, listener);
          const gain = Math.max(0.5, p.gain);
          this.hiss(650, 1.6, gain, p.pan);
          this.tone('sine', 95, 22, 1.3, gain, p.pan);
          break;
        }
        case 'shutdown':
          if (e.unit.player) this.tone('sawtooth', 320, 28, 1.1, 0.25);
          break;
        case 'restart':
          if (e.unit.player) this.tone('sawtooth', 40, 360, 0.7, 0.16);
          break;
        case 'wave':
          this.chord([440, 440, 660], 'square', 0.05);
          break;
        case 'waveCleared':
        case 'won':
          this.chord([392, 523, 659, 784], 'triangle', 0.2);
          break;
        case 'lost':
          this.chord([330, 262, 196], 'triangle', 0.2);
          break;
      }
    }
  }

  private place(at: { x: number; z: number }, m: MechState): Place {
    const dx = at.x - m.x;
    const dz = at.z - m.z;
    const distance = Math.hypot(dx, dz);
    const yaw = m.heading + m.torsoYaw;
    const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    return { gain: 1 / (1 + distance / 35), pan: distance < 6 ? 0 : (right / distance) * 0.8 };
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

  private tone(
    type: OscillatorType, from: number, to: number, duration: number, gain: number, pan = 0, delay = 0,
  ): void {
    const at = this.ctx!.currentTime + delay;
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + duration);
    osc.connect(this.output(gain, duration, pan, at));
    osc.start(at);
    osc.stop(at + duration);
  }

  private hiss(cutoff: number, duration: number, gain: number, pan: number): void {
    const at = this.ctx!.currentTime;
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ctx!.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, at);
    filter.frequency.exponentialRampToValueAtTime(cutoff / 5, at + duration);
    source.connect(filter).connect(this.output(gain, duration, pan, at));
    source.start(at, Math.random() * 0.5);
    source.stop(at + duration);
  }

  private chord(notes: readonly number[], type: OscillatorType, gain: number): void {
    notes.forEach((f, i) => this.tone(type, f, f, 0.3, gain, 0, i * 0.13));
  }
}
