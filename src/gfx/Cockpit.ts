import {
  AdditiveBlending, CanvasTexture, Color, DirectionalLight, Euler, Group, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, PointLight, Quaternion, SRGBColorSpace, Scene, Vector3, type Camera, type Texture, type WebGLRenderer,
} from 'three';
import type { ChassisId } from '../sim/chassis';
import { clamp, createRandom } from '../sim/vec';
import type { WeaponSpec } from '../sim/weapons';
import type { BiomeLook } from './biomes';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';
import { swingAngle, type Swing } from './UnitModel';

type V3 = readonly [number, number, number];

/** Screens of the cockpit as fractions of the view. The HUD paints their pictures. */
export const MONITORS = {
  left: { x: 0.07, y: 0.715, w: 0.215, h: 0.26 },
  centre: { x: 0.385, y: 0.715, w: 0.23, h: 0.26 },
  right: { x: 0.715, y: 0.715, w: 0.215, h: 0.26 },
  tasks: { x: 0.07, y: 0.03, w: 0.215, h: 0.23 },
  weapons: { x: 0.715, y: 0.03, w: 0.215, h: 0.25 },
} as const;
export type MonitorId = keyof typeof MONITORS;
/** The upper screens hang nearer to the pilot, in front of the canopy frame. */
const NEAR = 0.9;

/** Half of the visible width and height at one metre, before scaling to the real screen. */
const HALF_W = 1;
const HALF_H = 0.5;

const STEEL = 0x7a7e80;
const DARK = 0x33363a;
const BLACK = 0x15171a;
const GLOVE = 0x2a2622;
const SLEEVE = 0x5a5f42;

/** A beam between two points. */
function strut(b: ShapeBuilder, from: V3, to: V3, width: number, depth: number, color: number): void {
  const a = new Vector3(...from);
  const d = new Vector3(...to).sub(a);
  const length = d.length();
  const e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize()));
  const m = a.addScaledVector(d, 0.5);
  b.box(width, length, depth, [m.x, m.y, m.z], { color, rot: [e.x, e.y, e.z], bevel: Math.min(width, depth) * 0.22 });
}

