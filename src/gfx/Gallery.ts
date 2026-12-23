import {
  Box3, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, ReinhardToneMapping, Scene, Vector3, type Object3D, type WebGLRenderer,
} from 'three';
import { CHASSIS } from '../sim/chassis';
import type { Loadout } from '../sim/loadout';
import { WEAPONS, type WeaponId } from '../sim/weapons';
import { PAINTS, weaponParts } from './mechShapes';
import { armorSurface } from './textures';
import { UnitModel } from './UnitModel';
import { STILL } from './Hangar';

/** Size of a picture in pixels of the canvas */
const [WIDE, HIGH] = [224, 104];
/** Background of the tiles in the menus, which the pictures have to match */
export const TILE = 0x101a15;

/** Pictures of weapons and mechs for the menus, taken of the same models that fight. */
export class Gallery {
  private readonly done = new Map<string, HTMLCanvasElement>();
  private readonly queue = new Map<string, () => Object3D>();
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private materials: { body: MeshStandardMaterial; glow: MeshBasicMaterial } | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    this.scene.background = new Color(TILE);
    const sun = new DirectionalLight(0xfff0d8, 5.5);
    sun.position.set(3, 6, -2);
    const edge = new DirectionalLight(0x80b0ff, 3);
    edge.position.set(5, -1, 5);
    this.scene.add(sun, edge, new HemisphereLight(0xc8dcff, 0x40382c, 2.4));
  }

  weapon(id: WeaponId): HTMLCanvasElement | null {
    return this.get(`w ${id}`, () => {
      const { map, normal } = armorSurface();
      this.materials ??= {
        body: new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.6, metalness: 0.15 }), glow: new MeshBasicMaterial({ vertexColors: true, color: new Color(1.4, 1.4, 1.4) }),
      };
      const { body, glow } = weaponParts(WEAPONS[id], PAINTS[0]!);
      const shape = new Mesh(body, this.materials.body);
      if (glow.getAttribute('position')?.count) shape.add(new Mesh(glow, this.materials.glow));
      return shape;
    });
  }

  mech(l: Loadout): HTMLCanvasElement | null {
    return this.get(`m ${JSON.stringify([l.chassis, l.weapons, l.paint])}`, () => {
      const model = new UnitModel(CHASSIS[l.chassis], l, PAINTS[l.paint] ?? PAINTS[0]!);
      for (let i = 0; i < 20; i++) model.update(STILL, null, null, 0.05);
      return model.root;
    });
  }

  private get(key: string, make: () => Object3D): HTMLCanvasElement | null {
    const known = this.done.get(key);
    if (!known && !this.queue.has(key)) this.queue.set(key, make);
    return known ?? null;
  }

  /** Take a few of the pictures that are waiting. It draws over the picture on the screen, which has to be drawn afterwards. */
  work(most = 4): boolean {
    if (!this.queue.size) return false;
    const { renderer, scene, camera } = this;
    const ratio = renderer.getPixelRatio();
    const [w, h] = [Math.min(WIDE, renderer.domElement.width), Math.min(HIGH, renderer.domElement.height)];
    renderer.toneMapping = ReinhardToneMapping;
    renderer.toneMappingExposure = 1.5;
    renderer.shadowMap.enabled = false;
    renderer.setViewport(0, 0, w / ratio, h / ratio);
    for (const [key, make] of [...this.queue].slice(0, most)) {
      this.queue.delete(key);
      const thing = make();
      const weapon = key.startsWith('w');
      scene.add(thing);
      thing.updateMatrixWorld(true);
      const box = new Box3().setFromObject(thing);
      const middle = box.getCenter(new Vector3());
      const size = box.getSize(new Vector3());
      // Weapons from the side with the muzzle to the right; mechs from the front.
      const from = weapon ? new Vector3(1, 0.42, -0.5) : new Vector3(-0.42, 0.12, -1);
      camera.position.copy(middle).addScaledVector(from.normalize(), 40);
      camera.lookAt(middle);
      camera.updateMatrixWorld();
      // Large weapons look larger, but not by as much as they are.
      const tall = weapon ? Math.max(size.y * 1.25, ((size.z + 1.2) * h) / w, 1.9) * (3.4 / Math.max(3.4, size.z)) ** 0.12 : size.y * 1.08;
      Object.assign(camera, { top: tall / 2, bottom: -tall / 2, left: (-tall * w) / h / 2, right: (tall * w) / h / 2 });
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(renderer.domElement, 0, renderer.domElement.height - h, w, h, 0, 0, w, h);
      this.done.set(key, canvas);
      if (this.done.size > 120) this.done.delete(this.done.keys().next().value!);
      scene.remove(thing);
      if (weapon) thing.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    }
    const canvas = renderer.domElement;
    renderer.setViewport(0, 0, canvas.width / ratio, canvas.height / ratio);
    return true;
  }
}
