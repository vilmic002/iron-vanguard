import {
  Color, Fog, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight,
  ReinhardToneMapping, RingGeometry, Scene, SpotLight, Vector3, type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CHASSIS, type Hardpoint } from '../sim/chassis';
import type { Loadout } from '../sim/loadout';
import type { MechState } from '../sim/mech';
import type { Filter } from './Filter';
import { PAINTS } from './mechShapes';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';
import { UnitModel } from './UnitModel';

export const STILL: MechState = {
  x: 0, y: 0, z: 0, heading: 0, torsoYaw: 0, torsoPitch: 0, speed: 0, cycle: 0, vx: 0, vy: 0, vz: 0, airborne: false, fuel: 1, thrusting: false, crouch: 0, cling: null, claws: false, wet: false,
};

/** Where the mechs stand on the screen, in fractions of the picture, and what the camera looks at */
export interface HangarView {
  /** `front`: the first mech before the others; `row`: side by side; `bench`: only the first, turned by the player */
  mode: 'front' | 'row' | 'bench';
  mechs: readonly Loadout[];
  /** Middle of the mech on the screen; in a row one place across for each mech */
  across: readonly number[];
  down: number;
  /** Height that the largest mech may take up, as a fraction of the picture */
  tall: number;
  /** Mech of the row that is chosen */
  chosen?: number;
  /** Those who stay at home stand in the dark. */
  out?: readonly boolean[];
  /** Place of a weapon that the camera goes close to */
  close?: Hardpoint | null;
}

interface Stand {
  root: Group;
  ring: Mesh;
  model: UnitModel | null;
  key: string;
  loadout: Loadout | null;
}

const FOV = 36;
/** Height of the picture in metres at a distance of 1 m */
const SPAN = 2 * Math.tan((FOV * Math.PI) / 360);
const TALLEST = 12.5;