function canopy(b: ShapeBuilder, chassis: ChassisId): void {
  const pair = (from: V3, to: V3, w: number, d: number, color: number) => {
    for (const s of [-1, 1]) strut(b, [from[0] * s, from[1], from[2]], [to[0] * s, to[1], to[2]], w, d, color);
  };
  switch (chassis) {
    case 'lelek': // Armoured slit: a low brow and slanted sides.
      pair([1.08, -0.52, -1], [0.86, 0.36, -1.08], 0.08, 0.1, DARK);
      strut(b, [-1, 0.46, -1.06], [1, 0.46, -1.06], 0.2, 0.14, STEEL);
      strut(b, [-0.9, 0.35, -1.04], [0.9, 0.35, -1.04], 0.03, 0.16, DARK);
      break;
    case 'rys': // Narrow nose: pillars lean in to a short roof.
      pair([1.06, -0.52, -1], [0.62, 0.56, -1.18], 0.07, 0.09, STEEL);
      pair([1.0, -0.52, -0.98], [0.57, 0.56, -1.17], 0.025, 0.12, DARK);
      strut(b, [-0.8, 0.52, -1.1], [0.8, 0.52, -1.1], 0.1, 0.12, DARK);
      break;
    case 'sakal': // Head turret: a wide visor with heavy cheeks.
      pair([1.02, -0.52, -1], [0.93, 0.32, -1.02], 0.1, 0.1, STEEL);
      pair([0.95, 0.3, -1.02], [0.72, 0.52, -1.06], 0.1, 0.1, STEEL);
      strut(b, [-0.8, 0.51, -1.05], [0.8, 0.51, -1.05], 0.12, 0.14, STEEL);
      strut(b, [-0.8, 0.445, -1.03], [0.8, 0.445, -1.03], 0.025, 0.16, DARK);
      break;
    case 'kondor': // Glasshouse: thin crossing frames.
      pair([1.04, -0.5, -1], [0.7, 0.56, -1.2], 0.055, 0.08, STEEL);
      pair([0.84, 0.13, -1.1], [0.36, 0.56, -1.25], 0.035, 0.05, STEEL);
      pair([0.86, 0.12, -1.09], [1.1, 0.2, -0.95], 0.035, 0.05, DARK);
      strut(b, [-0.8, 0.545, -1.12], [0.8, 0.545, -1.12], 0.06, 0.1, DARK);
      break;
    case 'kolos': // Bunker: thick plates all around.
      pair([1.0, -0.52, -1], [0.95, 0.55, -1], 0.15, 0.16, STEEL);
      pair([0.9, 0.38, -1], [0.72, 0.5, -1.02], 0.09, 0.12, STEEL);
      strut(b, [-1, 0.5, -1.04], [1, 0.5, -1.04], 0.15, 0.2, STEEL);
      strut(b, [-1, 0.415, -1.0], [1, 0.415, -1.0], 0.025, 0.2, DARK);
  }
}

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
 * The pilot's place: canopy frame, dashboard with three monitors, and hands on the controls. Drawn in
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
  private readonly lamps: MeshBasicMaterial;
  private readonly alarm = new PointLight(0xff2010, 0, 4, 1.5);
  private readonly flash = new PointLight(0xffc080, 0, 5, 1.2);
  private readonly panel = new PointLight(0x50ff90, 0.35, 2.4, 1.6);
  private readonly sun: DirectionalLight;
  private readonly sunDir: Vector3;
  private time = 0;
  private readonly steel: MeshStandardMaterial;
  private readonly fighters = new Map<string, { group: Group; side: number; swing: Swing | null; sawing: number; out: number }>();

  constructor(chassis: ChassisId, look: BiomeLook, environment: Texture, pictures: Record<MonitorId, HTMLCanvasElement>, portrait: Texture) {
    const b = new ShapeBuilder(0.8);
    const lamps = new ShapeBuilder();
    canopy(b, chassis);

    // Dashboard: a long sill that rises to the consoles at the sides.
    b.box(2.6, 0.2, 0.5, [0, -0.61, -1.06], { color: DARK, top: [1, 0.6], bevel: 0.03 })
      .box(0.62, 0.045, 0.3, [0, -0.475, -1.13], { color: BLACK, rot: [0.2, 0, 0], bevel: 0.015 });
    for (const [id, m] of Object.entries(MONITORS) as [MonitorId, (typeof MONITORS)[MonitorId]][]) {
      const upper = m.y < 0.5;
      const near = upper ? NEAR : 1;
      const x = ((m.x + m.w / 2) * 2 - 1) * HALF_W * near;
      const y = (1 - (m.y + m.h / 2) * 2) * HALF_H * near;
      const [w, h] = [m.w * 2 * HALF_W * near, m.h * 2 * HALF_H * near];
      const side = upper ? 0 : Math.sign(x);
      const [t, z] = [upper ? 0.013 : 0.022, -near];
      const texture = new CanvasTexture(pictures[id]);
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      const screen = (this.screens[id] = new MeshBasicMaterial({ map: texture, toneMapped: false }));
      const glass = new Mesh(new PlaneGeometry(w, h), screen);
      glass.position.set(x, y, z + 0.002);
      this.shell.add(glass);
      // Arms that carry the upper screens
      if (upper) for (const s of [-0.3, 0.3]) strut(b, [x + s * w, y, z - 0.05], [x + s * w + Math.sign(x) * 0.03, 0.62, z - 0.09], 0.022, 0.03, DARK);
      b.box(w + t * 2, t, 0.07, [x, y + h / 2 + t / 2, z], { color: STEEL, bevel: 0.006 }).box(w + t * 2, t, 0.07, [x, y - h / 2 - t / 2, z], { color: STEEL, bevel: 0.006 })
        .box(t, h, 0.07, [x + w / 2 + t / 2, y, z], { color: STEEL, bevel: 0.006 }).box(t, h, 0.07, [x - w / 2 - t / 2, y, z], { color: STEEL, bevel: 0.006 })
        .box(w + 0.02, h + 0.02, 0.12, [x, y, z - 0.09], { color: DARK, bevel: 0.01 });
      if (!upper) b.box(w + 0.1, 0.02, 0.17, [x, y + h / 2 + t + 0.014, z - 0.02], { color: DARK, bevel: 0.006 });
      for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        b.cylinder(0.007, 0.01, [x + cx * (w / 2 + t / 2), y + cy * (h / 2 + t / 2), z + 0.036], { color: 0xb0b0a8, sides: 6, rot: [Math.PI / 2, 0, 0] });
      }
      if (side !== 0) {
        // Switches on top of the side consoles
        for (let i = 0; i < 6; i++) {
          const sx = x + (i - 2.5) * 0.062;
          b.box(0.03, 0.012, 0.03, [sx, y + h / 2 + 0.058, z - 0.03], { color: BLACK, bevel: 0.003 });
          if (i % 3 === 1) lamps.box(0.022, 0.006, 0.014, [sx, y + h / 2 + 0.067, z - 0.028], { color: i === 1 ? 0x40ff70 : 0xffa030, bevel: 0.001 });
          else b.cylinder(0.0045, 0.03, [sx, y + h / 2 + 0.075, z - 0.03], { color: 0xc8c8c0, sides: 6, rot: [i % 2 ? 0.4 : -0.4, 0, 0] });
        }
        // Cables down the side
        for (let i = 0; i < 3; i++) strut(b, [side * (1.04 + i * 0.02), -0.5, -1.0], [side * (0.985 - i * 0.012), 0.5, -1.12], 0.013, 0.013, i === 1 ? 0x7a2a20 : BLACK);
      }
    }
    // Overhead panel
    b.box(0.5, 0.05, 0.12, [0, 0.475, -0.98], { color: DARK, bevel: 0.012 });
    for (let i = -3; i <= 3; i++) lamps.box(0.026, 0.01, 0.008, [i * 0.055, 0.466, -0.919], { color: i === 0 ? 0xff5030 : 0x50c8ff, bevel: 0.001 });

    const { map, normal } = armorSurface('plain');
    const metal = new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.62, metalness: 0.35 });
    this.steel = metal;
    const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    this.portrait = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: portrait }));
    this.portrait.visible = false;
    this.lamps = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.shell.add(new Mesh(b.build(), metal), this.portrait, new Mesh(lamps.build(), this.lamps));
    for (const side of [-1, 1]) {
      const stick = new Group();
      stick.position.set(side * 0.29, -0.5, -0.86);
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
  }

  /** `power` from 0 to 1 lights the instruments; `damage` from 0 to 1 cracks the glass. */
  update(world: Camera, s: { sway: number; shift: number; bump: number; jitter: number; turn: number; pitch: number; throttle: number; hot: boolean; power: number; damage: number; flash: number }, dt: number): void {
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
    const m = MONITORS.left;
    const [x, y] = [m.x + (r.x + r.w / 2) * m.w, m.y + (r.y + r.h / 2) * m.h];
    this.portrait.position.set((x * 2 - 1) * HALF_W, (1 - y * 2) * HALF_H, -0.995);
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
