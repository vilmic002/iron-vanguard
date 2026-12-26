import { buttonNames } from '../input/layout';
import type { Battle, BattleEvent } from '../sim/battle';
import type { MechState } from '../sim/mech';
import { alive, sectionAlive } from '../sim/unit';
import type { WeaponId, WeaponSpec } from '../sim/weapons';
import { strength } from '../sim/woods';
import { getLanguage, t } from '../i18n';
import COMPUTER1 from './computer1.json';
import computer1 from './computer1.pack?url';
import COMPUTER2 from './computer2.json';
import computer2 from './computer2.pack?url';
import COMPUTER3 from './computer3.json';
import computer3 from './computer3.pack?url';
import COMPUTER4 from './computer4.json';
import computer4 from './computer4.pack?url';
import FX from './fx.json';
import fx from './fx.pack?url';
import { Music, type Mood } from './Music';
import { Pack } from './Pack';
import RADIO from './radio.json';
import radio from './radio.pack?url';

interface Place {
  gain: number;
  pan: number;
}
type Effect = keyof typeof FX;
/** Who speaks. Each has a channel of its own; the radio gets quieter while the computer talks. */
type Speaker = 'computer' | 'command' | 'wing';
interface Channel {
  /** Rises whenever a new line takes over, so that lines still being decoded know they are late. */
  turn: number;
  source: AudioBufferSourceNode | null;
  speaker: Speaker;
  until: number;
  waiting: { text: string; speaker: Speaker; at: number }[];
}
const channel = (): Channel => ({ turn: 0, source: null, speaker: 'computer', until: 0, waiting: [] });
/** Recording, loudness and pitch of each weapon. */
const SHOTS: Record<WeaponId, readonly [effect: Effect, gain: number, pitch?: number]> = {
  laserS: ['laserS', 0.42], laserM: ['laserM', 0.55], laserL: ['laserL', 0.78], pulse: ['pulse', 0.42], plasma: ['plasma', 0.95],
  gun: ['gun', 0.42], gunH: ['gunH', 0.62], cannonL: ['cannonL', 0.85], cannonH: ['cannonH', 1.05], gauss: ['gauss', 0.95],
  arc: ['plasma', 0.6, 1.7], scatter: ['cannonL', 1, 0.82], sniper: ['gauss', 1.15, 0.72], rifle: ['hitBeam', 0.5, 0.6], mortar: ['cannonH', 0.6, 1.35],
  // Those with no loudness here are synthesised in `working`.
  laserR: ['laserS', 0], beam: ['pulse', 0], flame: ['rockets', 0], saw: ['tear', 0], prism: ['laserL', 0.34, 1.35], lance: ['gauss', 1.2, 0.85],
  saber: ['pulse', 0], hammer: ['land', 0], swarm: ['missiles', 0.17, 1.5],
  buster: ['cannonH', 0.95, 0.7], torpedo: ['missiles', 0.5, 0.6], cryo: ['rockets', 0], vortex: ['plasma', 0.9, 0.6], pulsar: ['gauss', 0.7, 0.5], disc: ['tear', 0.4, 1.6], thermite: ['rockets', 0.6, 0.8],
  rockets6: ['rockets', 0.5], guided10: ['missiles', 0.36], guided20: ['missiles', 0.4],
};
const HERE: Place = { gain: 1, pan: 0 };