/** Repair bay behind the menus, with the mechs of the player and of the squad. */
export class Hangar {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 2, 0.5, 200);
  private readonly stands: Stand[] = [];
  /** What stands only around a single mech */
  private readonly bay = new Group();
  private readonly welding = new PointLight(0x90c0ff, 0, 30, 1.6);
  private readonly key: SpotLight;
  private readonly fog = new Fog(0x0b0d10, 26, 75);
  private view: HangarView = { mode: 'front', mechs: [], across: [0.6], down: 0.5, tall: 0.7 };
  /** Where the camera looks and from how far; it glides to a new place. */
  private readonly look = new Vector3(0, 5, 0);
  private distance = 26;
  private shift = 0;
  private lift = 0;
  private time = 0;
  private fresh = true;
  /** Direction and height from which the player looks at the mech in the workshop */
  private yaw = 0.35;
  private pitch = 0.1;

  constructor(private readonly renderer: WebGLRenderer, private readonly filter: Filter) {
    const { scene } = this;
    scene.background = new Color(0x0b0d10);
    scene.fog = this.fog;
    const generator = new PMREMGenerator(renderer);
    scene.environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.32;
    generator.dispose();

    // The hall is always there, the gantry and the turntable only around a single mech.
    const hall = new ShapeBuilder(6);
    const lamps = new ShapeBuilder();
    const b = new ShapeBuilder(6);
    const g = new ShapeBuilder();
    const [STEEL, DARK, YELLOW] = [0x6a6e72, 0x33363a, 0xc09030];
    b.cylinder(6.2, 0.5, [0, -0.25, 0], { color: DARK, sides: 40 }).cylinder(6.6, 0.25, [0, -0.36, 0], { color: YELLOW, sides: 40 });
    hall.box(90, 26, 1, [0, 12, -20], { color: 0x4a4e52, bevel: 0.1 });
    for (let i = -5; i <= 5; i++) hall.box(1.1, 26, 1.6, [i * 8, 12, -19], { color: STEEL });
    for (const y of [6, 12.5]) hall.box(90, 0.5, 3, [0, y, -17.6], { color: DARK }).box(90, 0.12, 0.12, [0, y + 1.4, -16.2], { color: YELLOW });
    for (const s of [-1, 1]) {
      // Gantry with maintenance arms at both sides
      b.box(1.2, 18, 1.2, [s * 10, 9, -5], { color: YELLOW }).box(1.2, 18, 1.2, [s * 10, 9, 3], { color: YELLOW }).box(1, 1, 9, [s * 10, 17.6, -1], { color: YELLOW });
      for (const y of [4.5, 9.5]) b.box(3.4, 0.35, 9, [s * 9, y, -1], { color: DARK }).box(0.1, 0.1, 9, [s * 7.4, y + 1.2, -1], { color: STEEL });
      b.box(4, 0.5, 0.5, [s * 7.8, 7.4, -3], { color: STEEL, rot: [0, 0, s * 0.18] }).box(5, 2.6, 2.4, [s * 15, 1, 4], { color: 0x54603c }).box(3, 2, 3, [s * 14, 1, -10], { color: 0x7a4030 });
      g.box(0.3, 0.3, 7, [s * 9.2, 17, -1], { color: 0xfff0d8 });
      lamps.box(0.25, 12, 0.25, [s * 20, 9, -18.4], { color: 0xffb050 });
    }
    for (let i = -3; i <= 3; i++) lamps.box(4.4, 0.25, 0.9, [i * 9, 20, -12], { color: 0xdfe8ff });
    for (let i = 0; i < 20; i++) g.cylinder(0.12, 0.06, [Math.cos(i * 0.314) * 5.8, 0.03, Math.sin(i * 0.314) * 5.8], { color: 0xffa030, sides: 8 });
    const { map, normal } = armorSurface('plain');
    const steel = new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.7, metalness: 0.3 });
    const bright = new MeshBasicMaterial({ vertexColors: true, color: new Color(1.6, 1.6, 1.6) });
    const [walls, gantry] = [new Mesh(hall.build(), steel), new Mesh(b.build(), steel)];
    for (const m of [walls, gantry]) m.castShadow = m.receiveShadow = true;
    this.bay.add(gantry, new Mesh(g.build(), bright));
    const ground = new PlaneGeometry(120, 120).rotateX(-Math.PI / 2);
    const uv = ground.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 10);
    const floor = new Mesh(ground, new MeshStandardMaterial({ map, normalMap: normal, color: 0x5a5c60, roughness: 0.42, metalness: 0.3 }));
    floor.position.y = -0.5;
    floor.receiveShadow = true;

    const key = (this.key = new SpotLight(0xffe2b8, 900, 70, 0.55, 0.6, 1.5));
    key.position.set(-11, 21, 15);
    key.target.position.set(0, 4, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.05;
    const rim = new SpotLight(0x70a8ff, 900, 60, 0.6, 0.7, 1.5);
    rim.position.set(13, 16, -13);
    rim.target.position.set(0, 5, 0);
    this.welding.position.set(8, 9, -12);
    for (let i = 0; i < 4; i++) {
      const root = new Group();
      const ring = new Mesh(new RingGeometry(4.3, 4.7, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffc04a }));
      ring.position.y = -0.44;
      root.add(ring);
      this.stands.push({ root, ring, model: null, key: '', loadout: null });
      scene.add(root);
    }
    scene.add(walls, floor, this.bay, new Mesh(lamps.build(), bright), key, key.target, rim, rim.target, this.welding);
  }

  show(view: HangarView): void {
    // From one kind of page to another the camera cuts instead of flying through the mechs.
    if (view.mode !== this.view.mode) this.fresh = true;
    if (view.mode === 'bench' && this.view.close && !view.close) this.yaw = 0.35;
    this.view = view;
    this.stands.forEach((s, i) => {
      const l = view.mechs[i] ?? null;
      s.root.visible = l !== null;
      if (!l) return;
      const key = JSON.stringify([l.chassis, l.weapons, l.paint]);
      if (key === s.key) return;
      if (s.model) s.root.remove(s.model.root);
      s.key = key;
      s.loadout = l;
      s.model = new UnitModel(CHASSIS[l.chassis], l, PAINTS[l.paint] ?? PAINTS[0]!);
      s.root.add(s.model.root);
    });
  }

  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = Math.max(-0.12, Math.min(1.1, this.pitch + pitch));
  }

  /** Where a place on the first mech is in the picture, in fractions of its size */
  locate(h: Hardpoint): { x: number; y: number } | null {
    const p = this.stands[0]!.model?.mount(h.at);
    if (!p) return null;
    p.project(this.camera);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 };
  }

  render(dt: number, aspect: number): void {
    const { camera, renderer, view, stands } = this;
    this.time += dt;
    const [first] = stands;
    const height = first!.loadout ? CHASSIS[first!.loadout.chassis].height : 9;
    const single = view.mode === 'bench';
    this.bay.visible = view.mode !== 'row' && view.mechs.length < 2 || single;
    // The light covers the whole row, or only the one that stands on the turntable.
    const row = view.mode === 'row';
    this.key.angle = single ? 0.55 : 0.95;
    this.key.intensity = single ? 900 : row ? 3600 : 1500;
    this.key.position.set(row ? -6 : -11, 21, row ? 26 : 15);

    const goal = new Vector3(0, height * 0.5, 0);
    let distance = Math.max(height, 8) / (view.tall * SPAN);
    let [shift, lift] = [0.5 - view.across[0]!, 0.5 - view.down];
    let [side, up] = [0, 0];
    if (view.mode === 'row') {
      distance = TALLEST / (view.tall * SPAN);
      goal.y = TALLEST * 0.5;
      shift = 0;
      up = 0.09;
    } else if (single) up = this.pitch;
    else side = 0.2 + Math.sin(this.time * 0.07) * 0.12;
    if (single && view.close) {
      // Close to one arm or shoulder, seen a little from its side
      const { at } = view.close;
      const outer = Math.sign(at.x);
      const swing = Math.min(1, dt * 5);
      this.yaw += (-outer * 0.75 - this.yaw) * swing;
      this.pitch += (0.12 - this.pitch) * swing;
      const p = first!.model?.mount(at);
      if (p) goal.set(p.x * 0.8, p.y, 0);
      distance = Math.max(9, height * 1.4);
    }

    stands.forEach((s, i) => {
      if (!s.root.visible) return;
      const { root, ring, model } = s;
      if (view.mode === 'row') {
        root.position.set(((view.across[i] ?? 0.5) - 0.5) * aspect * SPAN * distance, 0, 0);
        root.rotation.y = Math.PI + 0.32 - root.position.x * 0.012;
      } else if (single) {
        root.position.set(0, 0, 0);
        root.rotation.y = Math.PI + this.yaw;
      } else {
        // The squad stands behind on both sides.
        root.position.set([0, 10.5, -9.5, 20][i]!, 0, [0, -8, -9, -12][i]!);
        root.rotation.y = Math.PI + [0.45, 0.15, 0.6, 0][i]!;
      }
      const dark = view.out?.[i] ?? false;
      ring.visible = view.mode === 'row' && (i === view.chosen || !dark);
      (ring.material as MeshBasicMaterial).color.setHex(i === view.chosen ? 0xffc04a : 0x2c5a44);
      model?.update(STILL, null, null, dt);
    });
    this.welding.intensity = Math.sin(this.time * 0.9) > 0.6 && Math.random() < 0.6 ? 160 : 0;

    const ease = this.fresh ? 1 : Math.min(1, dt * 5);
    this.fresh = false;
    this.look.lerp(goal, ease);
    this.shift += (shift - this.shift) * ease;
    this.lift += (lift - this.lift) * ease;
    this.distance += (distance - this.distance) * ease;
    // Whoever stands far away is seen as well as from close.
    this.fog.near = this.distance + 6;
    this.fog.far = this.distance + 52;
    const { look } = this;
    camera.position.set(look.x + Math.sin(side) * this.distance, Math.max(0.6, look.y + Math.sin(up) * this.distance), look.z + Math.cos(side) * Math.cos(up) * this.distance);
    camera.lookAt(look);
    camera.setViewOffset(1000, 1000, this.shift * 1000, this.lift * 1000, 1000, 1000);
    // setViewOffset replaces the aspect ratio with that of the full picture given to it, which stretched the mech.
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.toneMapping = ReinhardToneMapping;
    renderer.toneMappingExposure = 1.5;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    this.filter.vision = 0;
    this.filter.through(renderer, () => renderer.render(this.scene, camera));
  }
}
