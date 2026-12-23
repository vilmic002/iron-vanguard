import {
  Color, Fog, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight,
  ReinhardToneMapping, Scene, SpotLight, type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CHASSIS } from '../sim/chassis';
import type { Loadout } from '../sim/loadout';
import type { MechState } from '../sim/mech';
import type { Filter } from './Filter';
import { PAINTS } from './mechShapes';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';
import { UnitModel } from './UnitModel';

const STILL: MechState = {
  x: 0, y: 0, z: 0, heading: 0, torsoYaw: 0, torsoPitch: 0, speed: 0, cycle: 0, vx: 0, vy: 0, vz: 0, airborne: false, fuel: 1, thrusting: false, crouch: 0, cling: null, claws: false, wet: false,
};

/** Repair bay behind the menus, with the selected mech on a turntable. */
export class Hangar {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(36, 2, 0.5, 200);
  private readonly table = new Group();
  private readonly welding = new PointLight(0x90c0ff, 0, 30, 1.6);
  private model: UnitModel | null = null;
  private key = '';
  private height = 9;
  private distance = 24;
  private shift = 0;
  private lift = 0;
  private time = 0;
  /** Direction and height from which the player looks at the mech in the workshop */
  private yaw = 0.55;
  private pitch = 0.1;

  constructor(private readonly renderer: WebGLRenderer, private readonly filter: Filter) {
    const { scene } = this;
    scene.background = new Color(0x0b0d10);
    scene.fog = new Fog(0x0b0d10, 26, 75);
    const generator = new PMREMGenerator(renderer);
    scene.environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.32;
    generator.dispose();

    const b = new ShapeBuilder(6);
    const g = new ShapeBuilder();
    const [STEEL, DARK, YELLOW] = [0x6a6e72, 0x33363a, 0xc09030];
    b.cylinder(6.2, 0.5, [0, -0.25, 0], { color: DARK, sides: 40 }).cylinder(6.6, 0.25, [0, -0.36, 0], { color: YELLOW, sides: 40 });
    b.box(70, 26, 1, [0, 12, -20], { color: 0x4a4e52, bevel: 0.1 });
    for (let i = -4; i <= 4; i++) b.box(1.1, 26, 1.6, [i * 8, 12, -19], { color: STEEL });
    for (const y of [6, 12.5]) b.box(70, 0.5, 3, [0, y, -17.6], { color: DARK }).box(70, 0.12, 0.12, [0, y + 1.4, -16.2], { color: YELLOW });
    for (const s of [-1, 1]) {
      // Gantry with maintenance arms at both sides
      b.box(1.2, 18, 1.2, [s * 10, 9, -5], { color: YELLOW }).box(1.2, 18, 1.2, [s * 10, 9, 3], { color: YELLOW }).box(1, 1, 9, [s * 10, 17.6, -1], { color: YELLOW });
      for (const y of [4.5, 9.5]) b.box(3.4, 0.35, 9, [s * 9, y, -1], { color: DARK }).box(0.1, 0.1, 9, [s * 7.4, y + 1.2, -1], { color: STEEL });
      b.box(4, 0.5, 0.5, [s * 7.8, 7.4, -3], { color: STEEL, rot: [0, 0, s * 0.18] }).box(5, 2.6, 2.4, [s * 15, 1, 4], { color: 0x54603c }).box(3, 2, 3, [s * 14, 1, -10], { color: 0x7a4030 });
      g.box(0.3, 0.3, 7, [s * 9.2, 17, -1], { color: 0xfff0d8 }).box(0.25, 12, 0.25, [s * 20, 9, -18.4], { color: 0xffb050 });
    }
    for (let i = -2; i <= 2; i++) g.box(4.4, 0.25, 0.9, [i * 9, 20, -12], { color: 0xdfe8ff });
    for (let i = 0; i < 20; i++) g.cylinder(0.12, 0.06, [Math.cos(i * 0.314) * 5.8, 0.03, Math.sin(i * 0.314) * 5.8], { color: 0xffa030, sides: 8 });
    const { map, normal } = armorSurface('plain');
    const shell = new Mesh(b.build(), new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.7, metalness: 0.3 }));
    shell.castShadow = shell.receiveShadow = true;
    const ground = new PlaneGeometry(120, 120).rotateX(-Math.PI / 2);
    const uv = ground.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 10);
    const floor = new Mesh(ground, new MeshStandardMaterial({ map, normalMap: normal, color: 0x5a5c60, roughness: 0.42, metalness: 0.3 }));
    floor.position.y = -0.5;
    floor.receiveShadow = true;

    const key = new SpotLight(0xffe2b8, 900, 70, 0.55, 0.6, 1.5);
    key.position.set(-11, 21, 15);
    key.target.position.set(0, 4, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.05;
    const rim = new SpotLight(0x70a8ff, 900, 60, 0.6, 0.7, 1.5);
    rim.position.set(13, 16, -13);
    rim.target.position.set(0, 5, 0);
    this.welding.position.set(8, 9, -12);
    scene.add(shell, floor, new Mesh(g.build(), new MeshBasicMaterial({ vertexColors: true, color: new Color(1.6, 1.6, 1.6) })), this.table, key, key.target, rim, rim.target, this.welding);
  }

  show(l: Loadout): void {
    const key = JSON.stringify([l.chassis, l.weapons, l.paint]);
    if (key === this.key) return;
    this.key = key;
    if (this.model) this.table.remove(this.model.root);
    this.model = new UnitModel(CHASSIS[l.chassis], l, PAINTS[l.paint] ?? PAINTS[0]!);
    this.table.add(this.model.root);
    this.height = CHASSIS[l.chassis].height;
  }

  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = Math.max(-0.12, Math.min(1.1, this.pitch + pitch));
  }

  /** `place` is where the mech stands in the workshop, as a fraction of the width beside the panel; null on other pages. */
  render(dt: number, aspect: number, place: number | null): void {
    const workshop = place !== null;
    this.time += dt;
    const ease = Math.min(1, dt * 4);
    this.shift += ((workshop ? 0.5 - place : -0.13) - this.shift) * ease;
    this.lift += ((workshop ? 0.13 : 0) - this.lift) * ease;
    this.distance += ((workshop ? this.height * 3 : this.height * 2.35 + 2) - this.distance) * ease;
    this.table.rotation.y = workshop ? Math.PI + this.yaw : Math.PI + 0.5 + Math.sin(this.time * 0.12) * 0.5;
    this.model?.update(STILL, null, null, dt);
    this.welding.intensity = Math.sin(this.time * 0.9) > 0.6 && Math.random() < 0.6 ? 160 : 0;

    const { camera, renderer } = this;
    const a = workshop ? 0 : 0.25 + Math.sin(this.time * 0.07) * 0.35;
    const up = workshop ? this.pitch : 0;
    camera.position.set(Math.sin(a) * this.distance, this.height * (workshop ? 0.5 + Math.sin(up) * 3 : 0.3), Math.cos(a) * this.distance * Math.cos(up));
    camera.lookAt(0, this.height * 0.5, 0);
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