/** Effects, voices and music are recordings made by the scripts in `scripts/`; engines and menu clicks are synthesised here. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private readonly fx = new Pack(fx, FX);
  private readonly radioLines = new Pack(radio, RADIO);
  private readonly computers = [new Pack(computer1, COMPUTER1), new Pack(computer2, COMPUTER2), new Pack(computer3, COMPUTER3), new Pack(computer4, COMPUTER4)];
  private readonly radio = channel();
  private readonly computer = channel();
  private radioGain!: GainNode;
  private cabin!: GainNode;
  private engine!: { osc: OscillatorNode; servo: OscillatorNode; gain: GainNode; servoGain: GainNode };
  private jets!: { gain: GainNode; filter: BiquadFilterNode };
  private roar!: { gain: GainNode };
  private music: Music | null = null;
  private mood: Mood = 'off';
  private readonly timers = { heat: 0, lock: 0, gun: 0, alert: 0, mark: 0, rifle: 0 };
  private warned = new Set<string>();
  /** Settings */
  musicOn = true;
  voiceOn = true;
  /** Which of the four computer voices speaks */
  computerVoice = 0;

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

    this.radioGain = ctx.createGain();
    this.radioGain.connect(this.master);
    this.cabin = ctx.createGain();
    this.cabin.gain.value = 0;
    this.cabin.connect(this.master);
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

    const rush = (cutoff: number) => {
      const wind = ctx.createBufferSource();
      wind.buffer = this.noise;
      wind.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      wind.connect(filter).connect(gain).connect(this.master);
      wind.start();
      return { gain, filter };
    };
    this.jets = rush(700);
    this.roar = rush(260);
    for (const name of Object.keys(FX)) void this.fx.get(name, ctx);
    void this.fx.get('cabin', ctx).then((buffer) => buffer && this.humming(ctx, buffer));
    this.music = new Music(ctx, this.master);
    this.music.play(this.mood);
  }

  /** Hum of the cabin, joined end to start so that the seam cannot be heard. */
  private humming(ctx: AudioContext, recorded: AudioBuffer): void {
    const data = recorded.getChannelData(0);
    const [skip, blend] = [Math.floor(recorded.sampleRate * 0.1), Math.floor(recorded.sampleRate * 0.5)];
    const length = data.length - skip * 2 - blend;
    const loop = ctx.createBuffer(1, length, recorded.sampleRate);
    const to = loop.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const k = Math.min(1, i / blend);
      to[i] = data[skip + i]! * Math.sqrt(k) + (k < 1 ? data[skip + length + i]! * Math.sqrt(1 - k) : 0);
    }
    const source = ctx.createBufferSource();
    source.buffer = loop;
    source.loop = true;
    source.connect(this.cabin);
    source.start();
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
      // While nobody has noticed the player, the music stays quiet as well.
      const { state } = battle.watch;
      if (battle.guarded) danger = state === 'spotted' || state === 'alarm' ? 1 : state === 'searching' ? 0.3 : 0;
      else danger = Math.min(1, near * 0.45 + (battle.record.damageTaken > 0 && near ? 0.25 : 0));
    }
    const talking = t < Math.max(this.radio.until, this.computer.until);
    this.music!.volume = this.musicOn ? 0.55 * (talking ? 0.55 : 1) : 0;
    this.music!.update(danger, dt);
    this.radioGain.gain.setTargetAtTime(t < this.computer.until ? 0.4 : 1, t, 0.06);
    this.next(this.radio);
    this.next(this.computer);

    const on = active && p !== undefined && !p.shutdown && alive(p);
    const load = p ? Math.abs(p.mech.speed) / 25 : 0;
    this.engine.osc.frequency.setTargetAtTime(36 + load * 26, t, 0.2);
    this.engine.gain.gain.setTargetAtTime(on ? (0.05 + load * 0.08) * (p.silent ? 0.3 : 1) : 0, t, on ? 0.2 : 0.4);
    this.cabin.gain.setTargetAtTime(on ? (battle!.cameraMode === 'cockpit' ? 0.2 : 0.07) : 0, t, 0.3);
    const twist = on ? Math.min(1, this.twist(p.mech, dt)) : 0;
    this.engine.servo.frequency.setTargetAtTime(170 + twist * 190, t, 0.05);
    this.engine.servoGain.gain.setTargetAtTime(twist * 0.035, t, 0.05);
    const thrust = Math.max(on && p.mech.thrusting ? 1 : 0, engines);
    this.jets.gain.gain.setTargetAtTime(thrust * 0.55, t, 0.09);
    this.jets.filter.frequency.setTargetAtTime(350 + thrust * 700, t, 0.15);

    this.crackle(battle, active, dt);
    const { timers } = this;
    timers.heat -= dt;
    timers.lock -= dt;
    timers.gun -= dt;
    timers.alert -= dt;
    timers.mark -= dt;
    if (!on) return;
    const { incoming } = battle!;
    if (incoming !== null && timers.alert <= 0) {
      // Three beeps, ever closer together
      timers.alert = Math.min(1.5, 0.5 + incoming / 350);
      this.effect('alert', 0.17);
    }
    this.warn('missiles', incoming !== null, incoming === null, 'Incoming missiles');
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

  /** A forest fire roars from near and crackles from farther away. */
  private crackle(battle: Battle | null, active: boolean, dt: number): void {
    const woods = battle?.arena.woods;
    let near = 0;
    if (active && woods && battle) for (const p of woods.burning) near = Math.max(near, strength(p) * Math.max(0, 1 - Math.hypot(p.x - battle.player.mech.x, p.z - battle.player.mech.z) / 170));
    this.roar.gain.gain.setTargetAtTime(near * near * 0.4, this.ctx!.currentTime, 0.3);
    if (near > 0 && Math.random() < near * 16 * dt) this.hiss(1800 + Math.random() * 2600, 0.03 + Math.random() * 0.05, 0.05 + 0.16 * near * Math.random(), { gain: 1, pan: Math.random() * 1.2 - 0.6 }, 'bandpass');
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
      this.say(text, 'computer', true);
    } else if (reset) this.warned.delete(id);
  }

  /** Say a line: recorded in English, by the voice of the device in Slovak if it has one. */
  say(text: string, speaker: Speaker = 'computer', important = speaker !== 'computer'): void {
    if (!this.voiceOn || !this.running) return;
    // The recordings call the buttons as on an Xbox controller; with another one such lines are only shown.
    if (buttonNames(text) !== text) return;
    if (getLanguage() === 'sk' && 'speechSynthesis' in window) {
      const voices = speechSynthesis.getVoices();
      const voice = voices.find((v) => v.lang.startsWith('sk')) ?? voices.find((v) => v.lang.startsWith('cs'));
      if (voice) {
        if (speechSynthesis.speaking && speaker !== 'command') return;
        const u = new SpeechSynthesisUtterance(t(text));
        u.voice = voice;
        u.lang = voice.lang;
        u.rate = 1.08;
        speechSynthesis.speak(u);
        return;
      }
    }
    const c = speaker === 'computer' ? this.computer : this.radio;
    const busy = this.ctx!.currentTime < c.until;
    // The wingman interrupts only himself, so orders given quickly never pile up. The commander lets nobody but himself finish.
    if (speaker === 'wing') c.waiting = c.waiting.filter((w) => w.speaker !== 'wing');
    if (busy && (c.speaker === 'command' || speaker === 'computer')) {
      if (important && c.waiting.length < 3) c.waiting.push({ text, speaker, at: this.ctx!.currentTime });
      return;
    }
    void this.play(c, text, speaker);
  }

  /** Let the next one speak; what has waited too long is no longer true. */
  private next(c: Channel): void {
    const now = this.ctx!.currentTime;
    if (now < c.until) return;
    const w = c.waiting.shift();
    if (w && (w.speaker === 'command' || now - w.at < 5)) void this.play(c, w.text, w.speaker);
  }

  private async play(c: Channel, text: string, speaker: Speaker): Promise<void> {
    const ctx = this.ctx!;
    c.source?.stop();
    c.source = null;
    c.speaker = speaker;
    // Reserved until the recording is ready
    c.until = ctx.currentTime + 1;
    const turn = ++c.turn;
    const pack = speaker === 'computer' ? this.computers[this.computerVoice]! : this.radioLines;
    const buffer = await pack.get(text, ctx);
    if (turn !== c.turn) return;
    if (!buffer) {
      c.until = 0;
      return;
    }
    const at = ctx.currentTime + (speaker === 'computer' ? 0 : 0.3);
    if (speaker !== 'computer') this.effect('chirp', 0.13);
    c.until = at + buffer.duration + 0.12;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = speaker === 'computer' ? 1.15 : 1;
    source.connect(gain).connect(speaker === 'computer' ? this.master : this.radioGain);
    source.start(at);
    c.source = source;
  }

  silence(): void {
    this.warned.clear();
    for (const c of [this.radio, this.computer]) {
      c.turn++;
      c.source?.stop();
      c.source = null;
      c.waiting = [];
      c.until = 0;
    }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** Let the chosen computer voice introduce itself. */
  sample(): void {
    if (!this.running) return;
    void this.play(this.computer, 'Reactor online. Sensors online. Weapons online. All systems nominal.', 'computer');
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

  /** Sounds of the systems that report after the drop, quieter than the computer that talks meanwhile; 5 is the torso clicking into place. */
  boot(step: number): void {
    if (!this.running) return;
    if (step === 0) this.effect('step', 0.35, HERE, 0.6);
    else if (step === 1) this.tones([1250, 1650], 'sine', 0.05, 0.07);
    else if (step === 2) {
      this.effect('mark', 0.3, HERE, 0.5);
      this.effect('mark', 0.3, HERE, 0.42, 0.14);
    } else if (step === 3) this.tone('triangle', 150, 310, 1, 0.09);
    else if (step === 4) this.tones([660, 990], 'sine', 0.05, 0.12);
    else this.effect('step', 0.3, HERE, 1.3);
  }

  impact(): void {
    if (this.running) this.effect('land', 1.1);
  }

  handle(events: readonly BattleEvent[], listener: MechState): void {
    if (!this.ctx || !this.running) return;
    let hits = 0;
    const blasted = new Set<unknown>();
    for (const e of events) {
      switch (e.type) {
        case 'step': {
          const p = this.place(e.unit.mech, listener);
          const k = e.unit.chassis.tons / 60;
          if (p.gain > 0.06) this.effect('step', 0.5 * p.gain * Math.min(1.3, 0.6 + k * 0.4), p, 1.2 - k * 0.25);
          break;
        }
        case 'claw': {
          const p = this.place(e.unit.mech, listener);
          const k = e.unit.chassis.tons / 60;
          this.effect(e.last ? 'land' : 'step', (e.unit.silent ? 0.25 : 0.6) * p.gain, p, e.last ? 1.3 : 1.7 - k * 0.5);
          if (!e.last) this.hiss(2400, 0.12, 0.1 * p.gain, p, 'bandpass');
          break;
        }
        case 'land': {
          const p = this.place(e.unit.mech, listener);
          this.effect('land', 0.95 * Math.min(1, e.speed / 14) * p.gain, p);
          break;
        }
        case 'fire': {
          // All pellets of a scatter cannon leave at once and make one bang.
          if (e.spec.shot === 'scatter' && blasted.has(e.unit)) break;
          blasted.add(e.unit);
          // Weapons that share a slot fire at the same moment; on top of each other they would only be louder.
          if (e.spec.shot !== 'prism') {
            const shot = `${e.unit.id} ${e.weapon}`;
            if (blasted.has(shot)) break;
            blasted.add(shot);
          }
          const p = this.place(e.from, listener);
          if (e.spec.flow || e.spec.spin) {
            this.working(e.spec, p);
            break;
          }
          const [name, gain, pitch] = SHOTS[e.weapon];
          if (p.gain > 0.03) this.effect(name, gain * p.gain, p, pitch);
          if (e.weapon === 'arc') this.hiss(3800, 0.3, 0.16 * p.gain, p, 'highpass');
          break;
        }
        case 'impact': {
          if (e.owner.player && e.target && this.timers.mark <= 0) {
            this.timers.mark = 0.07;
            this.effect(e.breach ? 'breach' : 'mark', e.breach ? 0.4 : 0.2);
          }
          if ((e.spec.flow || e.spec.spin) && e.spec.shot !== 'saw') break;
          if (hits++ > 4) break;
          const p = this.place(e.at, listener);
          if (p.gain < 0.03) break;
          const big = Math.min(1, 0.35 + e.spec.damage / 16);
          if (e.spec.melee) {
            if (e.spec.shot === 'hammer') this.effect('struck', 1.1 * p.gain, p, 0.75), this.effect('hitBlast', 0.7 * p.gain, p, 0.8);
            else if (e.spec.shot === 'blade') this.effect('tear', 0.75 * p.gain, p, 1.7), this.effect('hitBeam', 0.8 * p.gain, p, 0.8);
            else if (Math.random() < 0.5) this.effect('hitMetal', 0.6 * p.gain, p, 0.7 + Math.random() * 0.5);
            break;
          }
          if (e.target?.player) this.effect('struck', 0.35 + big * 0.5);
          if (e.spec.type === 'energy') {
            // The melted spot sizzles for a moment.
            this.effect('hitBeam', 0.65 * big * p.gain, p);
            this.hiss(5200, 0.2 + big * 0.35, 0.1 * big * p.gain, p, 'highpass', 0.04);
          } else if (e.spec.shot !== 'bullet' && e.spec.shot !== 'scatter') this.effect('hitBlast', 0.9 * big * p.gain, p);
          else if (e.target) this.effect('hitMetal', 0.35 * p.gain, p);
          else this.hiss(900, 0.07, 0.12 * p.gain, p);
          break;
        }
        case 'aiming':
          if (e.first && e.at.player) this.tones([1180, 1180], 'square', 0.03, 0.06);
          break;
        case 'rifle': {
          const p = this.place(e.from, listener);
          if (this.timers.rifle > 0 || p.gain < 0.08) break;
          this.timers.rifle = 0.07;
          this.effect('gun', 0.16 * p.gain, p, 1.7);
          break;
        }
        case 'intercept':
          this.effect('hitBlast', 0.25 * this.place(e.at, listener).gain, this.place(e.at, listener), 1.5);
          break;
        case 'section': {
          const p = this.place(e.unit.mech, listener);
          this.effect('tear', e.unit.player ? 0.9 : Math.max(0.2, 0.9 * p.gain), p);
          break;
        }
        case 'toppled': {
          const p = this.place(e.unit.mech, listener);
          this.effect('land', Math.max(0.3, p.gain), p, 0.8, 1.6);
          break;
        }
        case 'disabled': {
          // The reactor runs down.
          const p = this.place(e.unit.mech, listener);
          this.tone('sawtooth', 240, 24, 1.6, 0.2 * Math.max(0.3, p.gain), p.pan);
          break;
        }
        case 'destroyed': {
          const p = this.place(e.unit.mech, listener);
          const gain = Math.max(0.4, p.gain);
          this.effect('boom', gain * 1.15, p, e.unit.chassis.kind === 'mech' ? 0.9 : 1.15);
          // The hull hits the ground.
          if (e.unit.chassis.kind === 'mech') this.effect('land', gain * 0.8, p, 0.85, 1.6);
          if (e.unit.team === 1 && e.unit.chassis.kind === 'mech') this.say('Target destroyed');
          break;
        }
        case 'door': {
          const p = this.place(e.building, listener);
          this.effect('land', Math.max(0.35, p.gain), p, 0.6, 2.2);
          this.hiss(700, 1.3, 0.12 * Math.max(0.3, p.gain), HERE, 'lowpass');
          break;
        }
        case 'thud': {
          const p = this.place(e.at, listener);
          this.effect('land', Math.max(0.15, p.gain) * (0.5 + e.weight * 0.6), p, 0.75);
          break;
        }
        case 'topple': {
          const p = this.place(e.building, listener);
          this.effect('tear', Math.max(0.3, p.gain), p, 0.5);
          this.hiss(300, 1.6, 0.25 * Math.max(0.3, p.gain), p, 'lowpass');
          break;
        }
        case 'hook': {
          const p = this.place(e.at, listener);
          if (e.what === 'fire') this.hiss(2600, 0.35, 0.3, HERE, 'bandpass');
          else if (e.what === 'hit') this.effect('land', 0.45 * Math.max(0.3, p.gain), p, 1.7);
          else if (e.what === 'back') this.hiss(1900, 0.5, 0.14, HERE, 'bandpass');
          else if (e.what === 'tight') {
            // The cable cracks like a whip, and the winch howls.
            this.effect('land', 0.2 + e.force * 0.3, HERE, 1.5);
            this.tone('sawtooth', 210, 70, 0.28, 0.05 + e.force * 0.11);
            this.tone('sawtooth', 120, 220 + e.force * 240, 0.5 + e.force, 0.05, 0, 0.05);
            this.hiss(900, 0.6 + e.force, 0.22, HERE, 'bandpass', 0.05);
          } else if (e.what === 'slam') {
            this.effect('land', 0.6 + e.force * 0.6, HERE, 0.8);
            this.hiss(420, 0.7, 0.2 + e.force * 0.25, HERE, 'lowpass');
          } else if (e.what === 'drag') this.hiss(260, 0.4, 0.3 * p.gain, p, 'lowpass');
          else this.tone('sine', 2100, 1500, 0.16, 0.05 * p.gain, p.pan);
          break;
        }
        case 'plate':
          this.tones(e.down ? [330, 494] : [494, 330], 'triangle', 0.12, 0.08);
          break;
        case 'wild': {
          const p = this.place(e.at, listener);
          if (e.kind === 'grazers') this.tone('sawtooth', 150, 105, 0.7, 0.09 * p.gain, p.pan);
          else if (e.kind !== 'fish') for (let i = 0; i < 7; i++) this.tone('triangle', 2100 + Math.random() * 1500, 1600, 0.09, 0.05 * p.gain, p.pan, i * 0.09 + Math.random() * 0.05);
          break;
        }
        case 'beast': {
          const p = this.place(e.at, listener);
          const gain = Math.max(0.25, p.gain);
          this.tone('sawtooth', e.what === 'warn' ? 48 : 120, 30, e.what === 'warn' ? 1.6 : 1.9, 0.4 * gain, p.pan);
          if (e.what === 'strike') this.effect('collapse', gain * 1.1, p, 0.7);
          break;
        }
        case 'vortex':
          this.tone('sine', 60, 420, 3, 0.2);
          break;
        case 'ammo':
          this.effect('land', 0.25, HERE, 2.1);
          break;
        case 'collapse': {
          const p = this.place(e.building, listener);
          this.effect('collapse', Math.max(0.3, p.gain), p);
          break;
        }
        case 'felled': {
          const p = this.place(e.tree, listener);
          // The wood cracks, then the trunk meets the ground.
          if (p.gain < 0.12) break;
          this.hiss(1900, 0.28, 0.3 * p.gain, p, 'bandpass');
          this.effect('land', 0.4 * p.gain, p, 1.5, 0.9);
          break;
        }
        case 'flush':
          if (this.timers.gun <= 0) {
            this.timers.gun = 0.16;
            this.hiss(5200, 0.22, 0.14, HERE, 'highpass');
          }
          break;
        case 'device':
          if (!e.unit.player) break;
          if (e.device === 'smoke') this.hiss(900, 1.6, 0.4, HERE);
          else if (e.device === 'repair') this.tones([520, 660, 520, 660], 'triangle', 0.07, 0.12);
          else if (e.device === 'emp') break;
          else if (e.device === 'decoy') this.hiss(1400, 0.25, 0.4, HERE, 'bandpass');
          else if (e.device === 'shield') this.tone('sine', 90, 420, 0.7, 0.2);
          else if (e.device === 'cloak') this.shimmer(true);
          break;
        case 'flares':
          this.hiss(1800, 0.8, 0.3, HERE, 'highpass');
          this.effect('rockets', 0.3, HERE, 1.6);
          break;
        case 'pulse':
          this.tone('sine', 900, 30, 0.9, 0.4);
          this.effect('plasma', 0.7, HERE, 0.6);
          break;
        case 'support':
          this.tones([950, 1250, 1600], 'square', 0.03, 0.05);
          // The aircraft comes from afar and passes above.
          this.hiss(1600, 2.2, 0.35, HERE, 'bandpass', 1.1);
          this.effect('rockets', 0.8, HERE, 0.45, 1.5);
          break;
        case 'decoy': {
          const p = this.place(e.at, listener);
          this.tone('square', 740, 700, 0.22, 0.16 * p.gain, p.pan);
          this.tone('square', 555, 525, 0.3, 0.16 * p.gain, p.pan, 0.24);
          break;
        }
        case 'mine':
          this.tones([1900, 1900], 'square', 0.05, 0.05);
          break;
        case 'scan':
          this.tone('sine', 1250, 1180, 1.4, 0.2);
          this.tone('sine', 2500, 2360, 0.9, 0.06, 0, 0.02);
          break;
        case 'marked':
          this.tones(e.on ? [1200, 1800] : [1200, 800], 'triangle', 0.1, 0.06);
          break;
        case 'special':
          this.tone('sawtooth', 70, 420, 0.5, 0.12);
          this.hiss(2600, 0.6, 0.12, HERE, 'bandpass');
          break;
        case 'specialOver':
          this.tone('sine', 420, 110, 0.5, 0.1);
          break;
        case 'swing': {
          const p = this.place(e.unit.mech, listener);
          const heavy = e.spec.shot === 'hammer';
          this.hiss(heavy ? 700 : 2400, heavy ? 0.5 : 0.3, 0.5 * p.gain, p, heavy ? 'lowpass' : 'bandpass', heavy ? 0.12 : 0.05);
          if (!heavy) this.tone('sawtooth', 95, 240, 0.34, 0.16 * p.gain, p.pan);
          break;
        }
        case 'deviceOver':
          if (!e.unit.player) {
            // Somebody shows itself nearby.
            const p = this.place(e.unit.mech, listener);
            if (e.device === 'cloak' && p.gain > 0.05) this.hiss(3200, 0.7, 0.5 * p.gain, p, 'bandpass');
            break;
          }
          if (e.device === 'cloak') this.shimmer(false);
          else if (e.device === 'shield') this.tone('sine', 420, 80, 0.5, 0.14);
          break;
        case 'absorbed':
          if (e.unit.player && this.timers.mark <= 0) {
            this.timers.mark = 0.07;
            this.tone('sine', 520, 260, 0.16, 0.12);
          }
          break;
        case 'lamp':
          this.tone('square', e.on ? 180 : 120, 60, 0.05, 0.1);
          break;
        case 'silent':
          this.tone('sine', e.on ? 380 : 90, e.on ? 90 : 380, 0.6, 0.14);
          break;
        case 'warned':
          this.tones([700, 700, 700], 'square', 0.025, 0.07);
          break;
        case 'spotted':
          this.tones([1500, 1500, 1950], 'square', 0.04, 0.07);
          break;
        case 'alarm':
          this.tones([620, 930, 620, 930, 620, 930], 'sawtooth', 0.07, 0.22);
          break;
        case 'shutdown':
          if (!e.unit.player) break;
          this.tone('sawtooth', 320, 28, 1.1, 0.25);
          this.say('Emergency shutdown', 'computer', true);
          break;
        case 'restart':
          if (!e.unit.player) break;
          this.tone('sawtooth', 40, 360, 0.7, 0.16);
          this.say('Reactor online');
          break;
        case 'radio':
          this.say(e.text, e.from);
          break;
        case 'order':
          this.tones([950, 1250], 'square', 0.03, 0.045);
          break;
        case 'denied':
          this.click('no');
          break;
        case 'stage':
          this.tones([440, 660], 'square', 0.12, 0.03);
          break;
        case 'objective':
          this.tones([660, 880, 1320], 'triangle', 0.1, 0.08);
          break;
      }
    }
  }

  /** Play a recording. What comes from afar is duller; the pitch varies a little so that repeated shots differ. */
  private effect(name: Effect, gain: number, { gain: near, pan }: Place = HERE, rate = 1, delay = 0): void {
    const buffer = this.fx.ready(name);
    if (!buffer || gain < 0.01) return;
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate * (near === 1 && pan === 0 ? 1 : 0.94 + Math.random() * 0.12);
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    if (near < 0.7) {
      const far = ctx.createBiquadFilter();
      far.type = 'lowpass';
      far.frequency.value = 600 + 13000 * near;
      source.connect(far).connect(g);
    } else source.connect(g);
    g.connect(p).connect(this.master);
    source.start(ctx.currentTime + delay);
  }

  /** Weapons that work without a pause: called ten times a second. */
  private working(w: WeaponSpec, p: Place): void {
    if (p.gain < 0.05) return;
    const level = w.level ?? 1;
    if (w.shot === 'rotary') {
      // The motor climbs with the barrels, each of them adds a short chirp.
      const warm = w.ray ?? 0;
      const f = 90 + warm * 190;
      this.tone('sawtooth', f, f * 1.04, 0.22 - warm * 0.08, 0.1 * p.gain, p.pan);
      this.tone('sawtooth', 1500 + warm * 900, 320, 0.09, 0.13 * p.gain, p.pan);
      this.hiss(5200, 0.07, 0.1 * p.gain, p, 'highpass');
      return;
    }
    if (w.shot === 'cryo') this.hiss(3200, 0.24, 0.22 * p.gain, p);
    if (w.shot === 'flame') this.hiss(1100 + level * 500, 0.24, 0.3 * p.gain, p);
    else if (w.shot === 'beam') {
      const f = 150 + (w.ray ?? 0) * 260;
      this.tone('sawtooth', f, f * 1.03, 0.15, 0.09 * p.gain, p.pan);
      this.tone('sine', f * 4, f * 4.1, 0.15, 0.05 * p.gain, p.pan);
      this.hiss(4200, 0.13, 0.07 * p.gain, p, 'highpass');
    } else {
      const f = 62 + level * 70 + Math.random() * 5;
      this.tone('sawtooth', f, f * 0.94, 0.15, 0.24 * p.gain, p.pan);
      this.tone('square', f * 3.02, f * 2.9, 0.14, 0.06 * p.gain, p.pan);
      this.hiss(2600, 0.13, 0.08 * p.gain, p, 'bandpass');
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
    // Fall by 30 dB, then fade out quickly; a deeper fall would sound like a mere click.
    const level = Math.max(0.0002, gain);
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(level * 0.032, at + duration * 0.95);
    g.gain.linearRampToValueAtTime(0, at + duration);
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

  private hiss(cutoff: number, duration: number, gain: number, { pan }: Place, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const at = this.ctx!.currentTime + delay;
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

  /** The cloak: a soft rush of air that closes around the cabin, or opens again, over a low hum. */
  private shimmer(on: boolean): void {
    const ctx = this.ctx!;
    const at = ctx.currentTime;
    const length = on ? 1.3 : 0.8;
    const swell = (peak: number, when: number) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak, at + length * when);
      g.gain.setTargetAtTime(0, at + length * when, length * 0.2);
      g.connect(this.master);
      return g;
    };
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(on ? 2400 : 300, at);
    filter.frequency.exponentialRampToValueAtTime(on ? 220 : 2000, at + length);
    air.connect(filter).connect(swell(0.3, on ? 0.35 : 0.25));
    air.start(at, Math.random());
    air.stop(at + length * 1.8);
    const hum = swell(0.16, on ? 0.6 : 0.2);
    for (const f of [55, 82.5, 110.7]) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(on ? f * 1.12 : f, at);
      o.frequency.linearRampToValueAtTime(on ? f : f * 1.08, at + length);
      o.connect(hum);
      o.start(at);
      o.stop(at + length * 1.8);
    }
  }

  private tones(notes: readonly number[], type: OscillatorType, gain: number, gap: number): void {
    notes.forEach((f, i) => this.tone(type, f, f, gap * 1.6, gain, 0, i * gap));
  }
}
