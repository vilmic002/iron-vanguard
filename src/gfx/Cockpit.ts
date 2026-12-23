import {
  AdditiveBlending, CanvasTexture, Color, DirectionalLight, Group, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, PointLight, SRGBColorSpace, Scene, Vector3, type Camera, type Texture, type WebGLRenderer,
} from 'three';
import type { ChassisId } from '../sim/chassis';
import { clamp, createRandom } from '../sim/vec';
import type { WeaponSpec } from '../sim/weapons';
import type { BiomeLook } from './biomes';
import { bezel, cabinParts, strut, type Dial } from './cabins';
import { CABINS, NEAR, type Cabin, type MonitorId, type Screen } from './layouts';
import type { Paint } from './mechShapes';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';
import { swingAngle, type Swing } from './UnitModel';

const BLACK = 0x15171a;
const DARK = 0x33363a;
const STEEL = 0x7a7e80;
const GLOVE = 0x2a2622;
const SLEEVE = 0x5a5f42;

/** Half of the visible width and height at one metre, before scaling to the real screen. */
const HALF_W = 1;
const HALF_H = 0.5;

/** One arm of the pilot on a stick, modelled around the pivot of the stick. */
function hand(side: number): ShapeBuilder {
  const b = new ShapeBuilder(0.6);
  strut(b, [0, -0.12, 0], [0, 0.05, 0], 0.03, 0.03, BLACK);
  b.box(0.045, 0.15, 0.05, [0, 0.12, 0], { color: BLACK, top: [1.15, 1.2], bevel: 0.012 }).box(0.055, 0.03, 0.06, [0, 0.2, -0.004], { color: DARK, bevel: 0.01 })
    .cylinder(0.01, 0.014, [side * 0.012, 0.22, 0.01], { color: 0xc03020, sides: 8 });
  for (let i = 0; i < 4; i++) b.box(0.075, 0.03, 0.055, [0, 0.155 - i * 0.031, -0.028], { color: GLOVE, bevel: 0.012 });
  b.box(0.075, 0.12, 0.05, [side * 0.012, 0.105, 0.035], { color: GLOVE, bevel: 0.018 })
    .box(0.028, 0.07, 0.034, [-side * 0.03, 0.18, 0.02], { color: GLOVE, rot: [0.5, 0, side * 0.35], bevel: 0.01 })
    .box(0.066, 0.045, 0.02, [side * 0.012, 0.115, 0.064], { color: 0x6a5a3a, bevel: 0.006 });
  strut(b, [side * 0.014, 0.08, 0.05], [side * 0.03, -0.05, 0.2], 0.07, 0.065, GLOVE);
  strut(b, [side * 0.028, -0.035, 0.18], [side * 0.03, -0.3, 0.46], 0.095, 0.09, SLEEVE);
  return b;
}

/** The fighting arm as the pilot sees it, with its weapon pointing away from the shoulder. */
function fighter(shot: WeaponSpec['shot']): { metal: ShapeBuilder; glow: ShapeBuilder } {
  const b = new ShapeBuilder(0.8);
  const g = new ShapeBuilder();
  strut(b, [0, -0.1, 0.55], [0, 0, -0.35], 0.2, 0.22, STEEL);
  b.box(0.26, 0.26, 0.3, [0, 0, -0.38], { color: DARK, bevel: 0.03 }).box(0.3, 0.1, 0.42, [0, 0.12, -0.1], { color: 0xb08a28, bevel: 0.02 });
  if (shot === 'blade') {
    b.box(0.12, 0.3, 0.1, [0, 0, -0.58], { color: BLACK, bevel: 0.02 });
    g.box(0.03, 0.15, 1.9, [0, 0, -1.55], { color: 0x48c0ff, bevel: 0.01 }).box(0.018, 0.07, 2, [0, 0, -1.6], { color: 0xffffff, bevel: 0.006 });
  } else if (shot === 'saw') {
    b.box(0.05, 0.26, 1.5, [0, 0, -1.25], { color: 0x9a9a94, bevel: 0.02 });
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) b.box(0.075, 0.08, 0.08, [0, s * 0.15, -0.6 - i * 0.12], { color: i % 2 ? 0xd8d8d0 : BLACK, rot: [0.7, 0, 0], bevel: 0.01 });
  } else {
    b.box(0.09, 0.09, 1.1, [0, 0, -0.95], { color: 0x9a9a94, bevel: 0.02 }).box(0.5, 0.78, 0.44, [0, 0, -1.6], { color: DARK, bevel: 0.05 }).box(0.53, 0.1, 0.47, [0, 0.24, -1.6], { color: 0xb08a28, bevel: 0.02 })
      .box(0.53, 0.1, 0.47, [0, -0.24, -1.6], { color: 0xb08a28, bevel: 0.02 });
    g.box(0.515, 0.05, 0.455, [0, 0, -1.6], { color: 0xff8030 });
  }
  return { metal: b, glow: g };
}

function crackTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d')!;
  const random = createRandom(12);
  for (const [cx, cy, n] of [[770, 130, 15], [190, 220, 11], [560, 60, 8]] as const) {
    for (let i = 0; i < n; i++) {
      let a = (i / n) * 6.28 + random() * 0.4;
      let [px, py] = [cx as number, cy as number];
      x.strokeStyle = `rgba(225,240,255,${0.35 + random() * 0.5})`;
      x.lineWidth = 0.7 + random() * 1.5;
      x.beginPath();
      x.moveTo(px, py);
      for (let k = 0; k < 3 + random() * 6; k++) {
        a += (random() - 0.5) * 0.7;
        px += Math.cos(a) * (10 + random() * 30);
        py += Math.sin(a) * (10 + random() * 30);
        x.lineTo(px, py);
      }
      x.stroke();
    }
  }
  return new CanvasTexture(c);
}

const depthOnly = new MeshBasicMaterial({ colorWrite: false });

/**
 * The pilot's place: the cabin of the mech (`cabins.ts`), its screens, and hands on the controls. Drawn in
 * a pass of its own over the world. Modelled for a 2:1 screen and stretched to the real one. The
 * instruments are pictures on the screens, so they move with the cabin.
 */
export class Cockpit {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(53.13, 2, 0.05, 10);
  private readonly shell = new Group();
  private readonly sticks: Group[] = [];
  private readonly glass: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly screens = {} as Record<MonitorId, MeshBasicMaterial>;
  /** Live picture of the target on the left monitor */
  private readonly portrait: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly lamps = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private readonly stands = {} as Record<MonitorId, Group>;
  private readonly alarm = new PointLight(0xff2010, 0, 4, 1.5);
  private readonly flash = new PointLight(0xffc080, 0, 5, 1.2);
  private readonly panel = new PointLight(0xffffff, 0.35, 2.4, 1.6);
  private readonly sun: DirectionalLight;
  private readonly sunDir: Vector3;
  private time = 0;
  /** Needles that turn, warning lights (heat, damage, missiles), and what goes dark with the power */
  private readonly dials: { hand: Mesh; shows: Dial['shows'] }[] = [];
  private readonly signals: MeshBasicMaterial[] = [];
  private readonly glowing: MeshBasicMaterial[] = [];
  private readonly steel: MeshStandardMaterial;
  readonly cabin: Cabin;
  private readonly fighters = new Map<string, { group: Group; side: number; swing: Swing | null; sawing: number; out: number }>();

  constructor(chassis: ChassisId, paint: Paint, look: BiomeLook, environment: Texture, pictures: Record<MonitorId, HTMLCanvasElement>, portrait: Texture) {
    const cabin = (this.cabin = CABINS[chassis]);
    const { room, hull, lamps, dials, signals } = cabinParts(chassis, cabin, paint);
    const { map, normal } = armorSurface('plain');
    const metal = new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.62, metalness: 0.35 });
    this.steel = metal;
    for (const [id, m] of Object.entries(cabin.layout) as [MonitorId, Screen][]) {
      const upper = m.y < 0.4;
      const near = upper ? NEAR : 1;
      const x = ((m.x + m.w / 2) * 2 - 1) * HALF_W * near;
      const y = (1 - (m.y + m.h / 2) * 2) * HALF_H * near;
      const [w, h] = [m.w * 2 * HALF_W * near, m.h * 2 * HALF_H * near];
      const z = -near;
      const texture = new CanvasTexture(pictures[id]);
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      const screen = (this.screens[id] = new MeshBasicMaterial({ map: texture, toneMapped: false }));
      const glass = new Mesh(new PlaneGeometry(w, h), screen);
      glass.position.z = 0.002;
      // Screen and casing turn together, and with them the live picture of the target
      const stand = new Group();
      stand.position.set(x, y, z);
      stand.rotation.set(m.pitch ?? 0, m.yaw ?? 0, m.roll ?? 0);
      this.stands[id] = stand;
      const f = bezel(w, h, upper ? NEAR * 0.85 : 1, chassis, cabin);
      // Arms that carry the upper screens
      if (upper) for (const s of [-0.3, 0.3]) strut(room, [x + s * w, y, z - 0.07], [x + s * w + Math.sign(x) * 0.03, 0.62, z - 0.05], 0.022, 0.03, cabin.panel);
      stand.add(glass, new Mesh(f.build(), metal));
      this.shell.add(stand);
    }
    // Cables along the walls
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) strut(room, [side * (0.99 + i * 0.02), -0.5, -0.86], [side * (0.985 + i * 0.015), 0.5, -0.8], 0.012, 0.012, i === 1 ? cabin.accent : BLACK);

    const needle = new MeshBasicMaterial({ color: 0xff6030, toneMapped: false });
    this.glowing.push(needle);
    for (const d of dials) {
      const hand = new Mesh(new PlaneGeometry(d.r * 0.09, d.r * 0.75).translate(0, d.r * 0.28, 0), needle);
      hand.position.set(...d.at);
      this.dials.push({ hand, shows: d.shows });
      this.shell.add(hand);
    }
    for (const [i, [sx, sy, sz]] of signals.entries()) {
      room.box(0.024, 0.017, 0.012, [sx, sy, sz - 0.007], { color: BLACK, bevel: 0.002 });
      const lamp = new Mesh(new PlaneGeometry(0.017, 0.01), new MeshBasicMaterial({ toneMapped: false }));
      lamp.position.set(sx, sy, sz + 0.001);
      this.signals[i] = lamp.material;
      this.shell.add(lamp);
    }

    const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    this.portrait = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: portrait }));
    this.portrait.visible = false;
    this.stands.left.add(this.portrait);
    const plates = armorSurface();
    const outside = new MeshStandardMaterial({ map: plates.map, normalMap: plates.normal, vertexColors: true, roughness: 0.62, metalness: 0.35 });
    this.shell.add(new Mesh(room.build(), metal), new Mesh(hull.build(), outside), new Mesh(lamps.build(), this.lamps));
    for (const side of [-1, 1]) {
      const stick = new Group();
      stick.position.set(side * cabin.hands[0], cabin.hands[1], -0.86);
      stick.add(new Mesh(hand(side).build(), cloth));
      this.sticks.push(stick);
      this.shell.add(stick);
    }
    this.glass = new Mesh(new PlaneGeometry(2.3, 1.15), new MeshBasicMaterial({
      map: crackTexture(), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    this.glass.position.z = -1.1;
    this.shell.add(this.glass);

    this.scene.environment = environment;
    this.scene.environmentIntensity = look.environment * 0.7;
    this.sun = new DirectionalLight(look.sun, look.sunPower * 0.65);
    this.sunDir = look.sunDir.clone().normalize();
    this.alarm.position.set(0, 0.3, -0.5);
    this.flash.position.set(0, 0.2, -2.2);
    this.panel.color.setHex(cabin.glow);
    this.panel.position.set(0, -0.25, -0.65);
    this.scene.add(this.shell, this.sun, this.sun.target, new HemisphereLight(look.skyLight, look.groundLight, look.ambient * 0.8), this.alarm, this.flash, this.panel);
  }

  /** The arm on one side strikes, or holds a running saw out. */
  swing(side: number, w: WeaponSpec): void {
    const key = `${side}${w.shot}`;
    let f = this.fighters.get(key);
    if (!f) {
      const { metal, glow } = fighter(w.shot);
      const group = new Group();
      group.add(new Mesh(metal.build(), this.steel), new Mesh(glow.build(), new MeshBasicMaterial({ vertexColors: true, color: new Color(2, 2, 2) })));
      group.visible = false;
      this.scene.add(group);
      f = { group, side, swing: null, sawing: 0, out: 0 };
      this.fighters.set(key, f);
    }
    if (w.shot === 'saw') f.sawing = 0.25;
    else f.swing = { age: 0, heavy: w.shot === 'hammer', level: w.level ?? 1 };
  }

  private strike(dt: number): void {
    for (const f of this.fighters.values()) {
      if (f.swing && (f.swing.age += dt) > (f.swing.heavy ? 0.85 : 0.6)) f.swing = null;
      f.sawing = Math.max(0, f.sawing - dt);
      f.out = clamp(f.out + (f.swing || f.sawing > 0 ? dt * 9 : -dt * 4), 0, 1);
      f.group.visible = f.out > 0.01;
      if (!f.group.visible) continue;
      const { side } = f;
      // From high outside down across the view
      const lift = f.swing ? swingAngle(f.swing) : 0;
      const hum = f.sawing > 0 ? Math.sin(this.time * 90) * 0.006 : 0;
      const wide = this.shell.scale.x;
      f.group.position.set(side * (0.62 + Math.max(0, lift) * 0.1) * wide + hum, -0.42 - (1 - f.out) * 0.9 + Math.max(0, lift) * 0.24, -0.75);
      f.group.rotation.set(0.24 + lift * 0.75 + hum, side * (0.34 + Math.max(0, lift) * 0.12 - Math.max(0, -lift) * 0.5), side * -0.35 * lift, 'YXZ');
    }
  }

  set aspect(a: number) {
    this.shell.scale.x = a / 2;
    // The cabins are adjusted to an iPhone; other screens show the same part of them.
    this.camera.aspect = (a / (874 / 402)) * 2;
    this.camera.updateProjectionMatrix();
  }

  /** `heat` and `pace` are shares of what the mech bears; `power` from 0 to 1 lights the instruments; `damage` from 0 to 1 cracks the glass. */
  update(world: Camera, s: { sway: number; shift: number; bump: number; jitter: number; turn: number; pitch: number; throttle: number; hot: boolean; heat: number; pace: number; hurt: boolean; missiles: boolean; power: number; damage: number; flash: number }, dt: number): void {
    this.time += dt;
    this.strike(dt);
    this.shell.position.set(s.shift - s.sway * 1.1 + s.jitter, s.bump + s.jitter, 0);
    this.shell.rotation.z = s.sway * -0.6;
    this.sticks[0]!.rotation.set(-s.throttle * 0.2, 0, -s.turn * 0.12);
    this.sticks[1]!.rotation.set(-s.pitch * 0.18, 0, -s.turn * 0.2);
    this.sun.position.copy(this.sunDir).applyQuaternion(world.quaternion.clone().invert());
    const blink = Math.sin(this.time * 9) > 0 ? 1 : 0.15;
    this.alarm.intensity = s.hot ? blink * 1.6 : 0;
    this.flash.intensity += (s.flash * 9 - this.flash.intensity) * Math.min(1, dt * 24);
    // Needles need a moment, like real ones
    for (const { hand, shows } of this.dials) {
      const goal = 2.2 - clamp(shows === 'heat' ? s.heat : s.pace, 0, 1) * 4.4 * Math.min(1, s.power * 1.5);
      hand.rotation.z += (goal - hand.rotation.z) * Math.min(1, dt * 6);
    }
    [s.hot, s.hurt, s.missiles].forEach((on, i) => this.signals[i]!.color.setHex(i === 1 ? 0xffb030 : 0xff3018).multiplyScalar(on && s.power > 0.2 ? (i === 1 ? 1 : blink) * 1.5 : 0.1));
    for (const m of this.glowing) m.color.setHex(0xff6030).multiplyScalar(0.15 + s.power * 0.85);
    this.panel.intensity = s.power * 0.4;
    for (const m of Object.values(this.screens)) m.color.setScalar(0.12 + s.power * 0.98);
    this.lamps.color = new Color(1.3, 1.3, 1.3).multiplyScalar(0.08 + s.power * 0.92);
    this.glass.material.opacity = Math.min(0.75, s.damage);
    this.glass.visible = s.damage > 0.02;
  }

  /** The pictures on these screens have been painted anew. */
  refresh(ids: Iterable<MonitorId>): void {
    for (const id of ids) this.screens[id].map!.needsUpdate = true;
  }

  /** Where on the left monitor the live picture of the target stands, in fractions of that monitor. */
  frame(r: { x: number; y: number; w: number; h: number } | null, brightness = 1): void {
    this.portrait.visible = r !== null;
    if (!r) return;
    const m = this.cabin.layout.left;
    this.portrait.position.set((r.x + r.w / 2 - 0.5) * m.w * 2 * HALF_W, (0.5 - r.y - r.h / 2) * m.h * 2 * HALF_H, 0.005);
    this.portrait.scale.set(r.w * m.w * 2 * HALF_W, r.h * m.h * 2 * HALF_H, 1);
    this.portrait.material.color.setScalar(brightness);
  }

  /** Only the depth of the cabin, as near as possible: the world behind the panels is then never computed. */
  mask(renderer: WebGLRenderer): void {
    const gl = renderer.getContext();
    this.glass.visible = false;
    this.scene.overrideMaterial = depthOnly;
    gl.depthRange(0, 0);
    renderer.render(this.scene, this.camera);
    gl.depthRange(0, 1);
    this.scene.overrideMaterial = null;
    this.glass.visible = true;
  }

  render(renderer: WebGLRenderer): void {
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }

  dispose(): void {
    this.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      o.material.dispose();
    });
    this.glass.material.map!.dispose();
    for (const m of Object.values(this.screens)) m.map!.dispose();
  }
}
